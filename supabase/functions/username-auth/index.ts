
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }

  if (req.method !== "POST") {
    return reply({ error: "Method not allowed" }, 405);
  }

  try {
    const {
  action,
  username: rawUsername,
  password,
  fullName,
  requestedRole,
  barangayId: rawBarangayId,
} = await req.json();

const barangayId =
  typeof rawBarangayId === "string"
    ? rawBarangayId.trim()
    : "";

    const username =
      typeof rawUsername === "string"
        ? rawUsername.trim().toLowerCase()
        : "";

    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
      return reply({
        error: "Username must be 3–30 characters and use letters, numbers, dots, underscores or hyphens.",
      }, 400);
    }

    
if (
  typeof password !== "string" ||
  password.length === 0 ||
  password.length > 72
) {
  return reply({
    error: "Please enter a valid password.",
  }, 400);
}

if (action === "register" && password.length < 8) {
  return reply({
    error: "New passwords must be at least 8 characters.",
  }, 400);
}

    // Read the actual custom secrets configured in Supabase.
    
const url = Deno.env.get("SUPABASE_URL")!;

const secretKeys = JSON.parse(
  Deno.env.get("SUPABASE_SECRET_KEYS")!
);

const publishableKeys = JSON.parse(
  Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")!
);

const serviceKey = secretKeys.default;
const publishableKey = publishableKeys.default;

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false }
});

    const email = `${username}@login.serbisyo.app`;

    // =====================================
    // REGISTRATION
    // =====================================
    if (action === "register") {
      if (
        typeof fullName !== "string" ||
        fullName.trim().length < 2
      ) {
        return reply({ error: "Enter your full name." }, 400);
      }

      if (
        !["resident", "staff_secretary", "official_captain"]
          .includes(requestedRole)
      ) {
        return reply({ error: "Choose a valid account type." }, 400);
      }

      const { data: existing, error: lookupError } = await admin
        .from("profiles")
        .select("id")
        .eq("username", username)
        .limit(1);

      if (lookupError) throw lookupError;

      if (existing?.length) {
        return reply({ error: "That username is already taken." }, 409);
      }

      const { data: created, error: createError } =
        await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: fullName.trim(),
            username,
          },
        });

      if (createError) {
  console.error("CREATE USER ERROR:", createError);

  return reply({
    error: createError.message,
    code: createError.code || null
  }, 400);
}

      // =====================================
// PERSONNEL ACCOUNT APPROVAL
// =====================================
if (requestedRole !== "resident") {

  if (!barangayId) {
    await admin.auth.admin.deleteUser(created.user.id);

    return reply({
      error: "Please provide your Barangay ID or name."
    }, 400);
  }

  // Convert frontend roles to database roles.
  const applicationRole =
    requestedRole === "staff_secretary"
      ? "staff"
      : "official";

  const { error: pendingError } = await admin
    .from("account_applications")
    .insert({
      user_id: created.user.id,
      requested_role: applicationRole,
      barangay_id: barangayId,
      status: "pending"
    });

  if (pendingError) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw pendingError;
  }

  return reply({
    pendingApproval: true,
    message:
      "Registration submitted. Your account is awaiting barangay approval."
  }, 201);
}

      // Sign in newly registered resident.
      const client = createClient(url, publishableKey, {
        auth: { persistSession: false },
      });

      const { data: signedIn, error: signInError } =
        await client.auth.signInWithPassword({
          email,
          password,
        });

      if (signInError) throw signInError;

      return reply(signedIn, 201);
    }

    // =====================================
    // LOGIN
    // =====================================
    if (action === "login") {
      const client = createClient(url, publishableKey, {
        auth: { persistSession: false },
      });

      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
      });

      if (error || !data.user) {
        return reply({
          error: "Incorrect username or password.",
        }, 401);
      }

      // Retrieve profile using privileged client.
      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("role,full_name,username")
        .eq("id", data.user.id)
        .single();

      if (profileError || !profile) {
        await client.auth.signOut();

        throw new Error(
          profileError?.message || "Account profile not found."
        );
      }

      // Check pending or rejected personnel applications.
      if (profile.role === "resident") {
        const { data: application, error: applicationError } =
          await admin
            .from("account_applications")
            .select("status")
            .eq("user_id", data.user.id)
            .maybeSingle();

        if (applicationError) throw applicationError;

        if (application?.status === "Pending") {
          await client.auth.signOut();

          return reply({
            pendingApproval: true,
            error:
              "Your barangay personnel account is still awaiting approval.",
          }, 403);
        }

        if (application?.status === "Rejected") {
          await client.auth.signOut();

          return reply({
            error:
              "Your barangay personnel account application was not approved. Please contact the barangay.",
          }, 403);
        }
      }

      return reply({ ...data, profile });
    }

    return reply({ error: "Unsupported action." }, 400);

  } catch (error) {
    console.error("Username authentication error:", error);

    return reply({
      error: "The request could not be completed. Please try again.",
    }, 500);
  }
});
