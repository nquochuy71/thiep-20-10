alter table public.loto_session_tickets drop constraint loto_session_tickets_reactions_used_check;
alter table public.loto_session_tickets add constraint loto_session_tickets_reactions_used_check
  check (reactions_used between 0 and 60);
alter table public.loto_session_tickets drop constraint loto_session_tickets_mode_check;
alter table public.loto_session_tickets add constraint loto_session_tickets_mode_check
  check (mark_mode in ('auto','manual','blind'));

create unique index loto_one_open_session on public.loto_sessions ((true))
  where status in ('waiting','playing','paused');

create table private.loto_round_history (
  round_id bigint primary key,
  session_code text not null,
  title text not null,
  started_at timestamptz,
  finished_at timestamptz not null,
  draw_count smallint not null check (draw_count between 0 and 60),
  player_count integer not null check (player_count >= 0),
  winners jsonb not null check (jsonb_typeof(winners) = 'array')
);
create index loto_round_history_recent on private.loto_round_history (finished_at desc, round_id desc);
create table private.loto_player_stats (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  games_played integer not null check (games_played >= 0),
  wins integer not null check (wins between 0 and games_played)
);
alter table private.loto_round_history enable row level security;
alter table private.loto_player_stats enable row level security;
revoke all on private.loto_round_history, private.loto_player_stats from public, anon, authenticated;

create function private.archive_loto_round(p_round_id bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_round public.loto_sessions;
  v_winners jsonb;
begin
  select * into v_round from public.loto_sessions where id=p_round_id and status='finished';
  if not found then return; end if;

  select coalesce(jsonb_agg(jsonb_build_object('user_id', w.winner->>'user_id',
    'display_name', w.winner->>'display_name', 'ticket_number', w.winner->'ticket_number',
    'draw_order', w.winner->'draw_order', 'winning_number', w.winner->'winning_number',
    'rows', coalesce(nullif(result.kinh_rows,'[]'::jsonb),nullif(st.kinh_rows,'[]'::jsonb),
      w.winner->'kinh_rows','[]'::jsonb)) order by w.position),'[]'::jsonb)
  into v_winners
  from jsonb_array_elements(v_round.winner_summary) with ordinality w(winner, position)
  left join public.loto_session_tickets st on st.session_id=p_round_id and st.ticket_id=(w.winner->>'ticket_id')::bigint
  cross join lateral private.evaluate_ticket_against_drawn((w.winner->>'ticket_id')::bigint,
    array(select d.number from public.loto_drawn_numbers d where d.session_id=p_round_id
      and d.draw_order <= coalesce((w.winner->>'draw_order')::int,v_round.total_drawn) order by d.draw_order)) result;

  insert into private.loto_round_history (round_id,session_code,title,started_at,finished_at,draw_count,player_count,winners)
  values (p_round_id,v_round.session_code,v_round.title,v_round.started_at,
    coalesce(v_round.finished_at,v_round.updated_at),v_round.total_drawn,
    (select count(*) from public.loto_session_tickets where session_id=p_round_id),v_winners)
  on conflict (round_id) do nothing;
  if not found then return; end if;

  if v_round.started_at is not null then
    insert into private.loto_player_stats (user_id,games_played,wins)
    select st.user_id,1,(exists(select 1 from jsonb_array_elements(v_winners) w where w->>'user_id'=st.user_id::text))::int
    from public.loto_session_tickets st where st.session_id=p_round_id
    on conflict (user_id) do update set
      games_played=private.loto_player_stats.games_played+excluded.games_played,
      wins=private.loto_player_stats.wins+excluded.wins;
  end if;

  delete from private.loto_round_history where round_id in (
    select round_id from private.loto_round_history order by finished_at desc,round_id desc offset 20
  );
end;
$$;

create function private.loto_archive_on_finish()
returns trigger language plpgsql set search_path = ''
as $$
begin
  perform private.archive_loto_round(new.id);
  return null;
end;
$$;
revoke execute on function private.archive_loto_round(bigint), private.loto_archive_on_finish() from public, anon, authenticated;
create trigger loto_archive_on_finish after update of status on public.loto_sessions
for each row when (old.status is distinct from new.status and new.status='finished')
execute function private.loto_archive_on_finish();

do $$
declare v_id bigint;
begin
  for v_id in select id from public.loto_sessions where status='finished' order by finished_at nulls first,id loop
    perform private.archive_loto_round(v_id);
  end loop;
end;
$$;

-- Copy only seat and mode from the previous round. Scores, ticks, calls and
-- reaction use start from defaults. The bounded history is derived separately.
alter function private.admin_create_loto_session(text,integer,boolean,text) rename to loto_create_empty_round;
revoke execute on function private.loto_create_empty_round(text,integer,boolean,text) from public, anon, authenticated;

create function private.admin_create_loto_session(p_title text default 'Ván Lô Tô Tết',
  p_draw_interval_ms integer default null,p_auto_stop_on_kinh boolean default null,p_note text default null)
returns public.loto_sessions language plpgsql security definer set search_path = ''
as $$
declare
  v_round public.loto_sessions;
  v_previous bigint;
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('tet-loto-create-round',0));
  if exists(select 1 from public.loto_sessions where status in ('waiting','playing','paused')) then
    raise exception 'round_already_open';
  end if;
  select s.id into v_previous from public.loto_sessions s
  where s.status in ('finished','cancelled') and exists(select 1 from public.loto_session_tickets st where st.session_id=s.id)
  order by s.id desc limit 1 for update;

  v_round := private.loto_create_empty_round(p_title,p_draw_interval_ms,p_auto_stop_on_kinh,p_note);
  if v_previous is not null then
    insert into public.loto_session_tickets (session_id,ticket_id,user_id,mark_mode)
    select v_round.id,st.ticket_id,st.user_id,st.mark_mode
    from public.loto_session_tickets st
    join public.profiles p on p.id=st.user_id and p.is_active
    join public.loto_tickets t on t.id=st.ticket_id and t.is_active
    where st.session_id=v_previous and (p.role='admin' or exists (
      select 1 from public.user_game_permissions permissions join public.games g on g.id=permissions.game_id
      where permissions.user_id=p.id and g.code='loto_60' and g.status='active'
        and permissions.can_access and permissions.can_pick_ticket
    )) order by st.selected_at,st.id;
  end if;
  return v_round;
