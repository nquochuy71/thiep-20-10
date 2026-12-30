-- Use a single statement snapshot so draws, marks, ticket ownership and access agree.
-- Public functions below already enforce the caller's account and ticket permissions.
create function public.tet_loto_snapshot(p_catalog boolean default true)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  actor uuid := auth.uid();
  admin boolean := private.is_admin();
  perm jsonb;
  session_data jsonb;
  sid bigint;
  live jsonb;
  holder jsonb;
  catalog jsonb;
  own_ticket bigint;
  ticket jsonb;
begin
  if actor is null then raise exception 'inactive'; end if;
  if not admin then
    select jsonb_build_object('can_access',u.can_access,'can_pick_ticket',u.can_pick_ticket,
      'can_change_mark_mode',u.can_change_mark_mode,'can_send_reactions',u.can_send_reactions)
      into perm from public.user_game_permissions u join public.games g on u.game_id=g.id
      where u.user_id=actor and g.code='loto_60';
    if not coalesce((perm->>'can_access')::boolean,false) or not private.can_access_loto() then
      return '{"permission":{"can_access":false}}'::jsonb;
    end if;
  end if;
  select q.id,to_jsonb(q) into sid,session_data from (
    select id,session_code,title,status,created_at,started_at,finished_at,draw_interval_ms,
      auto_draw_enabled,allow_multiple_winners,background_music_volume
    from public.loto_sessions
    order by case when status in ('playing','paused') then 0 when status='waiting' then 1 else 2 end,id desc
    limit 1
  ) q;
  if sid is not null then
    live := public.loto_live_status(sid);
    if live is null then return jsonb_build_object('permission',perm); end if;
    if admin then
      holder := public.admin_loto_participants(sid);
    elsif p_catalog or live->>'status'='waiting' then
      select jsonb_agg(to_jsonb(t) order by t.ticket_number),max(t.ticket_id) filter(where t.is_mine)
        into catalog,own_ticket from public.loto_ticket_catalog(sid) t;
    else
      select ticket_id into own_ticket from public.loto_session_tickets where session_id=sid and user_id=actor;
    end if;
    if own_ticket is not null then ticket := public.loto_ticket_detail(sid,own_ticket); end if;
  end if;
  return jsonb_build_object('round',session_data,'permission',perm,'live',live,
    'presence',public.loto_room_presence(sid),'participants',holder,'covers',catalog,'ticket',ticket);
end $$;
revoke all on function public.tet_loto_snapshot(boolean) from public,anon;
grant execute on function public.tet_loto_snapshot(boolean) to authenticated;
