-- Use one lock order for any operation that changes a ván: session, then tickets.
alter table public.loto_sessions add column next_draw_at timestamptz;
alter table public.loto_sessions drop constraint loto_sessions_interval_check;
alter table public.loto_sessions add constraint loto_sessions_interval_check
  check (draw_interval_ms between 1000 and 60000);
create index loto_sessions_due_draw_idx on public.loto_sessions (next_draw_at, id)
  where status = 'playing' and auto_draw_enabled;

alter function public.loto_select_ticket(bigint,bigint,text) set schema private;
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
  if p_mark_mode is null or p_mark_mode not in ('auto','manual') then raise exception 'Invalid mark mode'; end if;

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

alter function public.loto_release_ticket(bigint,bigint) set schema private;
create or replace function private.loto_release_ticket(p_session_id bigint, p_ticket_id bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean := private.is_admin();
  v_status text;
  v_owner uuid;
begin
  if not private.can_access_loto() then raise exception 'Loto access required' using errcode = '42501'; end if;
  select status into v_status from public.loto_sessions where id = p_session_id for update;
  if not found then raise exception 'Loto session not found'; end if;
  if v_status <> 'waiting' then raise exception 'Ticket changes close when play starts'; end if;
  if not v_admin and exists (select 1 from public.app_settings
    where key = 'loto_allow_ticket_switch_before_start' and value = 'false'::jsonb) then
    raise exception 'Ticket switching is disabled';
  end if;
  delete from public.loto_session_tickets
  where session_id = p_session_id and ticket_id = p_ticket_id and (user_id = v_uid or v_admin)
  returning user_id into v_owner;
  if not found then return false; end if;

  insert into public.loto_events (session_id,event_type,user_id,ticket_id,message)
  values (p_session_id,'ticket_released',v_owner,p_ticket_id,'Một tờ Lô tô đã được trả lại.');
  return true;
end;
$$;

alter function public.loto_set_mark_mode(bigint,text) set schema private;
create or replace function private.loto_set_mark_mode(p_session_ticket_id bigint, p_mark_mode text)
returns public.loto_session_tickets language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.loto_sessions;
  v_selection public.loto_session_tickets;
begin
  if not private.can_access_loto() then raise exception 'Loto access required' using errcode = '42501'; end if;
  if p_mark_mode is null or p_mark_mode not in ('auto','manual') then raise exception 'Invalid mark mode'; end if;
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

create function private.loto_update_mark(p_session_ticket_id bigint,p_number smallint,p_marked boolean)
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
  if v_session.status not in ('playing','paused','finished') or v_selection.mark_mode <> 'manual' then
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

drop function public.loto_toggle_mark(bigint,smallint);

-- Keep the drawing worker private. The admin RPC and Cron use the same logic.
create function private.draw_loto_number(p_session_id bigint,p_actor uuid,p_force boolean default false)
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
  select n::smallint into v_next_number from generate_series(1,60) n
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
        and (v_session.allow_multiple_winners or (v_session.winner_summary || v_new_winners) = '[]'::jsonb)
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

  v_finished := cardinality(v_numbers) = 60 or (v_session.auto_stop_on_kinh and v_new_winners <> '[]'::jsonb);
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
      case when cardinality(v_numbers) = 60 then 'Đã quay hết 60 số!' else 'Ván chơi kết thúc vì đã có người Kinh!' end,
      jsonb_build_object('winners',v_new_winners));
  end if;
  return jsonb_build_object('ok',true,'skipped',false,'finished',v_finished,'number',v_next_number,
    'draw_order',v_order,'drawn_numbers',to_jsonb(v_numbers),'status',v_session.status,
    'new_winners',v_new_winners,'kinh_players',v_kinh,'waiting_players',v_waiting);
end;
$$;