end;
$$;
revoke execute on function private.admin_create_loto_session(text,integer,boolean,text) from public, anon;
grant execute on function private.admin_create_loto_session(text,integer,boolean,text) to authenticated;

create function private.loto_room_players(p_session_id bigint)
returns table(display_name text,ticket_number smallint,is_me boolean,games_played integer,wins integer)
language sql stable security definer set search_path = ''
as $$
  select p.display_name,t.ticket_number,p.id=(select auth.uid()),coalesce(stats.games_played,0),coalesce(stats.wins,0)
  from public.profiles p
  left join private.loto_player_stats stats on stats.user_id=p.id
  left join public.loto_session_tickets st on st.session_id=p_session_id and st.user_id=p.id
  left join public.loto_tickets t on t.id=st.ticket_id
  where private.can_access_loto() and (
    st.id is not null or (p.is_active and p.role='player' and exists (
      select 1 from public.user_game_permissions permission join public.games g on g.id=permission.game_id
      where permission.user_id=p.id and permission.can_access and g.code='loto_60'
    ))
  ) order by (st.id is not null) desc,p.display_name,p.id;
$$;

create function private.loto_recent_history()
returns table(round_id bigint,session_code text,title text,started_at timestamptz,finished_at timestamptz,
  draw_count smallint,player_count integer,winners jsonb)
language sql stable security definer set search_path = ''
as $$
  select h.round_id,h.session_code,h.title,h.started_at,h.finished_at,h.draw_count,h.player_count,h.winners
  from private.loto_round_history h where private.can_access_loto()
  order by h.finished_at desc,h.round_id desc limit 20;
$$;

create function public.loto_room_players(p_session_id bigint)
returns table(display_name text,ticket_number smallint,is_me boolean,games_played integer,wins integer)
language sql stable set search_path = '' as $$ select * from private.loto_room_players(p_session_id); $$;
create function public.loto_recent_history()
returns table(round_id bigint,session_code text,title text,started_at timestamptz,finished_at timestamptz,
  draw_count smallint,player_count integer,winners jsonb)
language sql stable set search_path = '' as $$ select * from private.loto_recent_history(); $$;
revoke execute on function private.loto_room_players(bigint), public.loto_room_players(bigint),
  private.loto_recent_history(), public.loto_recent_history() from public, anon;
grant execute on function private.loto_room_players(bigint), public.loto_room_players(bigint),
  private.loto_recent_history(), public.loto_recent_history() to authenticated;


