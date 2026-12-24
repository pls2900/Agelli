-- Agelli: blocks inside fields, and field/block type (normal / tunnel).
-- Run in Supabase → SQL Editor after 0003.

alter table public.fields
  add column kind text not null default 'normal' check (kind in ('normal', 'tunnel'));

create table public.blocks (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  field_id uuid not null references public.fields(id) on delete cascade,
  code text not null,                          -- "B1", "B2" … per field, or the farmer's own
  name text not null default '',
  area_m2 integer check (area_m2 is null or area_m2 > 0),
  kind text not null default 'normal' check (kind in ('normal', 'tunnel')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (field_id, code),
  check (code ~ '^[A-Za-z0-9ÆØÅæøå_. -]{1,30}$')
);
create index on public.blocks (field_id);

-- Auto id per field: next free "B<n>".
create or replace function public.blocks_auto_code() returns trigger
  language plpgsql security definer set search_path = public as $$
declare n int;
begin
  new.code := nullif(btrim(coalesce(new.code, '')), '');
  if new.code is null then
    perform pg_advisory_xact_lock(hashtext(new.field_id::text));
    select coalesce(max((substring(code from '^B(\d+)$'))::int), 0) + 1 into n
      from blocks where field_id = new.field_id and code ~ '^B\d+$';
    new.code := 'B' || n;
  end if;
  return new;
end $$;
create trigger blocks_auto_code before insert on public.blocks
  for each row execute function public.blocks_auto_code();

-- A planting is on the whole field (block_id null) or on one block of that field.
alter table public.plantings add column block_id uuid references public.blocks(id) on delete cascade;
create index on public.plantings (block_id);

alter table public.blocks enable row level security;
grant select, insert, update, delete on public.blocks to authenticated;
grant all on public.blocks to service_role;

create policy "blocks owner" on public.blocks for all
  using (farm_id in (select public.my_farm_ids()))
  with check (farm_id in (select public.my_farm_ids())
              and exists (select 1 from public.fields f where f.id = field_id and f.farm_id = blocks.farm_id));

-- Plantings: the block (if any) must belong to the planting's field.
drop policy "plantings owner" on public.plantings;
create policy "plantings owner" on public.plantings for all
  using (farm_id in (select public.my_farm_ids()))
  with check (farm_id in (select public.my_farm_ids())
              and exists (select 1 from public.fields f where f.id = field_id and f.farm_id = plantings.farm_id)
              and (block_id is null or exists (select 1 from public.blocks b where b.id = block_id and b.field_id = plantings.field_id)));
