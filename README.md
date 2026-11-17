# Amaze Admin

Amaze Admin is the internal management application for Amaze Coding Solutions. It brings staff attendance, admissions, student administration, and financial operations into a role-aware web application backed by Supabase.

## Application areas

- **Admin workspace:** administrative dashboard and oversight, staff management, attendance review, student management, student attendance, admissions, and financial controls.
- **Accounts workspace:** collections, outstanding balances, expense register, profit and loss, reconciliation, and reports. Access is restricted by the authenticated role and database row-level security.
- **Staff workspace:** personal attendance and leave-request workflows.
- **Student experience:** student-facing admission and fee information where enabled for the account.
- **Notification Centre:** role-scoped notifications with unread status, filters, and supported in-app destinations.

Available screens and actions depend on the authenticated user's `app_metadata.role` and the database policies. The client interface is not a substitute for Supabase authorization; sensitive reads and writes must remain protected by RLS and trusted server-side functions.

## Technology

- React 19
- Vite 6
- Supabase Auth, Postgres, Row Level Security, and Realtime
- Lucide React
- Spreadsheet/CSV exports via the current `xlsx` dependency

## Local development

Requirements: Node.js 22 or a compatible supported Node.js release, and npm.

1. Clone the repository.
2. Install dependencies:

   ```sh
   npm install
   ```

3. Create a local `.env` file using `.env.example` as a reference. Set the Supabase project URL and publishable key:

   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   ```

4. Start the Vite development server:

   ```sh
   npm run dev
   ```

5. Create a production build:

   ```sh
   npm run build
   ```

6. Preview the production build locally:

   ```sh
   npm run preview
   ```

Never commit real credentials, service-role keys, passwords, or private environment files. The browser must use only the Supabase publishable key; privileged operations belong in appropriately protected server-side functions.

## Supabase configuration

The application expects an existing Supabase project configured with the schema and migrations required by the checked-out application version.

- Apply only the migrations that have been reviewed for the target environment, in order.
- Configure Auth users with trusted `app_metadata.role` values appropriate to their access. Do not use user-editable `user_metadata` as the source of authorization.
- Keep Row Level Security enabled on application tables and views that expose protected data.
- Validate access separately for Admin, Accounts, Staff, Student, and anonymous sessions.
- Configure Supabase Auth redirect URLs for the deployed application origin.
- Enable Realtime for tables that the application subscribes to, including notifications, only after validating the table's RLS and publication configuration.

Do not replay migrations already applied to a production database. Use an isolated non-production Supabase project for functional and RLS testing. A Vercel preview deployment alone does not prove that database operations are isolated from production.

## Vercel deployment

The application is deployed as a Vite single-page application. Configure these Vercel environment variables for each environment:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Use environment-specific Supabase projects for Preview and Production. Confirm the Auth redirect allowlist, deployment commit, build logs, and database target before promoting a deployment. The repository's Vercel configuration supplies the SPA routing fallback.

## Release validation

Before merging or deploying a release, validate at minimum:

- A clean dependency installation and successful `npm run build`.
- Sign-in, sign-out, password-reset, and role resolution.
- Admin, Accounts, Staff, Student, and anonymous database permissions.
- Expense submission, Admin maker-checker review, approval/rejection, and posting behavior.
- Admission, payment, fee-due, allocation, and receipt-correction workflows.
- Attendance and leave-request workflows.
- Notification visibility, unread/read updates, realtime delivery, and each supported navigation destination.
- Spreadsheet and CSV exports, including headers, amounts, dates, and empty-data cases.
- RLS policies and database migrations against the exact target schema.

The integration branches and pull requests are review candidates, not automatic authorization to merge or deploy. Production migrations and production deployments require a separate release decision.

## Available npm scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the local Vite development server |
| `npm run build` | Build the application for production |
| `npm run preview` | Preview the generated production build |

