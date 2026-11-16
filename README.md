# Attendance Amaze

A small online staff attendance app. Staff sign in with their own Supabase account, clock in and out, see their shift history, and submit annual, sick, emergency, or other leave requests. An administrator can view the team log, approve or reject requests, and download an Excel-compatible CSV workbook.

Live app: https://attendance-amaze.vercel.app

## Set up the online data store

1. Create a Supabase project and open its SQL Editor.
2. Run [`supabase/schema.sql`](supabase/schema.sql).
3. In Supabase Auth, create one email/password account for each staff member. Set each user's `user_metadata.full_name` to the name to show in the attendance log.
4. For the manager account, set `app_metadata.role` to `admin`. This must be app metadata, which staff cannot edit themselves.
5. For local development, copy the project's URL and publishable key from the API settings into a local `.env` file using `.env.example` as the template.

## Run locally

```sh
npm install
npm run dev
```

## Deploy to Vercel

This project is configured in Vercel with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The Vercel rewrite is included. Supabase Auth's allowed redirect URLs should include the deployed site URL.

The manager's **Export Excel CSV** button downloads a UTF-8 CSV that opens directly in Excel, including lunch start/end and total net hours. Staff can start and end one lunch break per shift; total hours exclude the lunch duration. Timestamps are displayed in the browser's local timezone; the database stores them as UTC timestamps.

Staff and the manager can submit leave requests from the **Leave requests** section. Requests remain pending until an administrator reviews them; managers cannot approve their own request. The leave request table and row-level security policies are included in `supabase/schema.sql` and the versioned migration under `supabase/migrations/`.

Administrators can correct a staff clock-out from the **Recent team activity** table. A correction requires an actual clock-out time and a reason; the database records the original value, corrected value, Admin user ID, and server timestamp in the append-only `attendance_corrections` audit table. The **Clock-out correction history** section is Admin-only. Normal staff clock-in, lunch, and clock-out actions remain unchanged. Apply the versioned attendance-correction migrations in `supabase/migrations/` after the base attendance schema.

