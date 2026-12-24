-- Agelli v0.1 schema. Run in Supabase → SQL Editor (or `supabase db push`).
-- All amounts are integers in øre (1 DKK = 100 øre).
-- Row Level Security is ON for every table. The browser (anon/authenticated key)
-- only gets what the policies allow; payment state is written exclusively by the
-- server with the service-role key (webhooks, server actions).


-- ── Profiles ────────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  role text not null check (role in ('farm', 'buyer', 'carrier')),
  stripe_customer_id text unique,              -- buyers: who we invoice
  created_at timestamptz not null default now()
);

-- ── Farms ───────────────────────────────────────────────────────────────────
create table public.farms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(id) on delete cascade,
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  location text not null default '',
  description text not null default '',
  csa_enabled boolean not null default false,
  stripe_account_id text unique,               -- Accounts v2 id (acct_…)
  payouts_ready boolean not null default false,-- stripe_balance.stripe_transfers active
  created_at timestamptz not null default now()
);

-- ── Carriers (local EV delivery) ───────────────────────────────────────────
create table public.carriers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(id) on delete cascade,
  name text not null,
  stripe_account_id text unique,
  payouts_ready boolean not null default false,
  created_at timestamptz not null default now()
);

-- ── CSA ─────────────────────────────────────────────────────────────────────
create table public.csa_plans (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  name text not null,
  season text not null default '',
  description text not null default '',
  price_ore integer not null check (price_ore >= 1000),
  capacity integer not null default 50 check (capacity > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.csa_memberships (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.csa_plans(id),
  farm_id uuid not null references public.farms(id),
  member_name text not null,
  member_email text not null,
  amount_ore integer not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'transferred', 'refunded', 'expired')),
  checkout_session_id text unique,
  charge_id text,
  created_at timestamptz not null default now()
);

-- ── Pooled restaurant orders ───────────────────────────────────────────────
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles(id),
  title text not null,
  delivery_date date,
  status text not null default 'open'
    check (status in ('open', 'invoiced', 'paid', 'delivered', 'settled', 'cancelled')),
  carrier_id uuid references public.carriers(id),
  carrier_price_ore integer,
  invoice_id text unique,
  hosted_invoice_url text,
  charge_id text,
  created_at timestamptz not null default now()
);

create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  farm_id uuid not null references public.farms(id),
  description text not null,
  quantity numeric(10,2) not null check (quantity > 0),
  unit text not null default 'kg',
  unit_price_ore integer not null check (unit_price_ore > 0),
  created_at timestamptz not null default now()
);

create table public.carrier_bids (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  carrier_id uuid not null references public.carriers(id),
  price_ore integer not null check (price_ore > 0),
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (order_id, carrier_id)
);

-- ── Money movement ledger (server-only) ────────────────────────────────────
create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,        -- also sent to Stripe
  source text not null check (source in ('csa', 'order')),
  source_id uuid not null,
  destination_account text not null,
  amount_ore integer not null check (amount_ore > 0),
  stripe_transfer_id text unique,
  status text not null default 'pending' check (status in ('pending', 'created', 'failed')),
  error text,
  created_at timestamptz not null default now()
);

