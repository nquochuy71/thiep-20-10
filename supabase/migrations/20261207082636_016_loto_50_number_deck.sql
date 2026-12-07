-- Preserve the original deck for completed rounds and switch new rounds to 01–50.
select pg_advisory_xact_lock(hashtextextended('tet-loto-create-round',0));
do $$
begin
  if exists (select 1 from public.loto_sessions where status in ('waiting','playing','paused')) then
    raise exception 'Finish or cancel the open Loto round before changing the deck';
  end if;
end;
$$;

alter table public.loto_sessions
  add column number_limit smallint not null default 60,
  add constraint loto_sessions_number_limit_check check (number_limit in (50,60)
    and total_drawn <= number_limit and last_drawn_number <= number_limit);
alter table public.loto_sessions alter column number_limit set default 50;

alter table public.loto_tickets
  add column number_limit smallint not null default 60,
  add constraint loto_tickets_deck_number_key unique (number_limit,ticket_number),
  add constraint loto_tickets_deck_check check (number_limit = 60 or
    (number_limit = 50 and grid_rows = 10 and grid_cols = 5 and numbers_per_row = 4
      and cardinality(all_numbers) = 40 and 1 <= all (all_numbers) and 50 >= all (all_numbers)));
alter table public.loto_tickets
  drop constraint loto_tickets_ticket_number_key,
  alter column number_limit set default 50,
  alter column grid_rows set default 10,
  alter column grid_cols set default 5;

do $$
declare
  source public.loto_tickets;
  ticket_id bigint;
  candidate_grid jsonb;
  candidate_numbers smallint[];
  candidate_rows jsonb;
begin
  for source in select * from public.loto_tickets where number_limit = 60 and is_active order by ticket_number loop
    for attempt in 1..10000 loop
      -- Each column covers one decade, with exactly two blanks per column and one per row.
      with blanks as materialized (
        select row_number() over (order by random()) as row_no, (slot+1)/2 as blank_column
        from generate_series(1,10) slot
      ), decades as (
        select c, array_agg(n order by random()) as numbers
        from generate_series(1,5) c cross join lateral generate_series(10*c-9,10*c) n
        group by c
      ), columns as (
        select c, row_no, case when c <> blank_column then numbers[(count(*) filter
          (where c <> blank_column) over (partition by c order by row_no))::int]::smallint end as value
        from decades cross join blanks
      ), rows as (
        select row_no, jsonb_agg(value order by c) as cells, array_agg(value order by c)
          filter (where value is not null) as numbers
        from columns group by row_no
        having count(value) = 4
      )
      select jsonb_agg(cells order by row_no), jsonb_agg(to_jsonb(numbers) order by row_no)
      into candidate_grid,candidate_rows from rows having count(*) = 10;

      if candidate_grid is null then continue; end if;
      select array_agg(n.number::smallint order by n.number::smallint) into candidate_numbers
      from jsonb_array_elements(candidate_rows) r(items)
      cross join lateral jsonb_array_elements_text(r.items) n(number);

      -- Forty of fifty numbers imply at least thirty shared values. Cap overlap at 34 and reject any repeated winning row.
      if exists (select 1 from public.loto_tickets t where t.number_limit = 50 and
        (select count(*) from unnest(candidate_numbers) n where n = any(t.all_numbers)) > 34)
        or exists (select 1 from public.loto_ticket_rows r
          join public.loto_tickets t on t.id = r.ticket_id and t.number_limit = 50
          where candidate_rows @> jsonb_build_array(to_jsonb(r.row_numbers))) then
        candidate_grid := null;
        continue;
      end if;
      exit;
    end loop;
    if candidate_grid is null then raise exception 'Unable to generate a distinct Loto ticket'; end if;

    insert into public.loto_tickets
      (ticket_number,code,name,color_name,color_hex,bg_hex,border_hex,text_hex,all_numbers,grid)
    values (source.ticket_number,source.code || '-50',source.name,source.color_name,source.color_hex,
      source.bg_hex,source.border_hex,source.text_hex,candidate_numbers,candidate_grid)
    returning id into ticket_id;

    insert into public.loto_ticket_rows (ticket_id,row_index,block_index,row_numbers,cells)
    select ticket_id, position-1, 0, array(select n.number::smallint from jsonb_array_elements_text(
      candidate_rows -> (position-1)::int) n(number)), cells
    from jsonb_array_elements(candidate_grid) with ordinality as g(cells,position);
  end loop;
  if (select count(*) from public.loto_tickets where number_limit = 50 and is_active) <> 20 then
    raise exception 'Expected 20 Loto tickets in the new deck';
  end if;
