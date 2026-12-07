alter table public.loto_sessions
  add column voice_enabled boolean not null default false,
  add column voice_repeats smallint not null default 2 check (voice_repeats between 1 and 5),
  add column voice_gap_ms integer not null default 3000 check (voice_gap_ms between 0 and 15000),
  add column voice_last_index smallint check (voice_last_index between 0 and 4),
  add column voice_call jsonb,
  add constraint loto_voice_50_only check (not voice_enabled or number_limit = 50);

-- Milliseconds from voice-clips.json, indexed by voice (0–4) and number (1–50).
-- These timings correspond to the published /loto-voice/v1 asset bank.
create function private.loto_voice_duration(p_voice int, p_number int)
returns integer language sql immutable strict set search_path = ''
as $$
  select (array[
    array[718,718,768,778,808,948,798,818,848,778,708,728,748,718,748,828,748,758,848,808,938,868,828,948,798,878,808,828,988,748,808,848,868,828,788,948,908,858,948,818,1018,838,798,1028,838,958,898,858,928,778],
    array[589,748,688,718,788,718,629,838,818,743,521,619,619,629,599,842,649,728,788,698,688,668,688,798,728,766,668,768,828,678,738,838,748,798,662,848,688,753,818,758,791,778,728,908,798,868,688,918,858,708],
    array[718,748,1078,1098,1068,1088,688,928,1107,1068,968,1078,1018,1068,1048,1247,1048,758,1018,1227,1068,838,788,1088,1078,1167,818,1088,1028,998,838,1167,1088,1167,1177,868,1127,1137,858,1197,808,918,978,1098,1127,968,778,1068,868,1008],
    array[640,818,848,522,639,829,685,858,673,690,547,818,659,698,639,713,678,685,766,725,738,745,808,743,788,859,728,839,828,778,698,928,755,808,708,908,868,697,788,718,708,838,907,836,731,796,758,838,948,668],
    array[1149,1219,1078,1517,1107,1596,1033,1546,1088,1567,917,1078,1028,908,1010,998,952,987,998,1427,1428,1254,1509,1157,1098,1696,1265,1440,1766,1486,1625,1147,1196,1117,1207,1277,1544,1796,1080,1287,1497,1730,1127,1196,1197,1706,1227,1117,1161,1048]
  ])[p_voice+1][p_number];
$$;
revoke execute on function private.loto_voice_duration(int,int) from public, anon, authenticated;

create function private.admin_configure_loto_voice(p_session_id bigint, p_voice_enabled boolean,
  p_voice_repeats integer, p_voice_gap_ms integer, p_draw_interval_ms integer)
returns public.loto_sessions language plpgsql security definer set search_path = ''
as $$
declare
  v_round public.loto_sessions;
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_voice_enabled is null or p_voice_repeats is null or p_voice_repeats not between 1 and 5
    or p_voice_gap_ms is null or p_voice_gap_ms not between 0 and 15000 then
    raise exception 'invalid_voice_settings' using errcode = '22023';
  end if;
  select * into v_round from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  if v_round.status in ('finished','cancelled') then raise exception 'Loto session is closed'; end if;
  if v_round.status = 'playing' then
    if v_round.voice_enabled or p_voice_enabled or p_voice_repeats <> v_round.voice_repeats
      or p_voice_gap_ms <> v_round.voice_gap_ms then raise exception 'voice_settings_locked'; end if;
    return private.admin_control_loto_session(p_session_id,'set_speed',p_draw_interval_ms);
  end if;
  if p_voice_enabled and v_round.number_limit <> 50 then raise exception 'invalid_voice_settings'; end if;
  if not p_voice_enabled and p_draw_interval_ms is not null and p_draw_interval_ms not between 1000 and 60000 then
    raise exception 'Draw interval must be 1000 to 60000 milliseconds';
  end if;

  update public.loto_sessions
  set voice_enabled = p_voice_enabled, voice_repeats = p_voice_repeats, voice_gap_ms = p_voice_gap_ms,
    draw_interval_ms = case when p_voice_enabled then draw_interval_ms else coalesce(p_draw_interval_ms,draw_interval_ms) end,
    voice_call = null
  where id = p_session_id returning * into v_round;
  return v_round;
end;
$$;

create function public.admin_configure_loto_voice(p_session_id bigint, p_voice_enabled boolean,
  p_voice_repeats integer, p_voice_gap_ms integer, p_draw_interval_ms integer)
returns public.loto_sessions language sql security invoker set search_path = ''
as $$
  select private.admin_configure_loto_voice(p_session_id,p_voice_enabled,p_voice_repeats,p_voice_gap_ms,p_draw_interval_ms);
$$;

