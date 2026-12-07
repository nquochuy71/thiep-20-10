alter table public.loto_sessions add column voice_script jsonb;

create function private.loto_validate_voice_script(p_script jsonb)
returns void language plpgsql immutable set search_path = ''
as $$
declare
  v_key text;
  v_line jsonb;
begin
  if jsonb_typeof(p_script) is distinct from 'object' or
    p_script - array['intro','decade','rhyme','number'] <> '{}'::jsonb then
    raise exception 'invalid_voice_script' using errcode = '22023';
  end if;
  foreach v_key in array array['intro','decade','rhyme','number'] loop
    v_line := p_script -> v_key;
    if jsonb_typeof(v_line) is distinct from 'object' or
      jsonb_typeof(v_line->'enabled') is distinct from 'boolean' or
      jsonb_typeof(v_line->'repeats') is distinct from 'number' or
      jsonb_typeof(v_line->'gap_ms') is distinct from 'number' or
      (v_line->>'repeats') !~ '^[1-5]$' or (v_line->>'gap_ms') !~ '^[0-9]{1,5}$' or
      (v_line->>'gap_ms')::numeric > 15000 then
      raise exception 'invalid_voice_script' using errcode = '22023';
    end if;
  end loop;
end;
$$;

-- Exact milliseconds from voice-clips-v2.json. The first 50 indices are numbers,
-- then the intro, five decade prompts, and the rhyme.
create function private.loto_chant_duration(p_voice integer, p_clip integer)
returns integer language sql immutable strict set search_path = ''
as $$
  select (array[
    array[740,730,710,740,840,770,740,720,870,770,670,660,590,640,730,700,740,690,740,850,890,950,920,880,840,920,860,900,940,670,880,840,940,870,820,840,870,860,920,770,770,890,910,900,820,1020,940,800,850,710,980,980,850,810,830,900,1860],
    array[770,670,710,740,740,800,740,730,820,700,630,700,650,720,690,810,640,750,760,690,880,940,750,870,980,940,820,870,820,680,720,760,830,750,810,880,880,860,830,740,880,770,830,850,790,840,940,920,750,680,950,980,920,850,940,930,2320],
    array[940,830,850,870,990,1090,850,960,1070,930,770,870,920,850,1000,970,950,1010,890,890,1130,1010,1150,1120,1060,1150,1010,1180,1260,920,1060,1050,1030,1080,1090,1170,1090,1260,1210,850,1110,1120,1080,1130,1030,1250,1030,1110,1120,970,1170,1210,1120,1160,1180,1150,3110],
    array[630,720,670,790,620,730,840,820,800,690,620,750,670,750,610,700,700,740,660,820,830,930,800,980,1030,980,860,900,840,830,810,840,1060,900,790,860,950,780,750,890,840,830,990,940,890,880,910,980,1020,670,840,890,860,900,810,850,2060],
    array[870,930,1870,960,960,1110,1010,970,1030,920,940,900,2550,870,910,1010,980,950,940,2130,1070,1180,1070,1090,2390,1160,1070,1120,1300,910,1210,1180,1030,1040,2630,1100,1170,1170,1070,900,1070,1170,1750,1070,1360,1170,1060,1170,1100,950,1150,1150,1200,1360,1070,1570,2550],
    array[700,690,1280,760,840,830,820,770,740,860,690,710,720,700,740,810,730,760,720,750,870,890,950,960,830,920,890,920,930,850,810,880,830,880,1790,940,2620,930,1680,730,940,910,980,920,920,920,1060,950,930,740,1020,960,960,940,940,890,2100],
    array[930,1130,1010,980,990,1120,1080,960,1050,990,890,1000,860,970,860,1000,930,890,960,1040,1190,1190,1180,1230,1110,1200,1180,1140,1140,950,1000,1240,1140,1210,1150,1170,1180,1140,1240,1040,1120,1180,1560,1170,1170,1170,1230,1200,1350,1000,1130,1190,1180,1240,1200,1230,2730],
    array[590,650,650,720,730,710,660,680,670,700,610,630,590,660,600,590,690,630,660,680,740,910,770,710,770,860,800,930,770,630,820,760,780,750,760,820,710,820,760,700,750,840,690,880,750,790,840,780,890,700,870,860,850,720,740,760,1670]
  ])[p_voice+1][p_clip+1];
$$;

create function private.loto_chant_plan(p_voice integer, p_number integer, p_script jsonb)
returns jsonb language plpgsql immutable strict set search_path = ''
as $$
declare
  v_item record;
  v_line jsonb;
  v_schedule jsonb := '[]'::jsonb;
  v_duration integer;
  v_elapsed integer := 0;
