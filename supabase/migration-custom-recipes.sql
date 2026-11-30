-- Run this once in the Supabase SQL editor if you already ran schema.sql before custom recipes existed.
-- (If you are setting up from scratch, schema.sql already includes these columns.)

alter table meals add column if not exists client_id  text;
alter table meals add column if not exists source_url text;
create index if not exists meals_client_id_idx on meals (client_id);
