# SerbisyoGo — Supabase connection

This package keeps the existing HTML/CSS interface and replaces real-account authentication and service-request storage with Supabase.

## Supabase project
- Project URL: `https://vdcxgozcvrukpzjfwrjz.supabase.co`
- Edge Function: `username-auth`
- Public browser key: publishable key in `script.js` (safe to expose when RLS is enabled)
- Never place the Supabase service-role/secret key in frontend files or GitHub.

## Files
- `index.html` — current interface, updated to require an 8-character password
- `script.js` — Supabase login, registration, session restore, request listing/submission/status update
- `supabase/functions/username-auth/index.ts` — source for the deployed username auth function

## Existing database objects verified
- `profiles`
- `service_requests`
- `request_history`
- `account_applications`
- RLS is enabled on all four tables.
- The auth user trigger creates a resident profile.
- Request status history and request code triggers are present.

## Important limitations / next steps
1. Keep the existing `style.css` file in the same folder as `index.html` and `script.js`.
2. The current app's staff form can record a request only for an already-registered resident with a unique matching full name. If two residents share a name, ask for a username-based resident selector before saving.
3. The official account approval screen is not part of the current HTML. An authorized official must review `account_applications` through a secured admin interface or Supabase until that screen is added.
4. Demo accounts and demo records remain browser-local only; they are not real Supabase accounts.
5. The deployed Edge Function uses the project's server-side environment variables. The service-role key is never placed in this package.
6. Test with a new resident account first. Do not use the hardcoded demo accounts for real login.

## Run
Place `index.html`, `style.css`, and `script.js` together and serve the folder using a local web server or static hosting.
