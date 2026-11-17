create schema if not exists private;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  module text not null check (module in ('accounts','admissions','fees','attendance','students','system')),
  event_type text not null,
  title text not null,
  message text not null,
  priority text not null default 'information' check (priority in ('critical','action_required','information')),
  entity_table text,
  entity_id uuid,
  action_url text,
  dedupe_key text not null unique,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);
create index if not exists notifications_recipient_created_idx on public.notifications (recipient_id, created_at desc);
create index if not exists notifications_recipient_unread_idx on public.notifications (recipient_id, read_at) where read_at is null;
alter table public.notifications enable row level security;
revoke all privileges on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_read_own on public.notifications for select to authenticated using (recipient_id = (select auth.uid()));
create policy notifications_mark_own_read on public.notifications for update to authenticated using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

create table if not exists public.notification_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  module text not null check (module in ('accounts','admissions','fees','attendance','students','system')),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, module)
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon;
grant select, insert, update on public.notification_preferences to authenticated;
create policy notification_preferences_read_own on public.notification_preferences for select to authenticated using (user_id = (select auth.uid()));
create policy notification_preferences_insert_own on public.notification_preferences for insert to authenticated with check (user_id = (select auth.uid()));
create policy notification_preferences_update_own on public.notification_preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function private.emit_notification(
  p_recipient uuid, p_actor uuid, p_module text, p_event_type text, p_title text, p_message text,
  p_priority text, p_entity_table text, p_entity_id uuid, p_action_url text, p_dedupe_key text
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if p_recipient is null or p_recipient = p_actor then return; end if;
  if exists (select 1 from public.notification_preferences np where np.user_id = p_recipient and np.module = p_module and np.enabled = false) then return; end if;
  insert into public.notifications (recipient_id, actor_id, module, event_type, title, message, priority, entity_table, entity_id, action_url, dedupe_key)
  values (p_recipient, p_actor, p_module, p_event_type, p_title, p_message, p_priority, p_entity_table, p_entity_id, p_action_url, p_dedupe_key)
  on conflict (dedupe_key) do nothing;
end;
$$;
revoke all on function private.emit_notification(uuid,uuid,text,text,text,text,text,text,uuid,text,text) from public, anon, authenticated;

create or replace function private.notify_expense_event()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare u record;
begin
  if tg_op = 'INSERT' and new.approval_status = 'pending' and new.status = 'submitted' then
    for u in select id from auth.users where raw_app_meta_data->>'role' = 'admin' loop
      perform private.emit_notification(u.id, new.created_by, 'accounts', 'expense_submitted', 'Expense awaiting approval',
        coalesce(new.party, 'An expense') || ' · ₹' || to_char(coalesce(new.amount,0), 'FM999999999990D00'),
        'action_required', 'expenses', new.id, '/accounts?tab=expenses', 'expense:' || new.id::text || ':submitted');
    end loop;
  elsif tg_op = 'UPDATE' and old.approval_status is distinct from new.approval_status and new.approval_status in ('approved','rejected') then
    perform private.emit_notification(new.created_by, new.reviewed_by, 'accounts', 'expense_' || new.approval_status,
      case when new.approval_status = 'approved' then 'Expense approved' else 'Expense rejected' end,
      coalesce(new.party, 'Your expense') || case when new.approval_status = 'rejected' and nullif(new.rejection_reason,'') is not null then ' · ' || new.rejection_reason else '' end,
      'information', 'expenses', new.id, '/accounts?tab=expenses', 'expense:' || new.id::text || ':' || new.approval_status);
  end if;
  return new;
end;
$$;
revoke all on function private.notify_expense_event() from public, anon, authenticated;

create or replace function private.notify_admission_event()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare u record;
begin
  if tg_op = 'INSERT' then
    for u in select id from auth.users where raw_app_meta_data->>'role' in ('admin','accounts') loop
      perform private.emit_notification(u.id, auth.uid(), 'admissions', 'admission_created', 'New admission recorded',
        'Admission ' || coalesce(new.admission_number, new.id::text) || ' has been created.',
        'information', 'admissions', new.id, '/admin', 'admission:' || new.id::text || ':created');
    end loop;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    for u in select id from auth.users where raw_app_meta_data->>'role' = 'accounts' loop
      perform private.emit_notification(u.id, auth.uid(), 'admissions', 'admission_status_changed', 'Admission status updated',
        'Admission ' || coalesce(new.admission_number, new.id::text) || ' is now ' || coalesce(new.status,'updated') || '.',
        'information', 'admissions', new.id, '/accounts', 'admission:' || new.id::text || ':status:' || coalesce(new.status,'unknown'));
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_admission_event() from public, anon, authenticated;

create or replace function private.notify_payment_event()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare u record;
begin
  for u in select id from auth.users where raw_app_meta_data->>'role' in ('admin','accounts') loop
    perform private.emit_notification(u.id, coalesce(new.received_by, auth.uid()), 'fees', 'payment_received', 'Fee payment recorded',
      'Receipt ' || coalesce(new.receipt_number, new.id::text) || ' · ₹' || to_char(coalesce(new.amount_received,0), 'FM999999999990D00'),
      'information', 'payments', new.id, '/accounts?tab=collections', 'payment:' || new.id::text || ':recorded');
  end loop;
  return new;
end;
$$;
revoke all on function private.notify_payment_event() from public, anon, authenticated;

create or replace function private.notify_leave_event()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare u record;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    for u in select id from auth.users where raw_app_meta_data->>'role' = 'admin' loop
      perform private.emit_notification(u.id, new.user_id, 'attendance', 'leave_requested', 'Staff leave request',
        coalesce(new.staff_name, 'A staff member') || ' requested ' || coalesce(new.leave_type,'leave') || ' from ' || new.start_date::text || ' to ' || new.end_date::text || '.',
        'action_required', 'leave_requests', new.id, '/admin?view=attendance', 'leave:' || new.id::text || ':requested');
    end loop;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    perform private.emit_notification(new.user_id, auth.uid(), 'attendance', 'leave_' || new.status, 'Leave request ' || initcap(new.status),
      'Your leave request from ' || new.start_date::text || ' to ' || new.end_date::text || ' was ' || new.status || '.',
      'information', 'leave_requests', new.id, '/attendance', 'leave:' || new.id::text || ':' || new.status);
  end if;
  return new;
end;
$$;
revoke all on function private.notify_leave_event() from public, anon, authenticated;

create or replace function private.notify_student_event()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare u record;
begin
  for u in select id from auth.users where raw_app_meta_data->>'role' = 'admin' loop
    perform private.emit_notification(u.id, auth.uid(), 'students', 'student_registered', 'New student registered',
      coalesce(new.full_name, 'A student') || case when new.student_code is not null then ' · ' || new.student_code else '' end,
      'information', 'students', new.id, '/admin', 'student:' || new.id::text || ':registered');
  end loop;
  return new;
end;
$$;
revoke all on function private.notify_student_event() from public, anon, authenticated;

drop trigger if exists expenses_notification_trigger on public.expenses;
create trigger expenses_notification_trigger after insert or update of approval_status on public.expenses for each row execute function private.notify_expense_event();
drop trigger if exists admissions_notification_trigger on public.admissions;
create trigger admissions_notification_trigger after insert or update of status on public.admissions for each row execute function private.notify_admission_event();
drop trigger if exists payments_notification_trigger on public.payments;
create trigger payments_notification_trigger after insert on public.payments for each row execute function private.notify_payment_event();
drop trigger if exists leave_requests_notification_trigger on public.leave_requests;
create trigger leave_requests_notification_trigger after insert or update of status on public.leave_requests for each row execute function private.notify_leave_event();
drop trigger if exists students_notification_trigger on public.students;
create trigger students_notification_trigger after insert on public.students for each row execute function private.notify_student_event();

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
