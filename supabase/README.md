# KREI Supabase setup

This folder contains the initial private member-profile schema for the KREI platform.

## Current scope

- Supabase Auth owns login credentials and verified email addresses.
- `public.member_profiles` stores a member's display name and extensible JSON profile.
- Row Level Security (RLS) ensures each authenticated member can read and modify only their own row.
- A database trigger creates an empty profile row after Auth signup.

Do not store passwords, access tokens, API secrets, or payment-card details in `profile_data`.
Treat housing, income, asset, and subscription eligibility details as sensitive personal information. Collect only what the service needs and document purpose, retention, deletion, and consent before launch.

## Apply the schema

1. Open the KREI Supabase project.
2. Go to **SQL Editor** and create a new query.
3. Copy all contents of `schema.sql` into the editor.
4. Run the query.
5. In **Table Editor**, confirm that `public.member_profiles` exists.
6. In **Authentication > Policies` (or Table Editor > Policies), confirm RLS is enabled and the four member policies exist.

The script is designed to be safely re-run: it uses `if not exists` and replaces its named policies, trigger, and functions.

## Application connection

Use these client-side environment variables in the actual web application hosting environment:

- `VITE_SUPABASE_URL` (or the framework's equivalent public URL variable)
- `VITE_SUPABASE_PUBLISHABLE_KEY` (or the framework's equivalent publishable key variable)

Project URL: `https://apvybhqsbifkxgqfmhey.supabase.co`

The publishable key is intended for browser clients; it is not a substitute for RLS. Never expose a `service_role` key or a secret key in browser code, a public repository, or chat.

The current GitHub Pages site is static and does not itself provide an application server. The Subscription Insight app is hosted separately on Vercel. Before wiring the client into that app, confirm its source repository/framework and its existing profile-save/load implementation so the integration preserves existing behavior. Add the two public environment variables to that app's Vercel project, then redeploy.

## Signup and redirect settings

In Supabase **Authentication > URL Configuration**:

- Set the Site URL to the production application URL that will own login.
- Add the exact production and local development callback URLs used by that application to Redirect URLs.
- Do not guess these URLs; confirm them from the application before saving.

Configure email confirmation and the email templates before opening public registration. Test signup, confirmation, login, logout, password reset, and redirect behavior with a non-production test account first.

## Important launch checks

- Confirm each member can access only their own row using two separate test accounts.
- Confirm unauthenticated users cannot read or write member rows.
- Define a profile JSON schema in the application and validate it before saving.
- Provide account deletion and personal-data deletion procedures.
- Finalize privacy notice, terms, retention period, and consent language before collecting real member data.
