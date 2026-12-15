-- v51: in-app notifications (bell icon in the dashboard header).
-- A row is created for the catalog owner when a lead, quote request or order comes in.

create table if not exists app_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('lead', 'quote', 'order')),
  title text not null,
  body text,
  flipbook_id uuid references flipbooks(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists app_notifications_user_idx on app_notifications (user_id, read_at, created_at desc);

alter table app_notifications enable row level security;
drop policy if exists app_notifications_select_own on app_notifications;
create policy app_notifications_select_own on app_notifications for select using (auth.uid() = user_id);
drop policy if exists app_notifications_update_own on app_notifications;
create policy app_notifications_update_own on app_notifications for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists app_notifications_delete_own on app_notifications;
create policy app_notifications_delete_own on app_notifications for delete using (auth.uid() = user_id);

create or replace function notify_owner_on_new_request()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_kind text;
  v_title text;
  v_fb_title text;
  v_name text;
begin
  select title into v_fb_title from flipbooks where id = new.flipbook_id;
  if tg_table_name = 'flipbook_leads' then
    v_kind := 'lead';
    v_title := '새 리드가 들어왔어요';
    v_name := new.name;
  elsif tg_table_name = 'quote_requests' then
    v_kind := 'quote';
    v_title := '새 견적 요청이 왔어요';
    v_name := new.name;
  else
    v_kind := 'order';
    v_title := '새 주문 요청이 왔어요';
    v_name := new.buyer_name;
  end if;

  insert into app_notifications (user_id, kind, title, body, flipbook_id)
  values (new.owner_id, v_kind, v_title, coalesce(v_name, '') || ' · ' || coalesce(v_fb_title, ''), new.flipbook_id);
  return new;
end;
$$;

drop trigger if exists app_notify_lead on flipbook_leads;
create trigger app_notify_lead after insert on flipbook_leads
  for each row execute function notify_owner_on_new_request();
drop trigger if exists app_notify_quote on quote_requests;
create trigger app_notify_quote after insert on quote_requests
  for each row execute function notify_owner_on_new_request();
drop trigger if exists app_notify_order on orders;
create trigger app_notify_order after insert on orders
  for each row execute function notify_owner_on_new_request();