create function public.admin_create_loto_voice_round(p_title text, p_draw_interval_ms integer, p_auto_stop_on_kinh boolean,
  p_voice_enabled boolean, p_voice_repeats integer, p_voice_gap_ms integer)
returns public.loto_sessions language plpgsql security invoker set search_path = ''
as $$
declare
  v_round public.loto_sessions;
begin
  v_round := public.admin_create_loto_session(p_title,p_draw_interval_ms,p_auto_stop_on_kinh,null);
  return private.admin_configure_loto_voice(v_round.id,p_voice_enabled,p_voice_repeats,p_voice_gap_ms,p_draw_interval_ms);
end;
$$;
revoke execute on function private.admin_configure_loto_voice(bigint,boolean,integer,integer,integer) from public, anon;
revoke execute on function public.admin_configure_loto_voice(bigint,boolean,integer,integer,integer) from public, anon;
revoke execute on function public.admin_create_loto_voice_round(text,integer,boolean,boolean,integer,integer) from public, anon;
grant execute on function private.admin_configure_loto_voice(bigint,boolean,integer,integer,integer) to authenticated;
grant execute on function public.admin_configure_loto_voice(bigint,boolean,integer,integer,integer) to authenticated;
grant execute on function public.admin_create_loto_voice_round(text,integer,boolean,boolean,integer,integer) to authenticated;

