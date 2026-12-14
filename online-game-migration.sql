-- LUDO NEON v0.6: server-authoritative online game actions
-- Run this AFTER the existing v0.5 setup in the same Supabase project.

-- New rooms can be either two-player or four-player rooms. NOT VALID keeps
-- older rows readable while rejecting any new three-player room.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='game_rooms_two_or_four_check'
      and conrelid='public.game_rooms'::regclass
  ) then
    alter table public.game_rooms
      add constraint game_rooms_two_or_four_check check (max_players in (2,4)) not valid;
  end if;
end
$$;

-- Keep old three-player rooms from accepting more joins after the 2/4-player
-- mode change. Existing rooms remain readable until their host closes them.
create or replace function public.join_game_room(p_room_code text,p_display_name text)
returns table(room_id uuid,seat integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_room public.game_rooms%rowtype;
  v_seat integer;
begin
  if v_user_id is null then raise exception 'Anmeldung erforderlich'; end if;
  if char_length(trim(p_display_name)) not between 1 and 20 then
    raise exception 'Name muss 1 bis 20 Zeichen lang sein';
  end if;
  select * into v_room from public.game_rooms
    where room_code=upper(trim(p_room_code)) for update;
  if not found then raise exception 'Spielraum nicht gefunden'; end if;
  if v_room.max_players not in (2,4) then
    raise exception 'Dieser Spielraum verwendet eine nicht mehr unterstützte Spielerzahl';
  end if;
  if v_room.status <> 'waiting' then raise exception 'Spielraum ist nicht mehr offen'; end if;

  select p.seat into v_seat from public.game_players p
    where p.room_id=v_room.id and p.user_id=v_user_id;
  if found then return query select v_room.id,v_seat; return; end if;

  select seats.seat into v_seat
    from generate_series(1,v_room.max_players) as seats(seat)
    where not exists(
      select 1 from public.game_players p
      where p.room_id=v_room.id and p.seat=seats.seat
    )
    order by seats.seat limit 1;
  if v_seat is null then raise exception 'Spielraum ist voll'; end if;

  insert into public.game_players(room_id,user_id,display_name,seat,is_host)
    values(v_room.id,v_user_id,trim(p_display_name),v_seat,false);
  return query select v_room.id,v_seat;
end;
$$;

revoke all on function public.join_game_room(text,text) from public,anon;
grant execute on function public.join_game_room(text,text) to authenticated;

create or replace function public.start_game_room(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.game_rooms%rowtype;
  v_count integer;
  v_players jsonb;
  v_state jsonb;
begin
  if v_uid is null then raise exception 'Anmeldung erforderlich'; end if;
  select * into v_room from public.game_rooms where id = p_room_id for update;
  if not found then raise exception 'Spielraum nicht gefunden'; end if;
  if not exists (select 1 from public.game_players where room_id=p_room_id and user_id=v_uid and is_host) then
    raise exception 'Nur der Gastgeber kann das Spiel starten';
  end if;
  if v_room.status <> 'waiting' then raise exception 'Das Spiel wurde bereits gestartet'; end if;
  if v_room.max_players not in (2,4) then raise exception 'Nur Zwei- oder Vier-Spieler-Räume sind erlaubt'; end if;
  select count(*) into v_count from public.game_players where room_id=p_room_id;
  if v_count <> v_room.max_players then raise exception 'Für diese Partie werden genau so viele Spieler wie freie Plätze benötigt'; end if;

  select jsonb_agg(jsonb_build_object(
    'user_id', user_id,
    'name', display_name,
    'seat', seat,
    'color', case
      when v_room.max_players=2 then case seat when 1 then 'yellow' else 'green' end
      else case seat when 1 then 'yellow' when 2 then 'red' when 3 then 'green' else 'blue' end
    end,
    'is_host', is_host,
    'pieces', jsonb_build_array(-1,-1,-1,-1)
  ) order by seat) into v_players
  from public.game_players where room_id=p_room_id;

  v_state := jsonb_build_object(
    'players', v_players,
    'turn', 0,
    'dice', null,
    'six_count', 0,
    'finished', false,
    'winner', null,
    'revision', 1
  );
  update public.game_states set state=v_state, updated_at=now() where room_id=p_room_id;
  update public.game_rooms set status='playing' where id=p_room_id;
  return v_state;
end;
$$;

create or replace function public.roll_game_dice(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_state jsonb;
  v_players jsonb;
  v_turn integer;
  v_six integer;
  v_dice integer;
  v_next integer;
  v_count integer;
begin
  if v_uid is null then raise exception 'Anmeldung erforderlich'; end if;
  if not public.is_room_member(p_room_id) then raise exception 'Kein Zugriff auf diesen Spielraum'; end if;
  perform 1 from public.game_rooms where id=p_room_id and status='playing' for update;
  if not found then raise exception 'Das Spiel läuft nicht'; end if;
  select state into v_state from public.game_states where room_id=p_room_id for update;
  if v_state is null then raise exception 'Spielstand fehlt'; end if;
  if coalesce((v_state->>'finished')::boolean,false) then raise exception 'Das Spiel ist beendet'; end if;
  v_players := v_state->'players';
  v_turn := (v_state->>'turn')::integer;
  if (v_players->v_turn->>'user_id')::uuid <> v_uid then raise exception 'Du bist nicht am Zug'; end if;
  if v_state->'dice' is not null and v_state->'dice' <> 'null'::jsonb then raise exception 'Du musst zuerst deinen Zug ausführen'; end if;
  v_dice := 1 + floor(random()*6)::integer;
  v_six := case when v_dice=6 then coalesce((v_state->>'six_count')::integer,0)+1 else 0 end;
  if v_six >= 3 then
    v_count := jsonb_array_length(v_players);
    v_next := (v_turn+1) % v_count;
    v_state := jsonb_set(v_state,'{turn}',to_jsonb(v_next));
    v_state := jsonb_set(v_state,'{dice}','null'::jsonb);
    v_state := jsonb_set(v_state,'{six_count}','0'::jsonb);
    v_state := jsonb_set(v_state,'{last_message}',to_jsonb('Drei Sechsen – Zug verfällt.'::text));
  else
    v_state := jsonb_set(v_state,'{dice}',to_jsonb(v_dice));
    v_state := jsonb_set(v_state,'{six_count}',to_jsonb(v_six));
    v_state := v_state - 'last_message';
  end if;
  v_state := jsonb_set(v_state,'{revision}',to_jsonb(coalesce((v_state->>'revision')::integer,0)+1));
  update public.game_states set state=v_state,updated_at=now() where room_id=p_room_id;
  return v_state;
end;
$$;

create or replace function public.move_game_piece(p_room_id uuid,p_piece integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_state jsonb;
  v_players jsonb;
  v_player jsonb;
  v_turn integer;
  v_dice integer;
  v_piece_pos integer;
  v_target integer;
  v_start integer;
  v_abs integer;
  v_step integer;
  v_i integer;
  v_j integer;
  v_other_pos integer;
  v_other_start integer;
  v_blockers integer;
  v_captured boolean := false;
  v_bonus boolean := false;
  v_all_home boolean;
  v_next integer;
  v_color text;
  v_count integer;
begin
  if v_uid is null then raise exception 'Anmeldung erforderlich'; end if;
  if p_piece not between 0 and 3 then raise exception 'Ungültige Figur'; end if;
  if not public.is_room_member(p_room_id) then raise exception 'Kein Zugriff auf diesen Spielraum'; end if;
  perform 1 from public.game_rooms where id=p_room_id and status='playing' for update;
  if not found then raise exception 'Das Spiel läuft nicht'; end if;
  select state into v_state from public.game_states where room_id=p_room_id for update;
  v_players := v_state->'players';
  v_turn := (v_state->>'turn')::integer;
  if (v_players->v_turn->>'user_id')::uuid <> v_uid then raise exception 'Du bist nicht am Zug'; end if;
  if v_state->'dice' is null or v_state->'dice'='null'::jsonb then raise exception 'Bitte zuerst würfeln'; end if;
  v_dice := (v_state->>'dice')::integer;
  v_player := v_players->v_turn;
  v_piece_pos := (v_player->'pieces'->>p_piece)::integer;
  v_color := v_player->>'color';
  v_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
  if v_start<0 then raise exception 'Ungültige Spielfarbe'; end if;

  if v_piece_pos=-1 then
    if v_dice<>6 then raise exception 'Zum Starten brauchst du eine Sechs'; end if;
    v_abs := v_start;
    v_blockers := 0;
    for v_i in 0..jsonb_array_length(v_players)-1 loop
      v_color := v_players->v_i->>'color';
      v_other_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
      if v_other_start<0 then raise exception 'Ungültige Spielfarbe'; end if;
      for v_j in 0..3 loop
        v_other_pos := (v_players->v_i->'pieces'->>v_j)::integer;
        if v_other_pos>=0 and v_other_pos<52 and (v_other_start+v_other_pos)%52=v_abs then
          v_blockers := v_blockers+1;
        end if;
      end loop;
    end loop;
    if v_blockers>=2 then raise exception 'Das Startfeld ist durch eine Blockade gesperrt'; end if;
    v_target := 0;
  else
    v_target := v_piece_pos+v_dice;
    if v_target>57 then raise exception 'Du musst exakt ins Ziel würfeln'; end if;
    for v_step in 1..v_dice loop
      if v_piece_pos+v_step < 52 then
        v_abs := (v_start+v_piece_pos+v_step) % 52;
        v_blockers := 0;
        for v_i in 0..jsonb_array_length(v_players)-1 loop
          v_color := v_players->v_i->>'color';
          v_other_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
          for v_j in 0..3 loop
            v_other_pos := (v_players->v_i->'pieces'->>v_j)::integer;
            if v_other_pos>=0 and v_other_pos<52 and (v_other_start+v_other_pos)%52=v_abs then
              v_blockers := v_blockers+1;
            end if;
          end loop;
        end loop;
        if v_blockers>=2 then raise exception 'Eine Blockade versperrt den Weg'; end if;
      end if;
    end loop;
  end if;

  -- A double-piece blockade on the destination also blocks entry.
  if v_target<52 then
    v_abs := (v_start+v_target)%52;
    v_blockers := 0;
    for v_i in 0..jsonb_array_length(v_players)-1 loop
      v_color := v_players->v_i->>'color';
      v_other_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
      for v_j in 0..3 loop
        v_other_pos := (v_players->v_i->'pieces'->>v_j)::integer;
        if v_other_pos>=0 and v_other_pos<52 and (v_other_start+v_other_pos)%52=v_abs then
          v_blockers := v_blockers+1;
        end if;
      end loop;
    end loop;
    if v_blockers>=2 then raise exception 'Das Zielfeld ist durch eine Blockade gesperrt'; end if;
  end if;

  v_player := jsonb_set(v_player,array['pieces',p_piece::text],to_jsonb(v_target));
  v_players := jsonb_set(v_players,array[v_turn::text],v_player);

  -- Capture opponents on non-safe outer-track squares.
  if v_target<52 and v_abs not in (0,8,13,21,26,34,39,47) then
    for v_i in 0..jsonb_array_length(v_players)-1 loop
      if v_i<>v_turn then
        v_color := v_players->v_i->>'color';
        v_other_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
        for v_j in 0..3 loop
          v_other_pos := (v_players->v_i->'pieces'->>v_j)::integer;
          if v_other_pos>=0 and v_other_pos<52 and (v_other_start+v_other_pos)%52=v_abs then
            v_players := jsonb_set(v_players,array[v_i::text,'pieces',v_j::text],to_jsonb(-1));
            v_captured := true;
          end if;
        end loop;
      end if;
    end loop;
  end if;

  select bool_and((x.value)::integer=57) into v_all_home
  from jsonb_array_elements_text(v_players->v_turn->'pieces') as x(value);
  if v_all_home then
    update public.game_rooms set status='finished' where id=p_room_id;
    v_state := jsonb_set(v_state,'{finished}','true'::jsonb);
    v_state := jsonb_set(v_state,'{winner}',to_jsonb(v_players->v_turn->>'name'));
    v_state := jsonb_set(v_state,'{dice}','null'::jsonb);
  else
    v_bonus := (v_dice=6 or v_captured or v_target=57);
    v_state := jsonb_set(v_state,'{dice}','null'::jsonb);
    if not v_bonus then
      v_count := jsonb_array_length(v_players);
      v_next := (v_turn+1)%v_count;
      v_state := jsonb_set(v_state,'{turn}',to_jsonb(v_next));
      v_state := jsonb_set(v_state,'{six_count}','0'::jsonb);
    end if;
  end if;
  v_state := jsonb_set(v_state,'{players}',v_players);
  v_state := jsonb_set(v_state,'{revision}',to_jsonb(coalesce((v_state->>'revision')::integer,0)+1));
  update public.game_states set state=v_state,updated_at=now() where room_id=p_room_id;
  return v_state;
end;
$$;

revoke all on function public.start_game_room(uuid) from public,anon;
revoke all on function public.roll_game_dice(uuid) from public,anon;
revoke all on function public.move_game_piece(uuid,integer) from public,anon;
grant execute on function public.start_game_room(uuid) to authenticated;
grant execute on function public.roll_game_dice(uuid) to authenticated;
grant execute on function public.move_game_piece(uuid,integer) to authenticated;

create or replace function public.pass_game_turn(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_state jsonb;
  v_players jsonb;
  v_turn integer;
  v_dice integer;
  v_i integer;
  v_j integer;
  v_k integer;
  v_step integer;
  v_pos integer;
  v_start integer;
  v_abs integer;
  v_other_start integer;
  v_other_pos integer;
  v_blockers integer;
  v_piece_has_move boolean;
  v_has_move boolean := false;
  v_color text;
  v_count integer;
begin
  if v_uid is null then raise exception 'Anmeldung erforderlich'; end if;
  if not public.is_room_member(p_room_id) then raise exception 'Kein Zugriff auf diesen Spielraum'; end if;
  perform 1 from public.game_rooms where id=p_room_id and status='playing' for update;
  if not found then raise exception 'Das Spiel läuft nicht'; end if;
  select state into v_state from public.game_states where room_id=p_room_id for update;
  v_players := v_state->'players';
  v_turn := (v_state->>'turn')::integer;
  if (v_players->v_turn->>'user_id')::uuid <> v_uid then raise exception 'Du bist nicht am Zug'; end if;
  if v_state->'dice' is null or v_state->'dice'='null'::jsonb then raise exception 'Es gibt keinen offenen Würfelwurf'; end if;
  v_dice := (v_state->>'dice')::integer;
  v_color := v_players->v_turn->>'color';
  v_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
  if v_start<0 then raise exception 'Ungültige Spielfarbe'; end if;

  for v_j in 0..3 loop
    v_pos := (v_players->v_turn->'pieces'->>v_j)::integer;
    v_piece_has_move := false;
    if v_pos=-1 then
      v_piece_has_move := (v_dice=6);
      if v_piece_has_move then
        v_abs := v_start;
        v_blockers := 0;
        for v_i in 0..jsonb_array_length(v_players)-1 loop
          v_color := v_players->v_i->>'color';
          v_other_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
          if v_other_start<0 then raise exception 'Ungültige Spielfarbe'; end if;
          for v_k in 0..3 loop
            v_other_pos := (v_players->v_i->'pieces'->>v_k)::integer;
            if v_other_pos>=0 and v_other_pos<52 and (v_other_start+v_other_pos)%52=v_abs then
              v_blockers := v_blockers+1;
            end if;
          end loop;
        end loop;
        if v_blockers>=2 then v_piece_has_move := false; end if;
      end if;
    elsif v_pos+v_dice<=57 then
      v_piece_has_move := true;
      for v_step in 1..v_dice loop
        if v_pos+v_step<52 then
          v_abs := (v_start+v_pos+v_step)%52;
          v_blockers := 0;
          for v_i in 0..jsonb_array_length(v_players)-1 loop
            v_color := v_players->v_i->>'color';
            v_other_start := case v_color when 'yellow' then 0 when 'red' then 13 when 'green' then 26 when 'blue' then 39 else -1 end;
            for v_k in 0..3 loop
              v_other_pos := (v_players->v_i->'pieces'->>v_k)::integer;
              if v_other_pos>=0 and v_other_pos<52 and (v_other_start+v_other_pos)%52=v_abs then
                v_blockers := v_blockers+1;
              end if;
            end loop;
          end loop;
          if v_blockers>=2 then v_piece_has_move := false; exit; end if;
        end if;
      end loop;
    end if;
    if v_piece_has_move then v_has_move := true; exit; end if;
  end loop;
  if v_has_move then raise exception 'Es gibt noch mindestens einen möglichen Zug'; end if;
  -- A six still grants another roll, even when every piece is blocked.
  if v_dice=6 then
    v_state := jsonb_set(v_state,'{dice}','null'::jsonb);
    v_state := jsonb_set(v_state,'{revision}',to_jsonb(coalesce((v_state->>'revision')::integer,0)+1));
    update public.game_states set state=v_state,updated_at=now() where room_id=p_room_id;
    return v_state;
  end if;
  v_count := jsonb_array_length(v_players);
  v_state := jsonb_set(v_state,'{turn}',to_jsonb((v_turn+1)%v_count));
  v_state := jsonb_set(v_state,'{dice}','null'::jsonb);
  v_state := jsonb_set(v_state,'{six_count}','0'::jsonb);
  v_state := jsonb_set(v_state,'{revision}',to_jsonb(coalesce((v_state->>'revision')::integer,0)+1));
  update public.game_states set state=v_state,updated_at=now() where room_id=p_room_id;
  return v_state;
end;
$$;
revoke all on function public.pass_game_turn(uuid) from public,anon;
grant execute on function public.pass_game_turn(uuid) to authenticated;

-- Keep the membership helper private to authenticated clients.
revoke all on function public.is_room_member(uuid) from public, anon;
grant execute on function public.is_room_member(uuid) to authenticated;
