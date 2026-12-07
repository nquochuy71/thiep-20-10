alter table public.loto_session_tickets alter column mark_mode set default 'blind';
alter table public.user_game_permissions
  add column can_send_reactions boolean not null default true,
  add column can_change_mark_mode boolean not null default true;

create function private.loto_can_change_mark_mode()
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1 from public.user_game_permissions ugp join public.games g on g.id=ugp.game_id
    where ugp.user_id=(select auth.uid()) and g.code='loto_60' and g.status='active'
      and ugp.can_access and ugp.can_change_mark_mode
  );
$$;
revoke execute on function private.loto_can_change_mark_mode() from public, anon, authenticated;

create function private.loto_set_player_option(p_user_id uuid,p_option text,p_enabled boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_enabled is null or p_option is null or p_option not in ('reactions','mode') then
    raise exception 'Invalid Loto option';
  end if;
  update public.user_game_permissions ugp
  set can_send_reactions=case when p_option='reactions' then p_enabled else ugp.can_send_reactions end,
      can_change_mark_mode=case when p_option='mode' then p_enabled else ugp.can_change_mark_mode end
  from public.games g, public.profiles p
  where ugp.user_id=p_user_id and p.id=ugp.user_id and p.role='player'
    and g.id=ugp.game_id and g.code='loto_60';
  if not found then raise exception 'Loto permissions not found'; end if;
  return true;
end;
$$;
create function public.loto_set_player_option(p_user_id uuid,p_option text,p_enabled boolean)
returns boolean language sql set search_path = ''
as $$ select private.loto_set_player_option(p_user_id,p_option,p_enabled); $$;
revoke execute on function public.loto_set_player_option(uuid,text,boolean),
  private.loto_set_player_option(uuid,text,boolean) from public, anon;
grant execute on function public.loto_set_player_option(uuid,text,boolean),
  private.loto_set_player_option(uuid,text,boolean) to authenticated;

-- A client's normal signed-in session check serves as its heartbeat. Reuse the
-- profile timestamp and prevent browsers from directly setting arbitrary times.
revoke update (last_seen_at) on public.profiles from public, anon, authenticated;
create function private.thiep_check_active_profile()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_profile jsonb;
begin
  select jsonb_build_object('id',id,'role',role,'is_active',true) into v_profile
  from public.profiles where id=v_user and is_active;
  if not found then return null; end if;
  update public.profiles set last_seen_at=clock_timestamp()
  where id=v_user and is_active and (last_seen_at is null or last_seen_at < clock_timestamp()-interval '30 seconds');
  return v_profile;
end;
$$;
create function public.thiep_check_active_profile()
returns jsonb language sql set search_path = '' as $$ select private.thiep_check_active_profile(); $$;
revoke execute on function public.thiep_check_active_profile(), private.thiep_check_active_profile() from public, anon;
grant execute on function public.thiep_check_active_profile(), private.thiep_check_active_profile() to authenticated;

-- Apply the account's time boundary both to history and to alternate API routes
-- that expose information about a round. Check finalized rounds at finish time.
create function private.loto_can_read_round(p_session_id bigint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.can_access_loto() and (p_session_id is null or exists (
    select 1 from public.loto_sessions s join public.profiles viewer on viewer.id=(select auth.uid())
    where s.id=p_session_id and (s.status not in ('finished','cancelled')
      or coalesce(s.finished_at,s.updated_at) between viewer.created_at and statement_timestamp())
  ));
$$;
revoke execute on function private.loto_can_read_round(bigint) from public, anon;
grant execute on function private.loto_can_read_round(bigint) to authenticated;

alter policy loto_sessions_select_permitted on public.loto_sessions using (private.loto_can_read_round(id));
alter policy loto_drawn_numbers_select_permitted on public.loto_drawn_numbers using (private.loto_can_read_round(session_id));
alter policy loto_events_select_permitted on public.loto_events using (private.loto_can_read_round(session_id));
alter policy lst_select_owner_or_admin on public.loto_session_tickets
  using (private.loto_can_read_round(session_id) and ((select private.is_admin()) or user_id=(select auth.uid())));

create or replace function private.loto_room_players(p_session_id bigint)
returns table(display_name text,ticket_number smallint,is_me boolean,games_played integer,wins integer)
language sql stable security definer set search_path = ''
as $$
  select p.display_name,t.ticket_number,p.id=(select auth.uid()),coalesce(stats.games_played,0),coalesce(stats.wins,0)
  from public.profiles p
  left join private.loto_player_stats stats on stats.user_id=p.id
  left join public.loto_session_tickets st on st.session_id=p_session_id and st.user_id=p.id
  left join public.loto_tickets t on t.id=st.ticket_id
  where private.loto_can_read_round(p_session_id) and p.is_active
    and p.last_seen_at >= statement_timestamp()-interval '130 seconds'
    and (st.id is not null or (p.role='player' and exists (
      select 1 from public.user_game_permissions permission join public.games g on g.id=permission.game_id
      where permission.user_id=p.id and permission.can_access and g.code='loto_60'
    ))) order by (st.id is not null) desc,p.display_name,p.id;
$$;

create function private.loto_room_presence(p_session_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('players', coalesce((select jsonb_agg(p) from private.loto_room_players(p_session_id) p),'[]'::jsonb),
    'selected_count', (select count(*) from public.loto_session_tickets where session_id=p_session_id))
  where private.loto_can_read_round(p_session_id);
$$;
create function public.loto_room_presence(p_session_id bigint)
returns jsonb language sql stable set search_path = '' as $$ select private.loto_room_presence(p_session_id); $$;
revoke execute on function public.loto_room_presence(bigint), private.loto_room_presence(bigint) from public, anon;
grant execute on function public.loto_room_presence(bigint), private.loto_room_presence(bigint) to authenticated;

create or replace function private.loto_recent_history()
returns table(round_id bigint,session_code text,title text,started_at timestamptz,finished_at timestamptz,
  draw_count smallint,player_count integer,winners jsonb)
language sql stable security definer set search_path = ''
as $$
  select h.round_id,h.session_code,h.title,h.started_at,h.finished_at,h.draw_count,h.player_count,h.winners
  from private.loto_round_history h join public.profiles viewer on viewer.id=(select auth.uid())
  where private.can_access_loto() and h.finished_at between viewer.created_at and statement_timestamp()
  order by h.finished_at desc,h.round_id desc limit 20;
$$;


create or replace function private.loto_ticket_catalog(p_session_id bigint)
returns table(ticket_id bigint, ticket_number smallint, code text, name text, color_name text,
  color_hex text, bg_hex text, border_hex text, text_hex text, is_taken boolean,
  is_mine boolean, can_select boolean)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.ticket_number, t.code, t.name, t.color_name, t.color_hex, t.bg_hex,
    t.border_hex, t.text_hex, st.id is not null, coalesce(st.user_id = caller.uid, false),
    s.status = 'waiting' and st.id is null and caller.can_pick and (
      owned.id is null or caller.is_admin or not exists (
        select 1 from public.app_settings a
        where a.key = 'loto_allow_ticket_switch_before_start' and a.value = 'false'::jsonb
      )
    )
  from public.loto_sessions s
  cross join (select auth.uid() uid, private.is_admin() is_admin,
    private.can_pick_loto_ticket() can_pick, private.loto_can_read_round(p_session_id) can_access) caller
  cross join public.loto_tickets t
  left join public.loto_session_tickets owned on owned.session_id = s.id and owned.user_id = caller.uid
  left join public.loto_session_tickets st on st.session_id = s.id and st.ticket_id = t.id
  where s.id = p_session_id and t.is_active and caller.can_access
  order by t.ticket_number;
$$;

create or replace function private.loto_ticket_detail(p_session_id bigint, p_ticket_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('ticket_id', t.id, 'ticket_number', t.ticket_number,
    'name', t.name, 'color_name', t.color_name, 'color_hex', t.color_hex,
    'bg_hex', t.bg_hex, 'border_hex', t.border_hex, 'text_hex', t.text_hex,
    'grid_rows', t.grid_rows, 'grid_cols', t.grid_cols, 'numbers_per_row', t.numbers_per_row,
    'grid', t.grid, 'selection', to_jsonb(st))
  from public.loto_sessions s cross join public.loto_tickets t
  left join public.loto_session_tickets st on st.session_id = p_session_id and st.ticket_id = t.id
  where s.id = p_session_id and t.id = p_ticket_id and private.loto_can_read_round(p_session_id)
    and (private.is_admin() or st.user_id = (select auth.uid()));
$$;

create or replace function private.loto_board(p_session_id bigint)
returns table(ticket_id bigint, ticket_number smallint, display_name text, color_hex text,
  is_waiting boolean, is_kinh boolean, kinh_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select st.ticket_id, t.ticket_number, p.display_name, t.color_hex,
    st.is_waiting, st.is_kinh, st.kinh_at
  from public.loto_session_tickets st
  join public.profiles p on p.id = st.user_id
  join public.loto_tickets t on t.id = st.ticket_id
  where st.session_id = p_session_id and private.loto_can_read_round(p_session_id)
  order by t.ticket_number;
$$;

create or replace function private.loto_live_status(p_session_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('status', s.status, 'total_drawn', s.total_drawn,
    'last_drawn_number', s.last_drawn_number, 'drawn_numbers', s.drawn_numbers,
    'winner_summary', s.winner_summary, 'waiting_hints', coalesce(hints.items, '[]'::jsonb))
  from public.loto_sessions s
  left join lateral (
    select jsonb_agg(jsonb_build_object('ticket_id', st.ticket_id, 'display_name', p.display_name,
      'groups', groups.items) order by st.ticket_id) items
    from public.loto_session_tickets st join public.profiles p on p.id = st.user_id
    cross join lateral (
      select jsonb_agg(distinct bands.label order by bands.label) items
      from (
        select left(lpad(w.row ->> 'waiting_number', 2, '0'), 1) || 'x' label
        from jsonb_array_elements(st.waiting_rows) w(row)
        where (w.row ->> 'waiting_number') ~ '^([1-9]|[1-5][0-9]|60)$'
      ) bands
    ) groups
    where st.session_id = s.id and st.is_waiting and not st.is_kinh and groups.items is not null
  ) hints on s.status in ('playing', 'paused')
  where s.id = p_session_id and private.loto_can_read_round(p_session_id);
$$;

create or replace function private.loto_can_receive_broadcast(p_topic text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.loto_can_read_round(case when p_topic ~ '^tet-loto:[1-9][0-9]{0,17}$'
    then substring(p_topic from 10)::bigint else -1 end);
$$;

create or replace function public.loto_select_ticket(p_session_id bigint,p_ticket_id bigint,p_mark_mode text default 'blind')
returns public.loto_session_tickets language sql set search_path = ''
as $$ select private.loto_select_ticket(p_session_id,p_ticket_id,p_mark_mode); $$;

create or replace function public.loto_change_ticket(p_session_id bigint,p_ticket_id bigint,p_mark_mode text default 'blind')
returns public.loto_session_tickets language sql set search_path = ''
as $$ select private.loto_change_ticket(p_session_id,p_ticket_id,p_mark_mode); $$;

create or replace function private.loto_change_ticket(p_session_id bigint,p_ticket_id bigint,p_mark_mode text default 'blind')
returns public.loto_session_tickets language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_owned public.loto_session_tickets;
begin
  if not private.can_pick_loto_ticket() then raise exception 'Ticket selection is locked' using errcode = '42501'; end if;
  select status into v_status from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;

  select * into v_owned from public.loto_session_tickets
  where session_id = p_session_id and user_id = auth.uid();
  if found and v_owned.ticket_id = p_ticket_id then return v_owned; end if;
  if v_status <> 'waiting' then raise exception 'Ticket selection closes when play starts'; end if;
  if v_owned.id is not null then
    if not private.loto_release_ticket(p_session_id,v_owned.ticket_id) then
      raise exception 'Could not release previous ticket';
    end if;
    p_mark_mode := v_owned.mark_mode;
  end if;
  -- Selecting an unavailable ticket raises an error and rolls back the release.
  return private.loto_select_ticket(p_session_id,p_ticket_id,p_mark_mode);
end;
$$;

create or replace function private.loto_select_ticket(p_session_id bigint, p_ticket_id bigint, p_mark_mode text default 'blind')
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

  if not private.loto_can_change_mark_mode() then p_mark_mode := 'blind'; end if;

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
  if not private.loto_can_change_mark_mode() then raise exception 'mark_mode_not_allowed' using errcode='42501'; end if;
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
    where p.id = p_user_id and p.is_active and ugp.can_access and ugp.can_send_reactions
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

create or replace function private.admin_create_loto_session(p_title text default 'Ván Lô Tô Tết',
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
    insert into public.loto_session_tickets (session_id,ticket_id,user_id)
    select v_round.id,st.ticket_id,st.user_id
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
