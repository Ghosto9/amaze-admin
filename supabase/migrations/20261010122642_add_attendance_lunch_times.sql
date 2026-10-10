alter table public.attendance
  add column if not exists lunch_start timestamptz,
  add column if not exists lunch_end timestamptz;

