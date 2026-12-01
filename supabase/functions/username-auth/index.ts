
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// =====================================
// CORS CONFIGURATION
// =====================================

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// =====================================
// RESPONSE HELPER
// =====================================

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
    },
  });

// =====================================
// AUTHORIZATION HELPER
// =====================================

const getBearerToken = (req: Request) => {
  const header = req.headers.get("Authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
};

// =====================================
// MAIN EDGE FUNCTION
// =====================================

Deno.serve(async (req: Request) => {

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }

  if (req.method !== "POST") {
    return reply({ error: "Method not allowed." }, 405);
  }

  try {

    // =====================================
    // GET REQUEST DATA
    // =====================================

    const body = await req.json();

    const {
      action,
      username: rawUsername,
      password,
      fullName,
      requestedRole,
      barangay_id: rawBarangayId,
      applicationId,
      decision,
      reviewNote,
    } = body;

    const username =
      typeof rawUsername === "string"
        ? rawUsername.trim().toLowerCase()
        : "";

    // SerbisyoGo is exclusively for Barangay Ampayon
    const BARANGAY_ID = "Ampayon";
    const barangayId = BARANGAY_ID;

    // =====================================
    // SUPABASE CONFIGURATION
    // =====================================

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
      auth: { persistSession: false },
    });

    // =====================================
    // LIST AND REVIEW ACCOUNT APPLICATIONS
    // =====================================

    if (
      action === "listApplications" ||
      action === "reviewApplication"
    ) {

      const token = getBearerToken(req);

      if (!token) {
        return reply({
          error: "Please log in again to review applications.",
        }, 401);
      }

      const { data: authData, error: authError } =
        await admin.auth.getUser(token);

      if (authError || !authData.user) {
        return reply({
          error: "Your session is invalid. Please log in again.",
        }, 401);
      }

      // Verify official account

      const { data: actor, error: actorError } = await admin
        .from("profiles")
        .select("id, role, account_status, barangay_id")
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
          error:
            "Only an active Barangay Official / Captain can review applications.",
        }, 403);
      }

      // =====================================
      // LIST APPLICATIONS
      // =====================================

      if (action === "listApplications") {

        const { data: applications, error: listError } =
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
            .eq("barangay_id", actor.barangay_id)
            .order("created_at", { ascending: false });

        if (listError) throw listError;

        const userIds = [
          ...new Set(
            (applications || []).map((app) => app.user_id)
          ),
        ];

        let profileMap = new Map<
          string,
          { full_name?: string; username?: string }
        >();

        if (userIds.length > 0) {

          const { data: profiles, error: profilesError } =
            await admin
              .from("profiles")
              .select("id, full_name, username")
              .in("id", userIds);

          if (profilesError) throw profilesError;

          profileMap = new Map(
            (profiles || []).map((profile) => [
              profile.id,
              profile,
            ])
          );
        }

        const formattedApplications = (applications || []).map(
          (app) => ({
            ...app,
            full_name:
              profileMap.get(app.user_id)?.full_name || "Applicant",
            username:
              profileMap.get(app.user_id)?.username || "",
          })
        );

        return reply({
          applications: formattedApplications,
        });
      }

      // =====================================
      // REVIEW APPLICATION
      // =====================================

      if (
        typeof applicationId !== "string" ||
        !["approved", "rejected"].includes(decision)
      ) {
        return reply({
          error: "Invalid application review details.",
        }, 400);
      }

      const { data: application, error: applicationError } =
        await admin
          .from("account_applications")
          .select(`
            id,
            user_id,
            requested_role,
            barangay_id,
            status
          `)
          .eq("id", applicationId)
          .eq("barangay_id", actor.barangay_id)
          .eq("status", "pending")
          .maybeSingle();

      if (applicationError) throw applicationError;

      if (!application) {
        return reply({
          error:
            "Application not found or it has already been reviewed.",
        }, 404);
      }

      
      
      
      
      // =====================================
      // VERIFY APPLICANT
      // =====================================

      const { data: applicantProfile, error: applicantError } =
        await admin
          .from("profiles")
          .select("id, role, account_status, barangay_id")
          .eq("id", application.user_id)
          .maybeSingle();

      if (applicantError) throw applicantError;

      if (
        !applicantProfile ||
        applicantProfile.role !== "resident" ||
        !["active", "pending"].includes(applicantProfile.account_status)
      ) {
        return reply({
          error:
            "Applicant profile is missing or is no longer awaiting approval.",
        }, 409);
      }

      // =====================================
      // DETERMINE PROFILE CHANGES
      // =====================================

      const profileChanges =
        decision === "approved"
          ? {
              role: application.requested_role,
              account_status: "active",
              barangay_id: application.barangay_id,
              updated_at: new Date().toISOString(),
            }
          : {
              role: "resident",
              account_status: "rejected",
              updated_at: new Date().toISOString(),
            };

      // =====================================
      // UPDATE APPLICANT PROFILE
      // =====================================

      const { data: updatedProfile, error: profileUpdateError } =
        await admin
          .from("profiles")
          .update(profileChanges)
          .eq("id", application.user_id)
          .select("id")
          .maybeSingle();

      if (profileUpdateError) throw profileUpdateError;

      if (!updatedProfile) {
        throw new Error(
          "Applicant profile could not be updated. Please check the profile record."
        );
      }

      // =====================================
      // UPDATE APPLICATION RECORD
      // =====================================

      const { data: updatedApplication, error: applicationUpdateError } =
        await admin
          .from("account_applications")
          .update({
            status: decision,
            review_note:
              typeof reviewNote === "string"
                ? reviewNote.trim()
                : null,
            reviewed_by: actor.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", application.id)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();

      if (applicationUpdateError || !updatedApplication) {

        // Restore the original applicant profile

        const { error: rollbackError } = await admin
          .from("profiles")
          .update({
            role: applicantProfile.role,
            account_status: applicantProfile.account_status,
            barangay_id: applicantProfile.barangay_id,
            updated_at: new Date().toISOString(),
          })
          .eq("id", application.user_id);

        if (rollbackError) {
          console.error("Profile rollback failed:", rollbackError);
        }

        if (applicationUpdateError) throw applicationUpdateError;

        throw new Error(
          "Application status could not be updated. The profile update was rolled back."
        );
      }


      return reply({
        success: true,
        message:
          decision === "approved"
            ? "Application approved successfully."
            : "Application rejected successfully.",
      });
    }

    // =====================================
    // VALIDATE LOGIN AND REGISTRATION
    // =====================================

    if (action !== "register" && action !== "login") {
      return reply({
        error: "Unsupported action.",
      }, 400);
    }

    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
      return reply({
        error:
          "Username must be 3-30 characters and use letters, numbers, dots, underscores or hyphens.",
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

    const email = `${username}@login.serbisyo.app`;

    // =====================================
    // REGISTER ACCOUNT
    // =====================================

    if (action === "register") {

      if (
        typeof fullName !== "string" ||
        fullName.trim().length < 2
      ) {
        return reply({
          error: "Enter your full name.",
        }, 400);
      }

      if (
        ![
          "resident",
          "staff_secretary",
          "official_captain",
        ].includes(requestedRole)
      ) {
        return reply({
          error: "Choose a valid account type.",
        }, 400);
      }

      const { data: existing, error: lookupError } =
        await admin
          .from("profiles")
          .select("id")
          .eq("username", username)
          .limit(1);

      if (lookupError) throw lookupError;

      if (existing?.length) {
        return reply({
          error: "That username is already taken.",
        }, 409);
      }

      // Create authentication user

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
        return reply({
          error: createError.message,
        }, 400);
      }

      const userId = created.user.id;

      // =====================================
      // PERSONNEL REGISTRATION
      // =====================================

      if (requestedRole !== "resident") {

        if (!barangayId) {
          await admin.auth.admin.deleteUser(userId);

          return reply({
            error:
              "Please provide your Barangay ID or name.",
          }, 400);
        }

        const applicationRole =
          requestedRole === "staff_secretary"
            ? "staff"
            : "official";

        // Ensure profile is pending and assigned to barangay

        const { error: profileError } = await admin
          .from("profiles")
          .update({
            full_name: fullName.trim(),
            username,
            role: "resident",
            account_status: "pending",
            barangay_id: barangayId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", userId);

        if (profileError) {
          await admin.auth.admin.deleteUser(userId);
          throw profileError;
        }

        // Create application

        const { error: pendingError } = await admin
          .from("account_applications")
          .insert({
            user_id: userId,
            requested_role: applicationRole,
            barangay_id: barangayId,
            status: "pending",
          });

        if (pendingError) {
          await admin.auth.admin.deleteUser(userId);
          throw pendingError;
        }

        return reply({
          success: true,
          pendingApproval: true,
          message:
            "Registration submitted. Your account is awaiting barangay approval.",
        }, 201);
      }

      // =====================================
      // RESIDENT REGISTRATION
      // =====================================

      const { error: residentProfileError } = await admin
        .from("profiles")
        .update({
          full_name: fullName.trim(),
          username,
          barangay_id: BARANGAY_ID,
          role: "resident",
          account_status: "active",
          updated_at: new Date().toISOString(),
        })
        .eq("id", userId);

      if (residentProfileError) throw residentProfileError;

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

    const client = createClient(url, publishableKey, {
      auth: { persistSession: false },
    });

    const { data, error } =
      await client.auth.signInWithPassword({
        email,
        password,
      });

    if (error || !data.user) {
      return reply({
        error: "Incorrect username or password.",
      }, 401);
    }

    // Retrieve profile

    const { data: profile, error: profileError } =
      await admin
        .from("profiles")
        .select(`
          role,
          full_name,
          username,
          account_status,
          barangay_id
        `)
        .eq("id", data.user.id)
        .single();

    if (profileError || !profile) {
      await client.auth.signOut();

      throw new Error(
        profileError?.message || "Account profile not found."
      );
    }

    // Check personnel approval

    if (profile.account_status !== "active") {

      const { data: application, error: applicationError } =
        await admin
          .from("account_applications")
          .select("status")
          .eq("user_id", data.user.id)
          .maybeSingle();

      if (applicationError) throw applicationError;

      await client.auth.signOut();

      if (application?.status === "pending") {
        return reply({
          pendingApproval: true,
          error:
            "Your barangay personnel account is still awaiting approval.",
        }, 403);
      }

      if (
        application?.status === "rejected" ||
        profile.account_status === "rejected"
      ) {
        return reply({
          error:
            "Your barangay personnel application was not approved. Please contact the barangay.",
        }, 403);
      }

      return reply({
        error:
          "Your account is not active. Please contact the barangay.",
      }, 403);
    }

    return reply({
      ...data,
      profile,
    });

  } catch (error) {

    console.error("Username authentication error:", error);

    return reply({
      error:
        error instanceof Error
          ? error.message
          : "The request could not be completed. Please try again.",
    }, 500);
  }
});
