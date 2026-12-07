-- Make the chant order, line spacing, and opt-in background music authoritative.
alter table public.loto_sessions
  add column background_music_enabled boolean not null default false;

update public.loto_sessions
set voice_script = voice_script || '{"line_gap_ms":700}'::jsonb
where voice_script is not null and not (voice_script ? 'line_gap_ms');

create or replace function private.loto_validate_voice_script(p_script jsonb)
returns void language plpgsql immutable set search_path = ''
as $$
declare
  v_key text;
  v_line jsonb;
begin
  if jsonb_typeof(p_script) is distinct from 'object' or
    p_script - array['intro','rhyme','decade','number','line_gap_ms'] <> '{}'::jsonb or
    jsonb_typeof(p_script->'line_gap_ms') is distinct from 'number' or
    (p_script->>'line_gap_ms') !~ '^[0-9]{1,5}$' or (p_script->>'line_gap_ms')::numeric > 15000 then
    raise exception 'invalid_voice_script' using errcode = '22023';
  end if;
  foreach v_key in array array['intro','rhyme','decade','number'] loop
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

create or replace function private.loto_chant_plan(p_voice integer, p_number integer, p_script jsonb)
returns jsonb language plpgsql immutable strict set search_path = ''
as $$
declare
  v_item record;
  v_line jsonb;
  v_schedule jsonb := '[]'::jsonb;
  v_duration integer;
  v_elapsed integer := 0;
  v_has_line boolean := false;
begin
  -- Cue order: opening call, rhyme, decade cue, drawn number. 50 skips the decade cue.
  for v_item in
    select * from (values (1,'intro',50), (2,'rhyme',56),
      (3,'decade',case when p_number < 50 then 51 + p_number/10 end),
      (4,'number',p_number-1)) as x(seq, key, clip) order by seq
  loop
    v_line := p_script -> v_item.key;
    if v_item.clip is null or not (v_line->>'enabled')::boolean then continue; end if;
    if v_has_line then v_elapsed := v_elapsed + (p_script->>'line_gap_ms')::int; end if;
    v_duration := private.loto_chant_duration(p_voice,v_item.clip);
    for i in 1..(v_line->>'repeats')::int loop
      v_schedule := v_schedule || jsonb_build_array(jsonb_build_array(v_item.clip,v_elapsed));
      v_elapsed := v_elapsed + v_duration;
      if i < (v_line->>'repeats')::int then v_elapsed := v_elapsed + (v_line->>'gap_ms')::int; end if;
    end loop;
    v_has_line := true;
  end loop;
  return jsonb_build_object('schedule',v_schedule,'elapsed_ms',v_elapsed);
end;
$$;

create or replace function public.admin_set_loto_background_music(p_session_id bigint,p_enabled boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_enabled is null then raise exception 'invalid_music_setting' using errcode = '22023'; end if;
  update public.loto_sessions set background_music_enabled = p_enabled
  where id = p_session_id and status in ('waiting','playing','paused');
  if not found then raise exception 'loto_session_not_open'; end if;
  return p_enabled;
end;
$$;

revoke execute on function public.admin_set_loto_background_music(bigint,boolean) from public, anon;
grant execute on function public.admin_set_loto_background_music(bigint,boolean) to authenticated;

create or replace function private.loto_live_status(p_session_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('status', s.status, 'number_limit', s.number_limit, 'total_drawn', s.total_drawn,
    'last_drawn_number', s.last_drawn_number, 'drawn_numbers', s.drawn_numbers,
    'voice_enabled', s.voice_enabled, 'voice_repeats', s.voice_repeats, 'voice_gap_ms', s.voice_gap_ms,
    'voice_admin_only', s.voice_admin_only, 'voice_script', s.voice_script, 'voice_can_play', audio.allowed,
    'voice_call', case when audio.allowed then s.voice_call end, 'background_music_enabled', s.background_music_enabled,
    'server_now', statement_timestamp(), 'winner_summary', s.winner_summary,
    'waiting_hints', coalesce(hints.items, '[]'::jsonb))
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

revoke execute on function private.loto_live_status(bigint) from public, anon, authenticated;
grant execute on function private.loto_live_status(bigint) to authenticated;
