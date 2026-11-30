import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const { action, username: rawUsername, password, fullName, requestedRole } = await req.json();
    const username = typeof rawUsername === "string" ? rawUsername.trim().toLowerCase() : "";
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
      return reply({ error: "Username must be 3–30 characters and use letters, numbers, dots, underscores or hyphens." }, 400);
    }
    if (typeof password !== "string" || password.length < 8 || password.length > 72) {
      return reply({ error: "Password must be at least 8 characters." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const email = `${username}@login.serbisyo.app`;

    if (action === "register") {
      if (typeof fullName !== "string" || fullName.trim().length < 2) return reply({ error: "Enter your full name." }, 400);
      if (!["resident", "staff_secretary", "official_captain"].includes(requestedRole)) return reply({ error: "Choose a valid account type." }, 400);

      const { data: existing, error: lookupError } = await admin.from("profiles").select("id").eq("username", username).limit(1);
      if (lookupError) throw lookupError;
      if (existing?.length) return reply({ error: "That username is already taken." }, 409);

      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName.trim(), username },
      });
      if (createError) return reply({ error: createError.message.includes("already") ? "That username is already taken." : "Unable to create account." }, 400);

      // The auth.users trigger creates a resident profile. Elevated roles are never assigned during public signup.
      if (requestedRole !== "resident") {
        const { error: pendingError } = await admin.from("account_applications").insert({
          user_id: created.user.id,
          requested_role: requestedRole,
          status: "Pending",
        });
        if (pendingError) {
          await admin.auth.admin.deleteUser(created.user.id);
          throw pendingError;
        }
        return reply({ pendingApproval: true, message: "Registration submitted. Your account is awaiting barangay approval." }, 201);
      }

      const client = createClient(url, anonKey, { auth: { persistSession: false } });
      const { data: signedIn, error: signInError } = await client.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      return reply(signedIn, 201);
    }

    if (action === "login") {
      const client = createClient(url, anonKey, { auth: { persistSession: false } });
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error || !data.user) return reply({ error: "Incorrect username or password." }, 401);

      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("role,full_name,username")
        .eq("id", data.user.id)
        .single();
      if (profileError || !profile) return reply({ error: "Account profile not found." }, 403);

      if (profile.role === "resident") {
        const { data: application } = await admin
          .from("account_applications")
          .select("status")
          .eq("user_id", data.user.id)
          .maybeSingle();
        if (application?.status === "Pending") {
          await client.auth.signOut();
          return reply({ pendingApproval: true, error: "Your barangay personnel account is still awaiting approval." }, 403);
        }
        if (application?.status === "Rejected") {
          await client.auth.signOut();
          return reply({ error: "Your barangay personnel account application was not approved. Please contact the barangay." }, 403);
        }
      }
      return reply({ ...data, profile });
    }

    return reply({ error: "Unsupported action." }, 400);
  } catch (error) {
    console.error(error);
    return reply({ error: "The request could not be completed. Please try again." }, 500);
  }
});