create or replace function private.draw_loto_number(p_session_id bigint,p_actor uuid,p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.loto_sessions;
  v_now timestamptz;
  v_duration interval;
  v_numbers smallint[];
  v_next_number smallint;
  v_order smallint;
  v_ticket record;
  v_result record;
  v_new_winners jsonb := '[]'::jsonb;
  v_waiting jsonb := '[]'::jsonb;
  v_kinh jsonb := '[]'::jsonb;
  v_winner jsonb;
  v_award boolean;
  v_is_kinh boolean;
  v_is_waiting boolean;
  v_finished boolean;
  v_voice smallint;
  v_voice_duration integer;
  v_voice_start timestamptz;
  v_voice_end timestamptz;
  v_voice_call jsonb;
begin
  select * into v_session from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  if v_session.status <> 'playing' then
    return jsonb_build_object('ok',false,'skipped',true,'reason','not_playing','status',v_session.status);
  end if;
  v_now := clock_timestamp();
  v_duration := v_session.draw_interval_ms * interval '1 millisecond';
  if v_session.voice_enabled and v_session.voice_call is not null and v_session.next_draw_at > v_now then
    return jsonb_build_object('ok',true,'skipped',true,'reason','voice_cooldown','next_draw_at',v_session.next_draw_at);
  end if;
  if not coalesce(p_force,false) and v_session.next_draw_at > v_now then
    return jsonb_build_object('ok',true,'skipped',true,'reason','cooldown','next_draw_at',v_session.next_draw_at);
  end if;

  select coalesce(array_agg(number order by draw_order),'{}'::smallint[]) into v_numbers
  from public.loto_drawn_numbers where session_id = p_session_id;
  select n::smallint into v_next_number from generate_series(1,v_session.number_limit) n
  where not (n::smallint = any(v_numbers)) order by random() limit 1;

  if v_next_number is not null then
    v_numbers := array_append(v_numbers,v_next_number);
    v_order := cardinality(v_numbers);
    insert into public.loto_drawn_numbers (session_id,draw_order,number,drawn_by,drawn_at)
    values (p_session_id,v_order,v_next_number,p_actor,v_now);
    insert into public.loto_events (session_id,event_type,user_id,number,message,payload)
    values (p_session_id,'number_drawn',p_actor,v_next_number,'Số vừa quay: ' || v_next_number,
      jsonb_build_object('number',v_next_number,'draw_order',v_order));

    for v_ticket in
      select st.*,p.display_name,t.ticket_number,t.name,t.all_numbers
      from public.loto_session_tickets st
      join public.profiles p on p.id = st.user_id
      join public.loto_tickets t on t.id = st.ticket_id
      where st.session_id = p_session_id
      order by st.selected_at,st.id
    loop
      select * into v_result from private.evaluate_ticket_against_drawn(v_ticket.ticket_id,v_numbers);
      v_award := v_result.is_kinh and not v_ticket.is_kinh
        -- Every ticket that completes a row on this draw is awarded before auto-stop.
        and (v_session.number_limit = 50 or v_session.allow_multiple_winners
          or (v_session.winner_summary || v_new_winners) = '[]'::jsonb)
        and not exists (select 1 from jsonb_array_elements(v_session.winner_summary || v_new_winners) winner
          where winner ->> 'user_id' = v_ticket.user_id::text);
      v_is_kinh := v_ticket.is_kinh or v_award;
      v_is_waiting := v_result.is_waiting and not v_result.is_kinh;

      update public.loto_session_tickets
      set marked_numbers = case when v_ticket.mark_mode = 'auto' and v_next_number = any(v_ticket.all_numbers)
          and not (v_next_number = any(marked_numbers)) then array_append(marked_numbers,v_next_number)
          else marked_numbers end,
        is_waiting = v_is_waiting, waiting_rows = case when v_is_waiting then v_result.waiting_rows else '[]'::jsonb end,
        is_kinh = v_is_kinh, kinh_rows = case when v_is_kinh then v_result.kinh_rows else '[]'::jsonb end,
        kinh_at = case when v_award then v_now else kinh_at end
      where id = v_ticket.id;

      if v_is_kinh then
        v_kinh := v_kinh || jsonb_build_array(jsonb_build_object('display_name',v_ticket.display_name,
          'ticket_id',v_ticket.ticket_id,'ticket_number',v_ticket.ticket_number));
      elsif v_is_waiting then
        v_waiting := v_waiting || jsonb_build_array(jsonb_build_object('display_name',v_ticket.display_name,
          'ticket_id',v_ticket.ticket_id,'ticket_number',v_ticket.ticket_number));
      end if;
      if v_award then
        v_winner := jsonb_build_object('user_id',v_ticket.user_id,'display_name',v_ticket.display_name,
          'ticket_id',v_ticket.ticket_id,'ticket_number',v_ticket.ticket_number,'draw_order',v_order,
          'winning_number',v_next_number,'kinh_at',v_now);
        v_new_winners := v_new_winners || jsonb_build_array(v_winner);
        insert into public.loto_events (session_id,event_type,user_id,ticket_id,number,message,payload)
        values (p_session_id,'player_kinh',v_ticket.user_id,v_ticket.ticket_id,v_next_number,
          v_ticket.display_name || ' đã Kinh!',v_winner);
      elsif v_is_waiting and (not v_ticket.is_waiting or v_ticket.waiting_rows is distinct from v_result.waiting_rows) then
        insert into public.loto_events (session_id,event_type,user_id,ticket_id,number,message,payload)
        values (p_session_id,'player_waiting',v_ticket.user_id,v_ticket.ticket_id,v_next_number,
          v_ticket.display_name || ' đang Đợi!',jsonb_build_object('display_name',v_ticket.display_name,
          'ticket_number',v_ticket.ticket_number));
      end if;
    end loop;
  end if;

  if v_next_number is not null and v_session.voice_enabled then
    select i::smallint into v_voice from generate_series(0,4) i
    where i is distinct from v_session.voice_last_index
    order by random() * case when i = 4 then 1.35 else 1 end desc limit 1;
    v_voice_duration := private.loto_voice_duration(v_voice,v_next_number);
    v_voice_start := clock_timestamp() + interval '900 milliseconds';
    v_voice_end := v_voice_start + (v_session.voice_repeats * v_voice_duration
      + (v_session.voice_repeats-1) * v_session.voice_gap_ms) * interval '1 millisecond';
    v_voice_call := jsonb_build_object('order',v_order,'number',v_next_number,'voice',v_voice,
      'duration_ms',v_voice_duration,'repeats',v_session.voice_repeats,'gap_ms',v_session.voice_gap_ms,'starts_at',v_voice_start);
  end if;

  v_finished := cardinality(v_numbers) = v_session.number_limit or (v_session.auto_stop_on_kinh and v_new_winners <> '[]'::jsonb);
  update public.loto_sessions
  set drawn_numbers = v_numbers, total_drawn = cardinality(v_numbers),
    last_drawn_number = coalesce(v_next_number,last_drawn_number),
    last_drawn_at = case when v_next_number is not null then v_now else last_drawn_at end,
    winner_summary = winner_summary || v_new_winners,
    voice_call = v_voice_call, voice_last_index = coalesce(v_voice, voice_last_index),
    status = case when v_finished then 'finished' else status end,
    finished_at = case when v_finished then v_now else finished_at end,
    next_draw_at = case when v_finished then null
      when v_voice_end is not null then v_voice_end + interval '250 milliseconds'
      when coalesce(p_force,false) or next_draw_at is null
      or next_draw_at + v_duration <= v_now then v_now + v_duration else next_draw_at + v_duration end
  where id = p_session_id returning * into v_session;
  if v_finished then
    insert into public.loto_events (session_id,event_type,user_id,message,payload)
    values (p_session_id,'session_finished',p_actor,
      case when cardinality(v_numbers) = v_session.number_limit then format('Đã quay hết %s số!', v_session.number_limit) else 'Ván chơi kết thúc vì đã có người Kinh!' end,
      jsonb_build_object('winners',v_new_winners));
  end if;
  return jsonb_build_object('ok',true,'skipped',false,'finished',v_finished,'number',v_next_number,
    'draw_order',v_order,'drawn_numbers',to_jsonb(v_numbers),'status',v_session.status,
    'new_winners',v_new_winners,'kinh_players',v_kinh,'waiting_players',v_waiting);
end;
$$;

create or replace function private.admin_control_loto_session(p_session_id bigint,p_action text,
  p_draw_interval_ms integer default null)
returns public.loto_sessions language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.loto_sessions;
  v_now timestamptz := clock_timestamp();
  v_event text;
  v_message text;
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  select * into v_session from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  if v_session.status in ('finished','cancelled') then raise exception 'Loto session is closed'; end if;

  case p_action
    when 'start' then
      if v_session.status <> 'waiting' then raise exception 'Only a waiting session can start'; end if;
      v_session.status := 'playing';
      v_session.started_at := v_now;
      v_event := 'session_started'; v_message := 'Ván Lô tô đã bắt đầu.';
    when 'pause' then
      if v_session.status <> 'playing' then raise exception 'Only a playing session can pause'; end if;
      v_session.status := 'paused';
      v_event := 'session_paused'; v_message := 'Ván Lô tô đã tạm dừng.';
    when 'resume' then
      if v_session.status <> 'paused' then raise exception 'Only a paused session can resume'; end if;
      v_session.status := 'playing';
      v_event := 'session_resumed'; v_message := 'Ván Lô tô đã tiếp tục.';
    when 'finish' then
      v_session.status := 'finished'; v_session.finished_at := v_now;
      v_event := 'session_finished'; v_message := 'Ván Lô tô đã kết thúc.';
    when 'cancel' then
      v_session.status := 'cancelled'; v_session.finished_at := v_now;
      v_event := 'session_cancelled'; v_message := 'Ván Lô tô đã bị hủy.';
    when 'set_speed' then
      if v_session.voice_enabled then raise exception 'voice_settings_locked'; end if;
      if p_draw_interval_ms is null or p_draw_interval_ms not between 1000 and 60000 then
        raise exception 'Draw interval must be 1000 to 60000 milliseconds';
      end if;
      v_session.draw_interval_ms := p_draw_interval_ms;
      v_event := 'admin_announcement'; v_message := 'Tốc độ quay số đã được cập nhật.';
    when 'auto_on','auto_off' then
      v_session.auto_draw_enabled := p_action = 'auto_on';
      v_event := 'admin_announcement';
      v_message := case when v_session.auto_draw_enabled then 'Đã bật quay tự động.' else 'Đã tắt quay tự động.' end;
    when 'allow_multiple_winners','disallow_multiple_winners' then
      if v_session.status <> 'waiting' then raise exception 'Winner rules are locked once play starts'; end if;
      if v_session.number_limit = 50 and p_action = 'disallow_multiple_winners' then
        raise exception 'All winners are counted in 50-number rounds';
      end if;
      v_session.allow_multiple_winners := p_action = 'allow_multiple_winners';
      v_event := 'admin_announcement'; v_message := 'Quy tắc số người Kinh đã được cập nhật.';
    else raise exception 'Invalid Loto action';
  end case;

  update public.loto_sessions
  set status = v_session.status, started_at = v_session.started_at, finished_at = v_session.finished_at,
    draw_interval_ms = v_session.draw_interval_ms, auto_draw_enabled = v_session.auto_draw_enabled,
    allow_multiple_winners = v_session.allow_multiple_winners,
    voice_call = case when v_session.status = 'playing' and p_action not in ('start','resume')
      then voice_call end,
    next_draw_at = case
      when v_session.status <> 'playing' then null
      when v_session.voice_enabled and p_action in ('start','resume') then v_now + interval '1 second'
      when v_session.voice_enabled then greatest(v_now,next_draw_at)
      else v_now + v_session.draw_interval_ms * interval '1 millisecond' end
  where id = p_session_id returning * into v_session;
  insert into public.loto_events (session_id,event_type,user_id,message,payload)
  values (p_session_id,v_event,auth.uid(),v_message,jsonb_build_object('action',p_action,
    'draw_interval_ms',v_session.draw_interval_ms,'auto_draw_enabled',v_session.auto_draw_enabled,
    'allow_multiple_winners',v_session.allow_multiple_winners));
  return v_session;
end;
$$;

create or replace function private.loto_live_status(p_session_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('status', s.status, 'number_limit', s.number_limit, 'total_drawn', s.total_drawn,
    'last_drawn_number', s.last_drawn_number, 'drawn_numbers', s.drawn_numbers,
    'voice_enabled', s.voice_enabled, 'voice_repeats', s.voice_repeats, 'voice_gap_ms', s.voice_gap_ms,
    'voice_call', s.voice_call, 'server_now', statement_timestamp(),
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
