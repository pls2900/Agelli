-- Agelli: fields (marker), plantings (dyrkningsplan) and harvests (høst).
-- Run in Supabase → SQL Editor after 0001 and 0002.

create table public.fields (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  code text not null,                          -- "M1", "M2" … or the farmer's own, e.g. "Bakken-3"
  name text not null default '',
  area_m2 integer check (area_m2 is null or area_m2 > 0),
  soil text not null default '',
  notes text not null default '',
  geometry jsonb,                              -- GeoJSON Polygon / MultiPolygon (WGS84)
  created_at timestamptz not null default now(),
  unique (farm_id, code),
  check (code ~ '^[A-Za-z0-9ÆØÅæøå_. -]{1,30}$')
);

-- Auto id: if no code is given, use the next free "M<n>" for that farm.
create or replace function public.fields_auto_code() returns trigger
  language plpgsql security definer set search_path = public as $$
declare n int;
begin
  new.code := nullif(btrim(coalesce(new.code, '')), '');
  if new.code is null then
    perform pg_advisory_xact_lock(hashtext(new.farm_id::text));
    select coalesce(max((substring(code from '^M(\d+)$'))::int), 0) + 1 into n
      from fields where farm_id = new.farm_id and code ~ '^M\d+$';
    new.code := 'M' || n;
  end if;
  return new;
end $$;
create trigger fields_auto_code before insert on public.fields
  for each row execute function public.fields_auto_code();

create table public.plantings (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  field_id uuid not null references public.fields(id) on delete cascade,
  crop text not null,
  family text not null,                        -- crop family key, see lib/rotation.ts
  season_year integer not null check (season_year between 2000 and 2100),
  sow_date date,
  harvest_start date,
  harvest_end date,
  status text not null default 'planned' check (status in ('planned', 'sown', 'harvesting', 'done')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table public.harvests (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  planting_id uuid not null references public.plantings(id) on delete cascade,
  harvested_on date not null default current_date,
  kg numeric(10,2) not null check (kg > 0),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index on public.fields (farm_id);
create index on public.plantings (field_id, season_year);
create index on public.plantings (farm_id, season_year);
create index on public.harvests (planting_id);

alter table public.fields    enable row level security;
alter table public.plantings enable row level security;
alter table public.harvests  enable row level security;

-- A farm's fields, plans and harvests are private to the farm owner.
grant select, insert, update, delete on public.fields, public.plantings, public.harvests to authenticated;
grant all on public.fields, public.plantings, public.harvests to service_role;

create policy "fields owner" on public.fields for all
  using (farm_id in (select public.my_farm_ids())) with check (farm_id in (select public.my_farm_ids()));
create policy "plantings owner" on public.plantings for all
  using (farm_id in (select public.my_farm_ids()))
  with check (farm_id in (select public.my_farm_ids())
              and exists (select 1 from public.fields f where f.id = field_id and f.farm_id = plantings.farm_id));
create policy "harvests owner" on public.harvests for all
  using (farm_id in (select public.my_farm_ids()))
  with check (farm_id in (select public.my_farm_ids())
              and exists (select 1 from public.plantings p where p.id = planting_id and p.farm_id = harvests.farm_id));
