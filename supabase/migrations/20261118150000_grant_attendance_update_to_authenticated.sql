-- Allows authenticated role to execute attendance upserts that require UPDATE.
-- The existing Admin-only RLS UPDATE policy remains the authorization boundary.
grant update on table public.student_attendance to authenticated;
