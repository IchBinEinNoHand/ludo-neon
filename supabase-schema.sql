-- LUDO NEON – vollständiges Supabase-Schema für einen NEUEN Projektstart
-- Nicht erneut auf das bereits eingerichtete Projekt anwenden.

create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique check (room_code ~ '^[A-Z0-9]{6}$'),
  status text not null default 'waiting' check (status in ('waiting','playing','finished')),
  max_players integer not null default 4 check (max_players in (2,4)),
  created_at timestamptz not null default now()
);

create table if not exists public.game_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  seat integer not null check (seat between 1 and 4),
  is_host boolean not null default false,
  joined_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete cascade,
  unique (room_id, seat)
);

create unique index if not exists game_players_room_user_unique
  on public.game_players(room_id,user_id) where user_id is not null;
create index if not exists idx_game_rooms_status on public.game_rooms(status);
create index if not exists idx_game_players_room on public.game_players(room_id);

create table if not exists public.game_states (
  room_id uuid primary key references public.game_rooms(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.game_rooms enable row level security;
alter table public.game_players enable row level security;
alter table public.game_states enable row level security;

create or replace function public.is_room_member(check_room_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_players p
    where p.room_id = check_room_id and p.user_id = (select auth.uid())
  );
$$;
grant execute on function public.is_room_member(uuid) to authenticated;

drop policy if exists "Room members can read rooms" on public.game_rooms;
drop policy if exists "Room members can read players" on public.game_players;
drop policy if exists "Room members can read game states" on public.game_states;
create policy "Room members can read rooms" on public.game_rooms
  for select to authenticated using (public.is_room_member(id));
create policy "Room members can read players" on public.game_players
  for select to authenticated using (public.is_room_member(room_id));
create policy "Room members can read game states" on public.game_states
  for select to authenticated using (public.is_room_member(room_id));
grant select on public.game_rooms, public.game_players, public.game_states to authenticated;

create or replace function public.create_game_room(p_display_name text,p_max_players integer default 4)
returns table(room_id uuid,room_code text) language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid(); v_room_id uuid; v_code text;
begin
  if v_user_id is null then raise exception 'Anmeldung erforderlich'; end if;
  if char_length(trim(p_display_name)) not between 1 and 20 then raise exception 'Name muss 1 bis 20 Zeichen lang sein'; end if;
  if p_max_players not in (2,4) then raise exception 'Es sind nur zwei oder vier Spieler erlaubt'; end if;
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
    exit when not exists (select 1 from public.game_rooms r where r.room_code=v_code);
  end loop;
  insert into public.game_rooms(room_code,max_players) values(v_code,p_max_players) returning id into v_room_id;
  insert into public.game_players(room_id,user_id,display_name,seat,is_host)
    values(v_room_id,v_user_id,trim(p_display_name),1,true);
  insert into public.game_states(room_id,state) values(v_room_id,'{}'::jsonb);
  return query select v_room_id,v_code;
end;
$$;

create or replace function public.join_game_room(p_room_code text,p_display_name text)
returns table(room_id uuid,seat integer) language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid(); v_room public.game_rooms%rowtype; v_seat integer;
begin
  if v_user_id is null then raise exception 'Anmeldung erforderlich'; end if;
  if char_length(trim(p_display_name)) not between 1 and 20 then raise exception 'Name muss 1 bis 20 Zeichen lang sein'; end if;
  select * into v_room from public.game_rooms r where r.room_code=upper(trim(p_room_code)) for update;
  if not found then raise exception 'Spielraum nicht gefunden'; end if;
  if v_room.status <> 'waiting' then raise exception 'Spielraum ist nicht mehr offen'; end if;
  select p.seat into v_seat from public.game_players p where p.room_id=v_room.id and p.user_id=v_user_id;
  if found then return query select v_room.id,v_seat; return; end if;
  select s.seat into v_seat from generate_series(1,v_room.max_players) as s(seat)
    where not exists(select 1 from public.game_players p where p.room_id=v_room.id and p.seat=s.seat)
    order by s.seat limit 1;
  if v_seat is null then raise exception 'Spielraum ist voll'; end if;
  insert into public.game_players(room_id,user_id,display_name,seat,is_host)
    values(v_room.id,v_user_id,trim(p_display_name),v_seat,false);
  return query select v_room.id,v_seat;
end;
$$;

revoke all on function public.create_game_room(text,integer) from public,anon;
revoke all on function public.join_game_room(text,text) from public,anon;
grant execute on function public.create_game_room(text,integer) to authenticated;
grant execute on function public.join_game_room(text,text) to authenticated;

-- Supabase-Realtime: Tabellen für Lobby-Updates publizieren.
do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='game_rooms') then
    alter publication supabase_realtime add table public.game_rooms;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='game_players') then
    alter publication supabase_realtime add table public.game_players;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='game_states') then
    alter publication supabase_realtime add table public.game_states;
  end if;
end $$;