end;
$$;

update public.loto_tickets set is_active = false where number_limit = 60 and is_active;
update public.games set name = 'Lô Tô 50 Số', subtitle = '20 phiếu · 40 số mỗi phiếu',
  description = 'Quay số ngẫu nhiên từ 1 đến 50, báo Đợi và báo Kinh theo thời gian thực.',
  config = jsonb_set(coalesce(config,'{}'::jsonb),'{max_number}','50'::jsonb)
where code = 'loto_60';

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
  where s.id = p_session_id and t.number_limit = s.number_limit
    and (t.is_active or s.number_limit = 60) and caller.can_access
  order by t.ticket_number;
$$;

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
    select v_round.id,t.id,st.user_id
    from public.loto_session_tickets st
    join public.profiles p on p.id=st.user_id and p.is_active
    join public.loto_tickets previous_ticket on previous_ticket.id=st.ticket_id
    join public.loto_tickets t on t.ticket_number=previous_ticket.ticket_number
      and t.number_limit=v_round.number_limit and t.is_active
    where st.session_id=v_previous and (p.role='admin' or exists (
      select 1 from public.user_game_permissions permissions join public.games g on g.id=permissions.game_id
      where permissions.user_id=p.id and g.code='loto_60' and g.status='active'
        and permissions.can_access and permissions.can_pick_ticket
    )) order by st.selected_at,st.id;
  end if;
  return v_round;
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
  select s.* into v_session from public.loto_sessions s join public.loto_session_tickets st on st.session_id = s.id
  where st.id = p_session_ticket_id for share of s;
  select * into v_selection from public.loto_session_tickets where id = p_session_ticket_id for update;
  if not found or (v_selection.user_id <> auth.uid() and not private.is_admin()) then
    raise exception 'Ticket unavailable' using errcode = '42501';
  end if;
  if v_session.status not in ('playing','paused','finished') or v_selection.mark_mode not in ('manual','blind') then
    raise exception 'Manual marking is unavailable';
  end if;
  if p_number is null or p_number not between 1 and v_session.number_limit then
    raise exception 'Invalid number';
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
begin
  select * into v_session from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  if v_session.status <> 'playing' then
    return jsonb_build_object('ok',false,'skipped',true,'reason','not_playing','status',v_session.status);
  end if;
  v_now := clock_timestamp();
  v_duration := v_session.draw_interval_ms * interval '1 millisecond';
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

  v_finished := cardinality(v_numbers) = v_session.number_limit or (v_session.auto_stop_on_kinh and v_new_winners <> '[]'::jsonb);
  update public.loto_sessions
  set drawn_numbers = v_numbers, total_drawn = cardinality(v_numbers),
    last_drawn_number = coalesce(v_next_number,last_drawn_number),
    last_drawn_at = case when v_next_number is not null then v_now else last_drawn_at end,
    winner_summary = winner_summary || v_new_winners,
    status = case when v_finished then 'finished' else status end,
    finished_at = case when v_finished then v_now else finished_at end,
    next_draw_at = case when v_finished then null when coalesce(p_force,false) or next_draw_at is null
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
    next_draw_at = case when v_session.status = 'playing'
      then v_now + v_session.draw_interval_ms * interval '1 millisecond' end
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