-- Webhook de-duplication (server-only)
create table public.stripe_events (
  id text primary key,                          -- evt_…
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

-- ── RLS ─────────────────────────────────────────────────────────────────────
alter table public.profiles        enable row level security;
alter table public.farms           enable row level security;
alter table public.carriers        enable row level security;
alter table public.csa_plans       enable row level security;
alter table public.csa_memberships enable row level security;
alter table public.orders          enable row level security;
alter table public.order_lines     enable row level security;
alter table public.carrier_bids    enable row level security;
alter table public.transfers       enable row level security;
alter table public.stripe_events   enable row level security;

-- Grants: the Data API exposes only what we grant (auto-grant was turned off).
-- Column-level grants keep Stripe-managed columns server-only.
grant usage on schema public to anon, authenticated;
grant select on public.farms, public.csa_plans to anon, authenticated;
grant select on public.profiles, public.carriers, public.csa_memberships,
                public.orders, public.order_lines, public.carrier_bids to authenticated;
grant insert (id, email, display_name, role) on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert (owner_id, name, slug, location, description, csa_enabled) on public.farms to authenticated;
grant update (name, slug, location, description, csa_enabled) on public.farms to authenticated;
grant insert (owner_id, name) on public.carriers to authenticated;
grant update (name) on public.carriers to authenticated;
grant insert, update, delete on public.csa_plans to authenticated;
grant insert (buyer_id, title, delivery_date) on public.orders to authenticated;
grant insert (order_id, farm_id, description, quantity, unit, unit_price_ore) on public.order_lines to authenticated;
grant insert (order_id, carrier_id, price_ore, note) on public.carrier_bids to authenticated;
grant update (price_ore, note) on public.carrier_bids to authenticated;
-- transfers, stripe_events: no grants → only the service role can touch them.

-- Helper functions (security definer, so policies don't recurse into each other).
create or replace function public.my_farm_ids() returns setof uuid
  language sql stable security definer set search_path = public
  as $$ select id from farms where owner_id = auth.uid() $$;
create or replace function public.my_carrier_ids() returns setof uuid
  language sql stable security definer set search_path = public
  as $$ select id from carriers where owner_id = auth.uid() $$;
create or replace function public.can_see_order(o uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from orders where id = o and (
      buyer_id = auth.uid()
      or exists (select 1 from order_lines l where l.order_id = o and l.farm_id in (select my_farm_ids()))
      or (exists (select my_carrier_ids()) and (status = 'open' or carrier_id in (select my_carrier_ids())))
    ))
$$;
create or replace function public.is_my_open_order(o uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from orders where id = o and buyer_id = auth.uid() and status = 'open') $$;
revoke all on function public.my_farm_ids, public.my_carrier_ids, public.can_see_order, public.is_my_open_order from public, anon;
grant execute on function public.my_farm_ids to anon; -- returns nothing for anonymous visitors; needed by the public plans policy
grant execute on function public.my_farm_ids, public.my_carrier_ids, public.can_see_order, public.is_my_open_order to authenticated;

-- Profiles: you see and edit only yourself.
create policy "own profile read"   on public.profiles for select using (id = auth.uid());
create policy "own profile insert" on public.profiles for insert with check (id = auth.uid());
create policy "own profile update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Farms: public profile is readable by everyone (CSA pages, marketplace).
create policy "farms public read" on public.farms for select using (true);
create policy "farm owner insert" on public.farms for insert with check (
  owner_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'farm'));
create policy "farm owner update" on public.farms for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "carriers read" on public.carriers for select using (auth.uid() is not null);
create policy "carrier owner insert" on public.carriers for insert with check (
  owner_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'carrier'));
create policy "carrier owner update" on public.carriers for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- CSA plans: active plans are public; owners manage their own.
create policy "plans read" on public.csa_plans for select using (active or farm_id in (select public.my_farm_ids()));
create policy "plans owner write" on public.csa_plans for all
  using (farm_id in (select public.my_farm_ids())) with check (farm_id in (select public.my_farm_ids()));

-- Memberships: the farm sees its members. Created only by the server.
create policy "members farm read" on public.csa_memberships for select using (farm_id in (select public.my_farm_ids()));

-- Orders and lines: visibility via can_see_order().
create policy "orders read" on public.orders for select using (buyer_id = auth.uid() or public.can_see_order(id));
create policy "orders buyer insert" on public.orders for insert with check (
  buyer_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'buyer'));
create policy "lines read" on public.order_lines for select using (public.can_see_order(order_id));
create policy "lines buyer insert" on public.order_lines for insert with check (public.is_my_open_order(order_id));

create policy "bids read" on public.carrier_bids for select using (
  carrier_id in (select public.my_carrier_ids())
  or exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = auth.uid()));
create policy "bids carrier insert" on public.carrier_bids for insert with check (
  carrier_id in (select public.my_carrier_ids())
  and exists (select 1 from public.orders o where o.id = order_id and o.status = 'open'));
create policy "bids carrier update" on public.carrier_bids for update
  using (carrier_id in (select public.my_carrier_ids())) with check (carrier_id in (select public.my_carrier_ids()));

create index on public.order_lines (order_id);
create index on public.order_lines (farm_id);
create index on public.csa_memberships (farm_id);
create index on public.carrier_bids (order_id);
