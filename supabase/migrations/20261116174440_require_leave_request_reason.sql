update public.leave_requests
set reason = 'Reason not recorded (legacy request)'
where reason is null;

alter table public.leave_requests
  alter column reason set not null;

alter table public.leave_requests
  add constraint leave_requests_reason_nonblank
  check (nullif(btrim(reason), '') is not null);