revoke all on function private.draw_loto_number(bigint,uuid,boolean) from public, anon, authenticated;
alter function public.loto_draw_next_number(bigint,boolean) set schema private;
create or replace function private.loto_draw_next_number(p_session_id bigint, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  return private.draw_loto_number(p_session_id,auth.uid(),p_force);
end;
$$;

alter function public.admin_control_loto_session(bigint,text,integer) set schema private;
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

alter function public.admin_create_loto_session(text,integer,boolean,text) set schema private;
create or replace function private.admin_create_loto_session(p_title text default 'Ván Lô Tô Tết',
  p_draw_interval_ms integer default null,p_auto_stop_on_kinh boolean default null,p_note text default null)
returns public.loto_sessions language plpgsql security definer set search_path = ''
as $$
declare
  v_seq text;
  v_code text;
  v_interval integer;
  v_default_interval text;
  v_auto_stop boolean;
  v_session public.loto_sessions;
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  select value #>> '{}' into v_default_interval from public.app_settings where key = 'loto_default_draw_interval_ms';
  v_interval := coalesce(p_draw_interval_ms,
    case when v_default_interval ~ '^[0-9]{4,5}$' then v_default_interval::integer end,3500);
  if v_interval not between 1000 and 60000 then raise exception 'Draw interval must be 1000 to 60000 milliseconds'; end if;
  select value is distinct from 'false'::jsonb into v_auto_stop
  from public.app_settings where key = 'loto_auto_stop_on_kinh';

  v_seq := nextval('public.loto_session_code_seq')::text;
  v_code := 'VAN-' || lpad(v_seq,greatest(3,length(v_seq)),'0');
  insert into public.loto_sessions (session_code,title,draw_interval_ms,auto_stop_on_kinh,note,created_by)
  values (v_code,coalesce(nullif(trim(p_title),''),'Ván Lô tô Tết ' || v_code),v_interval,
    coalesce(p_auto_stop_on_kinh,v_auto_stop,true),nullif(trim(p_note),''),auth.uid()) returning * into v_session;
  insert into public.loto_events (session_id,event_type,user_id,message,payload)
  values (v_session.id,'session_created',auth.uid(),'Đã mở ' || v_session.title || '.',
    jsonb_build_object('session_code',v_code,'draw_interval_ms',v_interval));
  return v_session;
end;
$$;

alter function public.admin_post_loto_announcement(bigint,text) set schema private;
alter function public.admin_set_user_game_permission(uuid,text,boolean,boolean,smallint) set schema private;

-- PostgREST entrypoints retain their names and signatures. The privileged
-- implementations are outside the exposed schema and check the caller.
create function public.loto_select_ticket(p_session_id bigint,p_ticket_id bigint,p_mark_mode text default 'auto')
returns public.loto_session_tickets language sql set search_path = ''
as $$ select private.loto_select_ticket(p_session_id,p_ticket_id,p_mark_mode); $$;
create function public.loto_release_ticket(p_session_id bigint,p_ticket_id bigint)
returns boolean language sql set search_path = ''
as $$ select private.loto_release_ticket(p_session_id,p_ticket_id); $$;
create function public.loto_set_mark_mode(p_session_ticket_id bigint,p_mark_mode text)
returns public.loto_session_tickets language sql set search_path = ''
as $$ select private.loto_set_mark_mode(p_session_ticket_id,p_mark_mode); $$;
create function public.loto_toggle_mark(p_session_ticket_id bigint,p_number smallint)
returns public.loto_session_tickets language sql set search_path = ''
as $$ select private.loto_update_mark(p_session_ticket_id,p_number,null); $$;
create function public.loto_set_mark(p_session_ticket_id bigint,p_number smallint,p_marked boolean)
returns public.loto_session_tickets language sql set search_path = ''
as $$ select private.loto_update_mark(p_session_ticket_id,p_number,p_marked); $$;
create function public.loto_draw_next_number(p_session_id bigint,p_force boolean default false)
returns jsonb language sql set search_path = ''
as $$ select private.loto_draw_next_number(p_session_id,p_force); $$;
create function public.admin_control_loto_session(p_session_id bigint,p_action text,p_draw_interval_ms integer default null)
returns public.loto_sessions language sql set search_path = ''
as $$ select private.admin_control_loto_session(p_session_id,p_action,p_draw_interval_ms); $$;
create function public.admin_create_loto_session(p_title text default 'Ván Lô Tô Tết',
  p_draw_interval_ms integer default null,p_auto_stop_on_kinh boolean default null,p_note text default null)
returns public.loto_sessions language sql set search_path = ''
as $$ select private.admin_create_loto_session(p_title,p_draw_interval_ms,p_auto_stop_on_kinh,p_note); $$;
create function public.admin_post_loto_announcement(p_session_id bigint,p_message text)
returns public.loto_events language sql set search_path = ''
as $$ select private.admin_post_loto_announcement(p_session_id,p_message); $$;
create function public.admin_set_user_game_permission(p_user_id uuid,p_game_code text,
  p_can_access boolean,p_can_pick_ticket boolean,p_max_tickets smallint default 1)
returns public.user_game_permissions language sql set search_path = ''
as $$ select private.admin_set_user_game_permission(p_user_id,p_game_code,p_can_access,p_can_pick_ticket,p_max_tickets); $$;

do $$
declare v_function regprocedure;
begin
  foreach v_function in array array[
    'private.loto_select_ticket(bigint,bigint,text)', 'public.loto_select_ticket(bigint,bigint,text)',
    'private.loto_release_ticket(bigint,bigint)', 'public.loto_release_ticket(bigint,bigint)',
    'private.loto_set_mark_mode(bigint,text)', 'public.loto_set_mark_mode(bigint,text)',
    'private.loto_update_mark(bigint,smallint,boolean)', 'public.loto_toggle_mark(bigint,smallint)',
    'public.loto_set_mark(bigint,smallint,boolean)', 'private.loto_draw_next_number(bigint,boolean)',
    'public.loto_draw_next_number(bigint,boolean)', 'private.admin_control_loto_session(bigint,text,integer)',
    'public.admin_control_loto_session(bigint,text,integer)', 'private.admin_create_loto_session(text,integer,boolean,text)',
    'public.admin_create_loto_session(text,integer,boolean,text)', 'private.admin_post_loto_announcement(bigint,text)',
    'public.admin_post_loto_announcement(bigint,text)', 'private.admin_set_user_game_permission(uuid,text,boolean,boolean,smallint)',
    'public.admin_set_user_game_permission(uuid,text,boolean,boolean,smallint)'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon',v_function);
    execute format('grant execute on function %s to authenticated',v_function);
  end loop;
end;
$$;

create or replace function private.evaluate_ticket_against_drawn(p_ticket_id bigint,p_drawn_numbers smallint[])
returns table(is_waiting boolean,waiting_rows jsonb,is_kinh boolean,kinh_rows jsonb)
language sql stable set search_path = ''
as $$
  with rows as (
    select r.row_index,r.block_index,r.row_numbers,
      array(select n from unnest(r.row_numbers) n where not (n = any(coalesce(p_drawn_numbers,'{}'::smallint[]))) order by n) missing
    from public.loto_ticket_rows r
    where r.ticket_id = p_ticket_id and cardinality(r.row_numbers) > 0
  )
  select coalesce(bool_or(cardinality(missing) = 1),false),
    coalesce(jsonb_agg(jsonb_build_object('row_index',row_index,'block_index',block_index,
      'waiting_number',missing[1],'row_numbers',row_numbers) order by row_index)
      filter (where cardinality(missing) = 1),'[]'::jsonb),
    coalesce(bool_or(cardinality(missing) = 0),false),
    coalesce(jsonb_agg(jsonb_build_object('row_index',row_index,'block_index',block_index,
      'row_numbers',row_numbers) order by row_index) filter (where cardinality(missing) = 0),'[]'::jsonb)
  from rows;
$$;
revoke all on function private.evaluate_ticket_against_drawn(bigint,smallint[]) from public,anon,authenticated;

update public.loto_sessions set next_draw_at = clock_timestamp() + draw_interval_ms * interval '1 millisecond'
where status = 'playing';

create extension if not exists pg_cron with schema pg_catalog;
create function private.run_due_loto_draws()
returns integer language plpgsql set search_path = ''
as $$
declare
  v_id bigint;
  v_count integer := 0;
begin
  for v_id in select id from public.loto_sessions
    where status = 'playing' and auto_draw_enabled and next_draw_at <= clock_timestamp()
    order by next_draw_at,id limit 20 for update skip locked
  loop
    begin
      perform private.draw_loto_number(v_id,null,false);
      v_count := v_count + 1;
    exception when others then
      raise warning 'Loto draw failed for session %: [%] %',v_id,sqlstate,sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.run_due_loto_draws() from public, anon, authenticated;

select cron.schedule('tet-loto-due-draws','1 second',$cron$select private.run_due_loto_draws()$cron$);
select cron.schedule('tet-loto-prune-draw-runs','15 * * * *',$cron$
  delete from cron.job_run_details
  where jobid = (select jobid from cron.job where jobname = 'tet-loto-due-draws')
    and end_time < now() - interval '1 day'
$cron$);
