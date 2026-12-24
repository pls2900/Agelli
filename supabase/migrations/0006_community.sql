-- Agelli: community – questions & answers, helpful votes, events with sign-up.
-- Run in Supabase → SQL Editor after 0005.
-- Everyone who is signed in can read and take part. Authors edit/delete their own posts.

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null default '',        -- set by trigger from the profile (can't be faked)
  author_role text not null default '',
  author_farm text not null default '',
  tag text not null default 'andet' check (tag in ('jord', 'afgroeder', 'skadedyr', 'dyr', 'maskiner', 'salg', 'andet')),
  title text not null check (length(title) between 3 and 200),
  body text not null default '' check (length(body) <= 10000),
  solved_answer_id uuid,
  answer_count integer not null default 0,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.answers (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null default '',
  author_role text not null default '',
  author_farm text not null default '',
  body text not null check (length(body) between 1 and 10000),
  helpful_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.topics add constraint topics_solved_fk foreign key (solved_answer_id) references public.answers(id) on delete set null;

create table public.answer_votes (
  answer_id uuid not null references public.answers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null default '',
  author_role text not null default '',
  author_farm text not null default '',
  title text not null check (length(title) between 3 and 200),
  starts_at timestamptz not null,
  place text not null default '',
  description text not null default '' check (length(description) <= 5000),
  capacity integer check (capacity is null or capacity > 0),
  signup_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.event_signups (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_name text not null default '',          -- shown to the organiser, set by trigger
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index on public.topics (last_activity_at desc);
create index on public.topics (tag, last_activity_at desc);
create index on public.answers (topic_id, created_at);
create index on public.events (starts_at);

-- ── Triggers: author stamp, counters, rules ────────────────────────────────
create or replace function public.stamp_author() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  new.author_id := auth.uid();
  select p.display_name, p.role, coalesce((select f.name from farms f where f.owner_id = p.id), '')
    into new.author_name, new.author_role, new.author_farm
    from profiles p where p.id = auth.uid();
  if new.author_name is null then raise exception 'Profil mangler'; end if;
  return new;
end $$;
create trigger topics_author before insert on public.topics for each row execute function public.stamp_author();
create trigger answers_author before insert on public.answers for each row execute function public.stamp_author();
create trigger events_author before insert on public.events for each row execute function public.stamp_author();

create or replace function public.stamp_signup() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  new.user_id := auth.uid();
  select coalesce(nullif(p.display_name, ''), p.email) || coalesce(' · ' || (select f.name from farms f where f.owner_id = p.id), '')
    into new.user_name from profiles p where p.id = auth.uid();
  return new;
end $$;
create trigger signups_stamp before insert on public.event_signups for each row execute function public.stamp_signup();

create or replace function public.touch_updated() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger topics_touch before update of title, body, tag on public.topics for each row execute function public.touch_updated();
create trigger answers_touch before update of body on public.answers for each row execute function public.touch_updated();

-- The solved answer must belong to the topic.
create or replace function public.check_solved() returns trigger language plpgsql as $$
begin
  if new.solved_answer_id is not null and not exists (
    select 1 from answers a where a.id = new.solved_answer_id and a.topic_id = new.id) then
    raise exception 'Svaret hører ikke til dette spørgsmål';
  end if;
  return new;
end $$;
create trigger topics_solved before update of solved_answer_id on public.topics for each row execute function public.check_solved();

create or replace function public.count_answers() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update topics set answer_count = answer_count + 1, last_activity_at = now() where id = new.topic_id;
  else
    update topics set answer_count = greatest(answer_count - 1, 0) where id = old.topic_id;
  end if;
  return null;
end $$;
create trigger answers_count after insert or delete on public.answers for each row execute function public.count_answers();

create or replace function public.count_votes() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from answers where id = new.answer_id and author_id = new.user_id) then
      raise exception 'Du kan ikke stemme på dit eget svar';
    end if;
    update answers set helpful_count = helpful_count + 1 where id = new.answer_id;
  else
    update answers set helpful_count = greatest(helpful_count - 1, 0) where id = old.answer_id;
  end if;
  return null;
end $$;
create trigger votes_count after insert or delete on public.answer_votes for each row execute function public.count_votes();

create or replace function public.count_signups() returns trigger
  language plpgsql security definer set search_path = public as $$
declare cap int; n int;
begin
  if tg_op = 'INSERT' then
    select capacity, signup_count into cap, n from events where id = new.event_id for update;
    if cap is not null and n >= cap then raise exception 'Arrangementet er fuldt'; end if;
    update events set signup_count = signup_count + 1 where id = new.event_id;
  else
    update events set signup_count = greatest(signup_count - 1, 0) where id = old.event_id;
  end if;
  return null;
end $$;
create trigger signups_count after insert or delete on public.event_signups for each row execute function public.count_signups();

-- ── Access ─────────────────────────────────────────────────────────────────
alter table public.topics        enable row level security;
alter table public.answers       enable row level security;
alter table public.answer_votes  enable row level security;
alter table public.events        enable row level security;
alter table public.event_signups enable row level security;

grant select, delete on public.topics, public.answers, public.events to authenticated;
grant insert (tag, title, body) on public.topics to authenticated;
grant update (tag, title, body, solved_answer_id) on public.topics to authenticated;
grant insert (topic_id, body) on public.answers to authenticated;
grant update (body) on public.answers to authenticated;
grant insert (title, starts_at, place, description, capacity) on public.events to authenticated;
grant update (title, starts_at, place, description, capacity) on public.events to authenticated;
grant select, insert, delete on public.answer_votes to authenticated;
grant select, delete on public.event_signups to authenticated;
grant insert (event_id) on public.event_signups to authenticated;
grant all on public.topics, public.answers, public.answer_votes, public.events, public.event_signups to service_role;

create policy "topics read" on public.topics for select using (auth.uid() is not null);
create policy "topics insert" on public.topics for insert with check (auth.uid() is not null);
create policy "topics own update" on public.topics for update using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "topics own delete" on public.topics for delete using (author_id = auth.uid());

create policy "answers read" on public.answers for select using (auth.uid() is not null);
create policy "answers insert" on public.answers for insert with check (auth.uid() is not null);
create policy "answers own update" on public.answers for update using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "answers own delete" on public.answers for delete using (author_id = auth.uid());

create policy "votes read" on public.answer_votes for select using (auth.uid() is not null);
create policy "votes own" on public.answer_votes for insert with check (user_id = auth.uid());
create policy "votes own delete" on public.answer_votes for delete using (user_id = auth.uid());

create policy "events read" on public.events for select using (auth.uid() is not null);
create policy "events insert" on public.events for insert with check (auth.uid() is not null and starts_at > now() - interval '1 day');
create policy "events own update" on public.events for update using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "events own delete" on public.events for delete using (author_id = auth.uid());

-- Sign-ups: you see your own; the organiser sees who signed up for their event.
create policy "signups read" on public.event_signups for select using (
  user_id = auth.uid() or exists (select 1 from public.events e where e.id = event_id and e.author_id = auth.uid()));
create policy "signups own" on public.event_signups for insert with check (
  user_id = auth.uid() and exists (select 1 from public.events e where e.id = event_id and e.starts_at > now()));
create policy "signups own delete" on public.event_signups for delete using (user_id = auth.uid());
