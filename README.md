# Amaze Admin

Amaze Admin is the internal management application for Amaze Coding Solutions. It is a React single-page application built with Vite and Supabase.

## Application areas

- **Admin:** dashboard and administrative controls, staff account management, staff attendance and leave review, student management and student attendance.
- **Accounts:** financial read access for admissions, receipts, fee balances and payment allocations; expense submission and review workflows; bank statement register and reconciliation.
- **Admissions:** student and course records, admission creation with installment schedules, receipts, fee allocation, receipt correction events and financial exports.
- **Student:** access to the student's own admission and related financial information where the account is linked and the applicable database policies permit it.
- **Notifications:** shared role-aware notification centre.

The exact actions and data visible to a user are controlled by the authenticated role and Supabase Row Level Security (RLS). The application reads the role from the trusted Supabase Auth `app_metadata.role` claim. Do not use editable `user_metadata` as an authorization source.

## Technology

- React 19
- Vite 6
- Supabase JavaScript client
- Supabase Auth, PostgreSQL, RLS and Edge Functions
- SheetJS (`xlsx`) for Excel exports
- Vercel for web deployment

## Environment variables

Create a local `.env` file using `.env.example`:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
```

Only the Supabase project URL and publishable/anon client key belong in browser environment variables. **Never place a Supabase service-role key or other privileged secret in a `VITE_*` variable or client-side source.**

## Local development

Requirements: Node.js 22 or a compatible supported Node.js release, and npm.

```sh
npm install
npm run dev
```

Create a production build locally with:

```sh
npm run build
npm run preview
```

The repository currently does not include a package lockfile. Until one is added and validated, dependency installation is not fully reproducible. Do not use `npm ci` until a valid `package-lock.json` is committed.

## Supabase and database changes

The `supabase/migrations/` directory contains versioned SQL migration sources. The live database may already contain migrations whose source files or timestamps differ from the current branch history.

Before applying any SQL:

1. Read the exact migration file and its preconditions.
2. Check the target project's migration history and actual schema.
3. Confirm whether the migration has already been applied under another version or by another deployment process.
4. Test on an isolated, non-production database with role-specific Auth identities and RLS checks.
5. Obtain explicit approval before any production database change.

**Do not replay migrations simply because a file exists in this repository.** Do not run `supabase/schema.sql` against an existing production project as a shortcut. Preserve existing attendance, admission, payment and audit history.

## Security and access control

- Authorization roles must be assigned through trusted Supabase Auth `app_metadata`.
- Database access must remain protected by RLS and least-privilege grants.
- Admin-only operations must remain behind trusted server-side/Edge Function or database authorization checks.
- Never expose service-role credentials to the browser.
- Validate Admin, Accounts, Staff, Student and unauthenticated access separately before a release.

## Build automation and release workflow

A GitHub Actions build workflow is being introduced on a separate maintenance branch. It installs dependencies and runs `npm run build`; it does not run database migrations or deploy to production.

Use the integration release branch and its reviewed pull requests for release preparation. Do not merge to `main`, apply production migrations or promote a production deployment without explicit release approval.

## Repository notes

- `.env.example` is a template only; use private environment settings for real credentials.
- `vercel.json` provides the SPA fallback route.
- The application uses Excel export functionality in Attendance, Accounts and Admissions. Changes to the `xlsx` dependency must be regression-tested against all export workflows.
