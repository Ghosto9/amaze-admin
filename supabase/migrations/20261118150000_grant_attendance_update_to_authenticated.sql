-- Allow authenticated users to perform UPDATE statements on attendance rows.
-- Row-level security remains responsible for restricting attendance updates to admins.
grant update on table public.student_attendance to authenticated;
