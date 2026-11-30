-- Run this in the Supabase SQL editor first, then run seed.sql.

create table if not exists meals (
  id      text primary key,
  name    text not null,
  type    text not null check (type in ('breakfast', 'lunch', 'dinner')),
  minutes int  not null,
  -- null for the built-in meals. For recipes a person added, the id of the browser that added it.
  client_id  text,
  source_url text
);

-- Amounts are for 2 people. The server scales them to the chosen party size.
create table if not exists ingredients (
  id      bigint generated always as identity primary key,
  meal_id text    not null references meals(id) on delete cascade,
  name    text    not null,
  amount  numeric not null,
  unit    text    not null,
  aisle   text    not null
);

-- One saved week per browser. slots looks like {"Mon-breakfast": "oats", ...}
create table if not exists plans (
  id         uuid primary key default gen_random_uuid(),
  client_id  text not null unique,
  people     int  not null default 2 check (people between 1 and 8),
  slots      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Only the Express server talks to the database, using the service role key,
-- which bypasses RLS. Turning RLS on with no policies blocks everyone else.
alter table meals       enable row level security;
alter table ingredients enable row level security;
alter table plans       enable row level security;

-- Newer Supabase projects do not give service_role access to tables created in the SQL editor.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
