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

const getBearerToken = (req: Request) => {
  const header = req.headers.get("Authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
};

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
} = await req.json();

const username =
  typeof rawUsername === "string"
    ? rawUsername.trim().toLowerCase()
    : "";

// Validate username and password only for registration and login.
// Other actions, such as listApplications, do not need them.
if (action === "register" || action === "login") {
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
}


    const barangayId =
      typeof rawBarangayId === "string" ? rawBarangayId.trim() : "";
    const username =
      typeof rawUsername === "string"
        ? rawUsername.trim().toLowerCase()
        : "";

    const url = Deno.env.get("SUPABASE_URL")!;
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!);
    const publishableKeys = JSON.parse(
      Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")!,
    );
    const serviceKey = secretKeys.default;
    const publishableKey = publishableKeys.default;

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false },
    });

    // Protected personnel-review actions require an authenticated active official.
    if (action === "listApplications" || action === "reviewApplication") {
      const token = getBearerToken(req);
      if (!token) {
        return reply({ error: "Please log in again to review applications." }, 401);
      }

      const { data: authData, error: authError } =
        await admin.auth.getUser(token);
      if (authError || !authData.user) {
        return reply({ error: "Your session is invalid. Please log in again." }, 401);
      }

      const { data: actor, error: actorError } = await admin
        .from("profiles")
        .select("id,role,account_status,barangay_id,full_name")
        .eq("id", authData.user.id)
        .single();

      if (
        actorError ||
        !actor ||
        actor.role !== "official" ||
        actor.account_status !== "active" ||
        !actor.barangay_id
      ) {
        return reply({
          error: "Only an active Barangay Official / Captain can review applications.",
        }, 403);
      }

      if (action === "listApplications") {
        const { data: applications, error: listError } = await admin
          .from("account_applications")
          .select(
            "id,user_id,requested_role,barangay_id,applicant_note,status,created_at",
          )
          .eq("barangay_id", actor.barangay_id)
          .order("created_at", { ascending: false });

        if (listError) throw listError;

        const userIds = [...new Set((applications || []).map((app) => app.user_id))];
        let profileMap = new Map<string, Record<string, unknown>>();

        if (userIds.length) {
          const { data: profiles, error: profilesError } = await admin
            .from("profiles")
            .select("id,full_name,username")
            .in("id", userIds);

          if (profilesError) throw profilesError;
          profileMap = new Map(
            (profiles || []).map((profile) => [profile.id, profile]),
          );
        }

        const result = (applications || []).map((app) => ({
          ...app,
          full_name: profileMap.get(app.user_id)?.full_name || "Applicant",
          username: profileMap.get(app.user_id)?.username || "",
        }));

        return reply({ applications: result });
      }

      if (
        typeof applicationId !== "string" ||
        !["approved", "rejected"].includes(decision)
      ) {
        return reply({ error: "Invalid application review details." }, 400);
      }

      const { data: application, error: applicationError } = await admin
        .from("account_applications")
        .select("id,user_id,requested_role,barangay_id,status")
        .eq("id", applicationId)
        .eq("barangay_id", actor.barangay_id)
        .eq("status", "pending")
        .maybeSingle();

      if (applicationError) throw applicationError;
      if (!application) {
        return reply({
          error: "This application was not found, is outside your barangay, or is no longer pending.",
        }, 404);
      }

      const { data: applicantProfile, error: applicantProfileError } = await admin
        .from("profiles")
        .select("id,role,account_status,barangay_id")
        .eq("id", application.user_id)
        .eq("barangay_id", actor.barangay_id)
        .maybeSingle();

      if (applicantProfileError) throw applicantProfileError;
      if (
        !applicantProfile ||
        applicantProfile.role !== "resident" ||
        applicantProfile.account_status !== "pending"
      ) {
        return reply({
          error: "The applicant profile is missing or is no longer awaiting approval.",
        }, 409);
      }

      const profileChanges = decision === "approved"
        ? {
            role: application.requested_role,
            account_status: "active",
            updated_at: new Date().toISOString(),
          }
        : {
            role: "resident",
            account_status: "rejected",
            updated_at: new Date().toISOString(),
          };

      const { error: profileUpdateError } = await admin
        .from("profiles")
        .update(profileChanges)
        .eq("id", application.user_id)
        .eq("barangay_id", actor.barangay_id);

      if (profileUpdateError) throw profileUpdateError;

      const { error: applicationUpdateError } = await admin
        .from("account_applications")
        .update({
          status: decision,
          review_note: typeof reviewNote === "string" ? reviewNote.trim() : null,
          reviewed_by: actor.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", application.id)
        .eq("status", "pending");

      if (applicationUpdateError) {
        // Best-effort rollback so the profile cannot be left in a mismatched state.
        await admin
          .from("profiles")
          .update({
            role: "resident",
            account_status: "pending",
            updated_at: new Date().toISOString(),
          })
          .eq("id", application.user_id);
        throw applicationUpdateError;
      }

      return reply({
        success: true,
        message: decision === "approved"
          ? "Application approved. The applicant can now log in using the approved role."
          : "Application rejected. The applicant will not be able to access personnel features.",
      });
    }

    if (action !== "register" && action !== "login") {
      return reply({ error: "Unsupported action." }, 400);
    }

    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
      return reply({
        error:
          "Username must be 3–30 characters and use letters, numbers, dots, underscores or hyphens.",
      }, 400);
    }

    if (
      typeof password !== "string" ||
      password.length === 0 ||
      password.length > 72
    ) {
      return reply({ error: "Please enter a valid password." }, 400);
    }

    if (action === "register" && password.length < 8) {
      return reply({ error: "New passwords must be at least 8 characters." }, 400);
    }

    
    // =====================================
    // LIST ACCOUNT APPLICATIONS
    // =====================================
    if (action === "listApplications") {
      // Verify the logged-in user.
      const authHeader = req.headers.get("Authorization");
      const token = authHeader?.replace(/^Bearer\s+/i, "");

      if (!token) {
        return reply({ error: "Authentication required." }, 401);
      }

      const {
        data: authData,
        error: authError,
      } = await admin.auth.getUser(token);

      if (authError || !authData.user) {
        return reply({ error: "Invalid or expired session." }, 401);
      }

      // Only active Official / Captain accounts may view applications.
      const { data: official, error: officialError } = await admin
        .from("profiles")
        .select("role, account_status")
        .eq("id", authData.user.id)
        .single();

      if (
        officialError ||
        official?.role !== "official" ||
        official?.account_status !== "active"
      ) {
        return reply({
          error: "Only an active Barangay Official / Captain can view applications.",
        }, 403);
      }

      // Retrieve all submitted applications.
      const { data: applications, error: applicationsError } =
        await admin
          .from("account_applications")
          .select(`
            id,
            user_id,
            requested_role,
            barangay_id,
            applicant_note,
            status,
            created_at
          `)
          .order("created_at", { ascending: false });

      if (applicationsError) throw applicationsError;

      // Retrieve the corresponding applicant profiles.
      const userIds = [
        ...new Set((applications || []).map(app => app.user_id))
      ];

      let profiles: any[] = [];

      if (userIds.length > 0) {
        const { data: profileData, error: profilesError } =
          await admin
            .from("profiles")
            .select("id, full_name, username")
            .in("id", userIds);

        if (profilesError) throw profilesError;

        profiles = profileData || [];
      }

      // Combine application records with applicant information.
      const profileMap = new Map(
        profiles.map(profile => [profile.id, profile])
      );

      const formattedApplications = (applications || []).map(app => {
        const applicant = profileMap.get(app.user_id);

        return {
          id: app.id,
          user_id: app.user_id,
          full_name: applicant?.full_name || "Unknown Applicant",
          username: applicant?.username || "",
          requested_role: app.requested_role,
          barangay_id: app.barangay_id,
          applicant_note: app.applicant_note,
          status: app.status,
          created_at: app.created_at
        };
      });

      return reply({
        applications: formattedApplications
      });
    }


    const email = `${username}@login.serbisyo.app`;

    if (action === "register") {
      if (typeof fullName !== "string" || fullName.trim().length < 2) {
        return reply({ error: "Enter your full name." }, 400);
      }

      if (
        !["resident", "staff_secretary", "official_captain"].includes(
          requestedRole,
        )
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
        return reply({ error: createError.message, code: createError.code || null }, 400);
      }

      if (requestedRole !== "resident") {
        if (!barangayId) {
          await admin.auth.admin.deleteUser(created.user.id);
          return reply({ error: "Please provide your Barangay ID or name." }, 400);
        }

        const applicationRole = requestedRole === "staff_secretary"
          ? "staff"
          : "official";

        const { error: pendingError } = await admin
          .from("account_applications")
          .insert({
            user_id: created.user.id,
            requested_role: applicationRole,
            barangay_id: barangayId,
            status: "pending",
          });

        if (pendingError) {
          await admin.auth.admin.deleteUser(created.user.id);
          throw pendingError;
        }

        return reply({
          pendingApproval: true,
          message:
            "Registration submitted. Your account is awaiting barangay approval.",
        }, 201);
      }

      const client = createClient(url, publishableKey, {
        auth: { persistSession: false },
      });

      const { data: signedIn, error: signInError } =
        await client.auth.signInWithPassword({ email, password });

      if (signInError) throw signInError;
      return reply(signedIn, 201);
    }

    // Login
    const client = createClient(url, publishableKey, {
      auth: { persistSession: false },
    });

    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      return reply({ error: "Incorrect username or password." }, 401);
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role,full_name,username,account_status,barangay_id")
      .eq("id", data.user.id)
      .single();

    if (profileError || !profile) {
      await client.auth.signOut();
      throw new Error(profileError?.message || "Account profile not found.");
    }

    if (profile.account_status !== "active") {
      const { data: application, error: applicationError } = await admin
        .from("account_applications")
        .select("status")
        .eq("user_id", data.user.id)
        .maybeSingle();

      if (applicationError) throw applicationError;
      await client.auth.signOut();

      if (application?.status === "pending") {
        return reply({
          pendingApproval: true,
          error: "Your barangay personnel account is still awaiting approval.",
        }, 403);
      }

      if (application?.status === "rejected" || profile.account_status === "rejected") {
        return reply({
          error:
            "Your barangay personnel application was not approved. Please contact the barangay.",
        }, 403);
      }

      return reply({
        error: "Your account is not active. Please contact the barangay.",
      }, 403);
    }

    return reply({ ...data, profile });
  } catch (error) {
    console.error("Username authentication error:", error);
    return reply({
      error: error instanceof Error
        ? error.message
        : "The request could not be completed. Please try again.",
    }, 500);
  }
});