create or replace function public.loto_consume_reaction(p_session_id bigint, p_user_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_count integer;
begin
  select status into v_status from public.loto_sessions where id = p_session_id for share;
  if v_status is distinct from 'playing' then raise exception 'round_not_playing'; end if;

  if not exists (
    select 1 from public.profiles p
    join public.user_game_permissions ugp on ugp.user_id = p.id
    join public.games g on g.id = ugp.game_id
    where p.id = p_user_id and p.is_active and ugp.can_access
      and g.code = 'loto_60' and g.status = 'active'
  ) or not exists (
    select 1 from public.loto_session_tickets st where st.session_id = p_session_id and st.user_id = p_user_id
  ) then raise exception 'reaction_not_allowed'; end if;

  update public.loto_session_tickets st set reactions_used = st.reactions_used + 1
  where st.session_id = p_session_id and st.user_id = p_user_id and st.reactions_used < 60
  returning st.reactions_used into v_count;
  if not found then raise exception 'reaction_limit'; end if;
  return 60 - v_count;
end;
$$;

create or replace function private.loto_select_ticket(p_session_id bigint, p_ticket_id bigint, p_mark_mode text default 'auto')
returns public.loto_session_tickets language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_cap integer;
  v_ticket public.loto_tickets;
  v_selection public.loto_session_tickets;
begin
  if not private.can_pick_loto_ticket() then raise exception 'Ticket selection is locked' using errcode = '42501'; end if;
  if p_mark_mode is null or p_mark_mode not in ('auto','manual','blind') then raise exception 'Invalid mark mode'; end if;

  select status into v_status from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  select * into v_selection from public.loto_session_tickets
  where session_id = p_session_id and ticket_id = p_ticket_id;
  if found and v_selection.user_id = v_uid then return v_selection; end if;
  if found then raise exception 'Ticket already selected'; end if;
  if v_status <> 'waiting' then raise exception 'Ticket selection closes when play starts'; end if;

  select * into v_ticket from public.loto_tickets where id = p_ticket_id and is_active;
  if not found then raise exception 'Ticket is unavailable'; end if;
  if private.is_admin() then
    v_cap := 10;
  else
    select ugp.max_tickets into v_cap from public.user_game_permissions ugp
    join public.games g on g.id = ugp.game_id
    where ugp.user_id = v_uid and g.code = 'loto_60';
  end if;
  if (select count(*) from public.loto_session_tickets where session_id = p_session_id and user_id = v_uid)
     >= coalesce(v_cap,1) then
    raise exception 'Ticket limit reached';
  end if;

  insert into public.loto_session_tickets (session_id,ticket_id,user_id,mark_mode)
  values (p_session_id,p_ticket_id,v_uid,p_mark_mode) returning * into v_selection;
  insert into public.loto_events (session_id,event_type,user_id,ticket_id,message,payload)
  select p_session_id,'ticket_selected',v_uid,p_ticket_id,
    p.display_name || ' đã chọn ' || v_ticket.name,
    jsonb_build_object('display_name',p.display_name,'ticket_number',v_ticket.ticket_number)
  from public.profiles p where p.id = v_uid;
  return v_selection;
end;
$$;

create or replace function private.loto_set_mark_mode(p_session_ticket_id bigint, p_mark_mode text)
returns public.loto_session_tickets language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.loto_sessions;
  v_selection public.loto_session_tickets;
begin
  if not private.can_access_loto() then raise exception 'Loto access required' using errcode = '42501'; end if;
  if p_mark_mode is null or p_mark_mode not in ('auto','manual','blind') then raise exception 'Invalid mark mode'; end if;
  select s.* into v_session from public.loto_sessions s join public.loto_session_tickets st on st.session_id = s.id
  where st.id = p_session_ticket_id for share of s;
  select * into v_selection from public.loto_session_tickets where id = p_session_ticket_id for update;
  if not found or (v_selection.user_id <> auth.uid() and not private.is_admin()) then
    raise exception 'Ticket unavailable' using errcode = '42501';
  end if;
  if v_session.status = 'cancelled' then raise exception 'This session was cancelled'; end if;
  if p_mark_mode = 'auto' then
    select coalesce(array_agg(d.number order by d.number), '{}'::smallint[]) into v_selection.marked_numbers
    from public.loto_drawn_numbers d join public.loto_tickets t on t.id = v_selection.ticket_id
    where d.session_id = v_session.id and d.number = any(t.all_numbers);
  end if;
  update public.loto_session_tickets set mark_mode = p_mark_mode, marked_numbers = v_selection.marked_numbers
  where id = p_session_ticket_id returning * into v_selection;
  return v_selection;
end;
$$;

create or replace function private.loto_update_mark(p_session_ticket_id bigint,p_number smallint,p_marked boolean)
returns public.loto_session_tickets language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.loto_sessions;
  v_selection public.loto_session_tickets;
  v_marked boolean;
begin
  if not private.can_access_loto() then raise exception 'Loto access required' using errcode = '42501'; end if;
  if p_number is null or p_number not between 1 and 60 then raise exception 'Invalid number'; end if;
  select s.* into v_session from public.loto_sessions s join public.loto_session_tickets st on st.session_id = s.id
  where st.id = p_session_ticket_id for share of s;
  select * into v_selection from public.loto_session_tickets where id = p_session_ticket_id for update;
  if not found or (v_selection.user_id <> auth.uid() and not private.is_admin()) then
    raise exception 'Ticket unavailable' using errcode = '42501';
  end if;
  if v_session.status not in ('playing','paused','finished') or v_selection.mark_mode not in ('manual','blind') then
    raise exception 'Manual marking is unavailable';
  end if;
  if not exists (select 1 from public.loto_tickets t where t.id = v_selection.ticket_id and p_number = any(t.all_numbers)) then
    raise exception 'Number is not on this ticket';
  end if;
  v_marked := coalesce(p_marked, not (p_number = any(v_selection.marked_numbers)));
  if v_marked and not exists (select 1 from public.loto_drawn_numbers d
    where d.session_id = v_session.id and d.number = p_number) then
    raise exception 'Number has not been drawn';
  end if;
  if v_marked = (p_number = any(v_selection.marked_numbers)) then return v_selection; end if;

  update public.loto_session_tickets
  set marked_numbers = case when v_marked then array_append(marked_numbers,p_number)
    else array_remove(marked_numbers,p_number) end
  where id = p_session_ticket_id returning * into v_selection;
  return v_selection;
end;
$$;
