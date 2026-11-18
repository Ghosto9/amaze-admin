-- Remediate the Accounts student-reference SECURITY DEFINER view.
-- The view must apply caller RLS and retain its existing minimal projection.
alter view public.v_accounts_student_reference
  set (security_invoker = true);
