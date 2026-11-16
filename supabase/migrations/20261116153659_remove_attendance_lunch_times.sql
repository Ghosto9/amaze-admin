alter table public.attendance
  drop column if exists lunch_start,
  drop column if exists lunch_end;
