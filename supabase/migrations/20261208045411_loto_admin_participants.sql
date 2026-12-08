create function private.admin_loto_participants(p_session_id bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'holders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'selection_id', st.id,
        'ticket_number', t.ticket_number,
        'display_name', p.display_name,
        'is_online', p.is_active and coalesce(p.last_seen_at >= statement_timestamp() - interval '130 seconds', false),
        'can_revoke', p.role = 'player',
        'is_waiting', st.is_waiting,
        'is_kinh', st.is_kinh
      ) order by t.ticket_number)
      from public.loto_session_tickets st
      join public.profiles p on p.id = st.user_id
      join public.loto_tickets t on t.id = st.ticket_id
      where st.session_id = p_session_id
    ), '[]'::jsonb),
    'unselected_count', (
      select count(*) from private.loto_room_players(p_session_id)
      where ticket_number is null and not is_me
    )
  );
end;
$$;

create function public.admin_loto_participants(p_session_id bigint)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.admin_loto_participants(p_session_id); $$;

create function private.admin_revoke_loto_ticket(p_session_id bigint, p_selection_id bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_selection public.loto_session_tickets;
begin
  if not private.is_admin() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;

  -- Use the same lock as start, selection and swaps.
  select status into v_status from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  if v_status <> 'waiting' then raise exception 'Ticket changes close when play starts'; end if;

  select st.* into v_selection
  from public.loto_session_tickets st
  join public.profiles p on p.id = st.user_id and p.role = 'player'
  where st.session_id = p_session_id and st.id = p_selection_id;
  if not found then raise exception 'loto_selection_changed'; end if;

  update public.user_game_permissions permission
  set can_pick_ticket = false
  from public.games g
  where g.id = permission.game_id and g.code = 'loto_60'
    and permission.user_id = v_selection.user_id and permission.can_pick_ticket;

  -- Reuse ticket release so the catalog and player view refresh via the existing event.
  if not private.loto_release_ticket(p_session_id, v_selection.ticket_id) then
    raise exception 'loto_selection_changed';
  end if;
end;
$$;

create function public.admin_revoke_loto_ticket(p_session_id bigint, p_selection_id bigint)
returns void language sql security invoker set search_path = ''
as $$ select private.admin_revoke_loto_ticket(p_session_id, p_selection_id); $$;

revoke execute on function
  private.admin_loto_participants(bigint), public.admin_loto_participants(bigint),
  private.admin_revoke_loto_ticket(bigint,bigint), public.admin_revoke_loto_ticket(bigint,bigint)
  from public, anon;
grant execute on function
  private.admin_loto_participants(bigint), public.admin_loto_participants(bigint),
  private.admin_revoke_loto_ticket(bigint,bigint), public.admin_revoke_loto_ticket(bigint,bigint)
  to authenticated;

create or replace function private.loto_select_ticket(p_session_id bigint, p_ticket_id bigint, p_mark_mode text default 'blind')
returns public.loto_session_tickets language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_number_limit smallint;
  v_ticket public.loto_tickets;
  v_selection public.loto_session_tickets;
begin
  if not private.can_pick_loto_ticket() then raise exception 'Ticket selection is locked' using errcode = '42501'; end if;
  if p_mark_mode is null or p_mark_mode not in ('auto','manual','blind') then raise exception 'Invalid mark mode'; end if;

  if not private.loto_can_change_mark_mode() then p_mark_mode := 'blind'; end if;

  select status,number_limit into v_status,v_number_limit from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  -- A concurrent admin action may have revoked permission while we waited.
  if not private.can_pick_loto_ticket() then raise exception 'Ticket selection is locked' using errcode = '42501'; end if;
  select * into v_selection from public.loto_session_tickets
  where session_id = p_session_id and ticket_id = p_ticket_id;
  if found and v_selection.user_id = v_uid then return v_selection; end if;
  if found then raise exception 'Ticket already selected' using errcode = '23505'; end if;
  if v_status <> 'waiting' then raise exception 'Ticket selection closes when play starts'; end if;

  select * into v_ticket from public.loto_tickets where id = p_ticket_id and number_limit = v_number_limit and is_active;
  if not found then raise exception 'Ticket is unavailable'; end if;
  -- The round row lock serializes selections and swaps, with unique constraints as a backstop.
  if exists (select 1 from public.loto_session_tickets where session_id = p_session_id and user_id = v_uid) then
    raise exception 'Ticket limit reached' using errcode = '23505';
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
