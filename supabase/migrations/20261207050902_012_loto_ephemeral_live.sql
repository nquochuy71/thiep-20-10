alter table public.loto_session_tickets
  add column reactions_used smallint not null default 0 check (reactions_used between 0 and 5);

-- Reactions carry no database payload. Only the counter lives on the existing ticket.
create function public.loto_consume_reaction(p_session_id bigint, p_user_id uuid)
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
  where st.session_id = p_session_id and st.user_id = p_user_id and st.reactions_used < 5
  returning st.reactions_used into v_count;
  if not found then raise exception 'reaction_limit'; end if;
  return 5 - v_count;
end;
$$;
revoke all on function public.loto_consume_reaction(bigint,uuid) from public, anon, authenticated;
grant execute on function public.loto_consume_reaction(bigint,uuid) to service_role;

create function private.loto_can_receive_broadcast(p_topic text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.can_access_loto() and exists (
    select 1 from public.loto_sessions s
    where s.id = case when p_topic ~ '^tet-loto:[1-9][0-9]{0,17}$'
      then substring(p_topic from 10)::bigint end
  );
$$;
revoke all on function private.loto_can_receive_broadcast(text) from public, anon;
grant execute on function private.loto_can_receive_broadcast(text) to authenticated;

create policy loto_broadcast_receive on realtime.messages for select to authenticated
  using (extension = 'broadcast' and (select private.loto_can_receive_broadcast((select realtime.topic()))));

-- A snapshot builds the public hints from the current game state.
-- The original numbers remain in each player's own ticket data.
create function private.loto_live_status(p_session_id bigint)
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
  where s.id = p_session_id and private.can_access_loto();
$$;
create function public.loto_live_status(p_session_id bigint)
returns jsonb language sql stable set search_path = ''
as $$ select private.loto_live_status(p_session_id); $$;
revoke all on function private.loto_live_status(bigint), public.loto_live_status(bigint) from public, anon;
grant execute on function private.loto_live_status(bigint), public.loto_live_status(bigint) to authenticated;

-- Keep the game audit (including drawn numbers and round transitions) while
-- retiring persisted UI notifications for both current and older writers.
create function private.skip_loto_ui_notifications()
returns trigger language plpgsql set search_path = ''
as $$
begin
  return null;
end;
$$;
create trigger skip_loto_ui_notifications before insert on public.loto_events
for each row when (new.event_type in ('player_waiting', 'player_kinh', 'admin_announcement'))
execute function private.skip_loto_ui_notifications();

revoke execute on function public.admin_post_loto_announcement(bigint,text),
  private.admin_post_loto_announcement(bigint,text) from public, anon, authenticated;
