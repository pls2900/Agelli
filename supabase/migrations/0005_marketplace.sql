-- Agelli: marketplace – kitchens post requests, farms make offers, favourite farms first.
-- Run in Supabase → SQL Editor after 0004.

create table public.buyer_favorites (
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  farm_id uuid not null references public.farms(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (buyer_id, farm_id)
);

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  buyer_name text not null default '',          -- shown to farms (profiles are private)
  title text not null,
  needed_by date,
  note text not null default '',
  favorites_first_hours integer not null default 24 check (favorites_first_hours between 0 and 168),
  status text not null default 'open' check (status in ('open', 'converted', 'cancelled')),
  order_id uuid references public.orders(id),
  created_at timestamptz not null default now()
);

create table public.request_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  product text not null,
  quantity numeric(10,2) not null check (quantity > 0),
  unit text not null default 'kg',
  max_unit_price_ore integer check (max_unit_price_ore is null or max_unit_price_ore > 0),
  position integer not null default 0
);

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  item_id uuid not null references public.request_items(id) on delete cascade,
  farm_id uuid not null references public.farms(id) on delete cascade,
  quantity numeric(10,2) not null check (quantity > 0),
  unit_price_ore integer not null check (unit_price_ore > 0),
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  accepted_quantity numeric(10,2),
  created_at timestamptz not null default now(),
  unique (item_id, farm_id)
);

create index on public.requests (buyer_id);
create index on public.requests (status, created_at);
create index on public.request_items (request_id);
create index on public.offers (request_id);
create index on public.offers (farm_id);

-- Can the signed-in farm see this request? Favourites at once, others after the head start.
create or replace function public.farm_can_see_request(r uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from requests q
    where q.id = r and q.status = 'open'
      and exists (select 1 from farms f where f.owner_id = auth.uid())
      and (
        now() >= q.created_at + make_interval(hours => q.favorites_first_hours)
        or exists (select 1 from buyer_favorites bf where bf.buyer_id = q.buyer_id and bf.farm_id in (select my_farm_ids()))
      ))
$$;
create or replace function public.is_my_request(r uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from requests where id = r and buyer_id = auth.uid()) $$;
-- A farm keeps seeing requests it has offered on, also after they close.
create or replace function public.farm_offered_on(r uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from offers where request_id = r and farm_id in (select my_farm_ids())) $$;
revoke all on function public.farm_can_see_request, public.is_my_request, public.farm_offered_on from public, anon;
grant execute on function public.farm_can_see_request, public.is_my_request, public.farm_offered_on to authenticated;

alter table public.buyer_favorites enable row level security;
alter table public.requests        enable row level security;
alter table public.request_items   enable row level security;
alter table public.offers          enable row level security;

grant select, insert, delete on public.buyer_favorites to authenticated;
grant select on public.requests, public.request_items, public.offers to authenticated;
grant insert (buyer_id, buyer_name, title, needed_by, note, favorites_first_hours) on public.requests to authenticated;
grant update (title, needed_by, note) on public.requests to authenticated;
grant insert (request_id, product, quantity, unit, max_unit_price_ore, position) on public.request_items to authenticated;
grant insert (request_id, item_id, farm_id, quantity, unit_price_ore, note) on public.offers to authenticated;
grant update (quantity, unit_price_ore, note) on public.offers to authenticated;
grant delete on public.offers to authenticated;
grant all on public.buyer_favorites, public.requests, public.request_items, public.offers to service_role;

-- Favourites: the kitchen manages its own; a farm can see that it is someone's favourite.
create policy "fav buyer" on public.buyer_favorites for all
  using (buyer_id = auth.uid()) with check (buyer_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'buyer'));
create policy "fav farm read" on public.buyer_favorites for select using (farm_id in (select public.my_farm_ids()));

-- Requests: the kitchen sees its own; farms see open ones they are allowed to see.
create policy "req buyer read" on public.requests for select using (buyer_id = auth.uid());
create policy "req farm read" on public.requests for select using (public.farm_can_see_request(id) or public.farm_offered_on(id));
create policy "req buyer insert" on public.requests for insert with check (
  buyer_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'buyer'));
create policy "req buyer update" on public.requests for update using (buyer_id = auth.uid() and status = 'open') with check (buyer_id = auth.uid());

create policy "items read" on public.request_items for select
  using (public.is_my_request(request_id) or public.farm_can_see_request(request_id) or public.farm_offered_on(request_id));
create policy "items buyer insert" on public.request_items for insert with check (public.is_my_request(request_id));

-- Offers: the farm sees and edits its own pending offers; the kitchen sees offers on its requests.
create policy "offers farm read" on public.offers for select using (farm_id in (select public.my_farm_ids()));
create policy "offers buyer read" on public.offers for select using (public.is_my_request(request_id));
create policy "offers farm insert" on public.offers for insert with check (
  farm_id in (select public.my_farm_ids())
  and public.farm_can_see_request(request_id)
  and exists (select 1 from public.request_items i where i.id = item_id and i.request_id = offers.request_id));
create policy "offers farm update" on public.offers for update
  using (farm_id in (select public.my_farm_ids()) and status = 'pending' and public.farm_can_see_request(request_id))
  with check (farm_id in (select public.my_farm_ids()));
create policy "offers farm delete" on public.offers for delete
  using (farm_id in (select public.my_farm_ids()) and status = 'pending');
