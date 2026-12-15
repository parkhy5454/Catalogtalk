-- v54: push notifications for chat messages.
-- A new chat message calls the app (/api/push/chat) through pg_net. The app then sends a
-- push to each recipient's subscribed devices. The URL and shared secret live in push_config,
-- which only the database owner and the service role can read (RLS on, no policies).

create extension if not exists pg_net;

-- One row per device (browser) that allowed notifications.
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
alter table push_subscriptions enable row level security;

drop policy if exists push_subscriptions_own on push_subscriptions;
create policy push_subscriptions_own on push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Settings for the webhook call (push_url, push_secret). Filled in by hand in the SQL editor.
create table if not exists push_config (
  key text primary key,
  value text not null
);
alter table push_config enable row level security;

create or replace function notify_chat_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  select value into v_url from push_config where key = 'push_url';
  select value into v_secret from push_config where key = 'push_secret';
  -- Not configured yet: do nothing, the message is saved as usual.
  if v_url is null or v_secret is null then
    return new;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    body := jsonb_build_object(
      'thread_id', new.thread_id,
      'sender_id', new.sender_id,
      'body', new.body,
      'catalog_title', new.catalog_title,
      'file_name', new.file_name,
      'file_type', new.file_type
    )
  );
  return new;
end;
$$;

drop trigger if exists chat_messages_push on chat_messages;
create trigger chat_messages_push
  after insert on chat_messages
  for each row execute function notify_chat_push();