begin
  for v_item in
    select * from (values (1,'intro',50), (2,'decade',case when p_number < 50 then 51 + p_number/10 end),
      (3,'rhyme',56), (4,'number',p_number-1)) as x(seq, key, clip) order by seq
  loop
    v_line := p_script -> v_item.key;
    if v_item.clip is null or not (v_line->>'enabled')::boolean then continue; end if;
    v_duration := private.loto_chant_duration(p_voice,v_item.clip);
    for i in 1..(v_line->>'repeats')::int loop
      v_schedule := v_schedule || jsonb_build_array(jsonb_build_array(v_item.clip,v_elapsed));
      v_elapsed := v_elapsed + v_duration + (v_line->>'gap_ms')::int;
    end loop;
  end loop;
  return jsonb_build_object('schedule',v_schedule,'elapsed_ms',v_elapsed);
end;
$$;

create function private.loto_write_voice_script(p_session_id bigint, p_voice_script jsonb)
returns public.loto_sessions language plpgsql security definer set search_path = ''
as $$
declare
  v_round public.loto_sessions;
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  perform private.loto_validate_voice_script(p_voice_script);
  update public.loto_sessions set voice_script = p_voice_script
  where id = p_session_id and status in ('waiting','paused') returning * into v_round;
  if not found then raise exception 'voice_settings_locked'; end if;
  return v_round;
end;
$$;

create function public.admin_create_loto_chant_round(p_title text, p_draw_interval_ms integer,
  p_auto_stop_on_kinh boolean, p_voice_enabled boolean, p_voice_admin_only boolean, p_voice_script jsonb)
returns public.loto_sessions language plpgsql security invoker set search_path = ''
as $$
declare
  v_round public.loto_sessions;
  v_final jsonb := p_voice_script -> 'number';
begin
  perform private.loto_validate_voice_script(p_voice_script);
  v_round := public.admin_create_loto_voice_round(p_title,p_draw_interval_ms,p_auto_stop_on_kinh,p_voice_enabled,
    (v_final->>'repeats')::int,(v_final->>'gap_ms')::int,p_voice_admin_only);
  return private.loto_write_voice_script(v_round.id,p_voice_script);
end;
$$;

create function public.admin_configure_loto_chant(p_session_id bigint,p_voice_enabled boolean,
  p_voice_script jsonb,p_draw_interval_ms integer)
returns public.loto_sessions language plpgsql security invoker set search_path = ''
as $$
declare
  v_round public.loto_sessions;
  v_final jsonb := p_voice_script -> 'number';
begin
  perform private.loto_validate_voice_script(p_voice_script);
  v_round := private.admin_configure_loto_voice(p_session_id,p_voice_enabled,
    (v_final->>'repeats')::int,(v_final->>'gap_ms')::int,p_draw_interval_ms);
  if v_round.status = 'playing' then return v_round; end if;
  return private.loto_write_voice_script(p_session_id,p_voice_script);
end;
$$;

revoke execute on function private.loto_chant_duration(integer,integer), private.loto_chant_plan(integer,integer,jsonb)
  from public, anon, authenticated;
revoke execute on function private.loto_validate_voice_script(jsonb), private.loto_write_voice_script(bigint,jsonb),
  public.admin_create_loto_chant_round(text,integer,boolean,boolean,boolean,jsonb),
  public.admin_configure_loto_chant(bigint,boolean,jsonb,integer) from public, anon;
grant execute on function private.loto_validate_voice_script(jsonb), private.loto_write_voice_script(bigint,jsonb),
  public.admin_create_loto_chant_round(text,integer,boolean,boolean,boolean,jsonb),
  public.admin_configure_loto_chant(bigint,boolean,jsonb,integer) to authenticated;

alter table public.loto_sessions drop constraint loto_sessions_voice_last_index_check;
alter table public.loto_sessions add constraint loto_sessions_voice_last_index_check check (voice_last_index between 0 and 7);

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
  v_chant_plan jsonb;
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

  if v_next_number is not null and v_session.voice_enabled and v_session.voice_script is not null then
    select i::smallint into v_voice from generate_series(0,7) i
    where i is distinct from v_session.voice_last_index order by random() limit 1;
    v_chant_plan := private.loto_chant_plan(v_voice,v_next_number,v_session.voice_script);
    if jsonb_array_length(v_chant_plan->'schedule') > 0 then
      v_voice_start := clock_timestamp() + interval '900 milliseconds';
      v_voice_end := v_voice_start + (v_chant_plan->>'elapsed_ms')::int * interval '1 millisecond';
      v_voice_call := jsonb_build_object('bank',2,'order',v_order,'number',v_next_number,'voice',v_voice,
        'starts_at',v_voice_start,'schedule',v_chant_plan->'schedule');
    else
      v_voice := null;
    end if;
  elsif v_next_number is not null and v_session.voice_enabled then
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

create or replace function private.loto_live_status(p_session_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('status', s.status, 'number_limit', s.number_limit, 'total_drawn', s.total_drawn,
    'last_drawn_number', s.last_drawn_number, 'drawn_numbers', s.drawn_numbers,
    'voice_enabled', s.voice_enabled, 'voice_repeats', s.voice_repeats, 'voice_gap_ms', s.voice_gap_ms,
    'voice_admin_only', s.voice_admin_only, 'voice_script', s.voice_script, 'voice_can_play', audio.allowed,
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
