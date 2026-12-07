-- The same physical ticket is already unique in a round. Enforce the matching
-- one-ticket rule for each account, including concurrent and retried requests.
alter table public.loto_session_tickets add constraint loto_session_tickets_one_per_user
  unique (session_id, user_id);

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
    private.can_pick_loto_ticket() can_pick, private.can_access_loto() can_access) caller
  cross join public.loto_tickets t
  left join public.loto_session_tickets owned on owned.session_id = s.id and owned.user_id = caller.uid
  left join public.loto_session_tickets st on st.session_id = s.id and st.ticket_id = t.id
  where s.id = p_session_id and t.is_active and caller.can_access
  order by t.ticket_number;
$$;

create function private.loto_change_ticket(p_session_id bigint,p_ticket_id bigint,p_mark_mode text default 'auto')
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

create function public.loto_change_ticket(p_session_id bigint,p_ticket_id bigint,p_mark_mode text default 'auto')
returns public.loto_session_tickets language sql set search_path = ''
as $$ select private.loto_change_ticket(p_session_id,p_ticket_id,p_mark_mode); $$;
revoke all on function private.loto_change_ticket(bigint,bigint,text),
  public.loto_change_ticket(bigint,bigint,text) from public, anon;
grant execute on function private.loto_change_ticket(bigint,bigint,text),
  public.loto_change_ticket(bigint,bigint,text) to authenticated;

create or replace function public.admin_set_user_game_permission(p_user_id uuid,p_game_code text,
  p_can_access boolean,p_can_pick_ticket boolean,p_max_tickets smallint default 1)
returns public.user_game_permissions language sql set search_path = ''
as $$
  select private.admin_set_user_game_permission(p_user_id,p_game_code,p_can_access,p_can_pick_ticket,
    case when p_game_code = 'loto_60' then 1::smallint else p_max_tickets end);
$$;
