-- v52: address book (imported contacts, e.g. from a BizCard export).
-- Separate from flipbook_leads (people who submitted a form on a catalog).

create table if not exists address_book (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  company text check (company is null or char_length(company) <= 120),
  department text check (department is null or char_length(department) <= 60),
  title text check (title is null or char_length(title) <= 60),
  email text check (email is null or char_length(email) <= 200),
  phone text check (phone is null or char_length(phone) <= 40),
  extra jsonb not null default '{}'::jsonb,
  source text not null default 'import',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, email)
);
create index if not exists address_book_owner_idx on address_book (owner_id, created_at desc);

alter table address_book enable row level security;
drop policy if exists address_book_own on address_book;
create policy address_book_own on address_book for all
  using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
