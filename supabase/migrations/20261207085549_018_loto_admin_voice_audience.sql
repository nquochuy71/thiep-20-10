alter table public.loto_sessions
  add column voice_admin_only boolean not null default false;

create function private.admin_set_loto_voice_audience(p_session_id bigint, p_voice_admin_only boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_voice_admin_only is null then raise exception 'Audience required' using errcode = '22023'; end if;

  update public.loto_sessions
  set voice_admin_only = p_voice_admin_only
  where id = p_session_id and status in ('waiting','playing','paused');
  if not found then raise exception 'Loto session is closed'; end if;
end;
$$;

create function public.admin_set_loto_voice_audience(p_session_id bigint, p_voice_admin_only boolean)
returns void language sql security invoker set search_path = ''
as $$
  select private.admin_set_loto_voice_audience(p_session_id,p_voice_admin_only);
$$;

create function public.admin_create_loto_voice_round(p_title text, p_draw_interval_ms integer,
  p_auto_stop_on_kinh boolean, p_voice_enabled boolean, p_voice_repeats integer,
  p_voice_gap_ms integer, p_voice_admin_only boolean)
returns public.loto_sessions language plpgsql security invoker set search_path = ''
as $$
declare
  v_round public.loto_sessions;
begin
  v_round := public.admin_create_loto_voice_round(p_title,p_draw_interval_ms,p_auto_stop_on_kinh,
    p_voice_enabled,p_voice_repeats,p_voice_gap_ms);
  perform private.admin_set_loto_voice_audience(v_round.id,p_voice_admin_only);
  v_round.voice_admin_only := p_voice_admin_only;
  return v_round;
end;
$$;

revoke execute on function private.admin_set_loto_voice_audience(bigint,boolean) from public, anon;
revoke execute on function public.admin_set_loto_voice_audience(bigint,boolean) from public, anon;
revoke execute on function public.admin_create_loto_voice_round(text,integer,boolean,boolean,integer,integer,boolean) from public, anon;
grant execute on function private.admin_set_loto_voice_audience(bigint,boolean) to authenticated;
grant execute on function public.admin_set_loto_voice_audience(bigint,boolean) to authenticated;
grant execute on function public.admin_create_loto_voice_round(text,integer,boolean,boolean,integer,integer,boolean) to authenticated;

create or replace function private.loto_live_status(p_session_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('status', s.status, 'number_limit', s.number_limit, 'total_drawn', s.total_drawn,
    'last_drawn_number', s.last_drawn_number, 'drawn_numbers', s.drawn_numbers,
    'voice_enabled', s.voice_enabled, 'voice_repeats', s.voice_repeats, 'voice_gap_ms', s.voice_gap_ms,
    'voice_admin_only', s.voice_admin_only, 'voice_can_play', audio.allowed,
    'voice_call', case when audio.allowed then s.voice_call end, 'server_now', statement_timestamp(),
    'winner_summary', s.winner_summary, 'waiting_hints', coalesce(hints.items, '[]'::jsonb))
  from public.loto_sessions s
  cross join lateral (
    select s.voice_enabled and (not s.voice_admin_only or (select private.is_admin())) as allowed
  ) audio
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
