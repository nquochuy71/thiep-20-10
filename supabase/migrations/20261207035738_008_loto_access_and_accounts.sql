-- Authorize database access separately from the appearance of the ticket cards.
create function private.can_access_loto()
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1
    from public.profiles p
    join public.user_game_permissions g on g.user_id = p.id
    join public.games game on game.id = g.game_id
    where p.id = (select auth.uid()) and p.is_active and g.can_access
      and game.code = 'loto_60' and game.status = 'active'
  );
$$;
revoke all on function private.can_access_loto() from public, anon;
grant execute on function private.can_access_loto() to authenticated;

create or replace function private.can_pick_loto_ticket()
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_admin() or (private.can_access_loto() and exists (
    select 1 from public.user_game_permissions g
    join public.games game on game.id = g.game_id
    where g.user_id = (select auth.uid()) and game.code = 'loto_60' and g.can_pick_ticket
  ));
$$;

revoke insert, update, delete, truncate, trigger, references on public.profiles
  from public, anon, authenticated;
grant update (display_name, avatar_color, last_seen_at) on public.profiles to authenticated;
revoke insert, update, delete, truncate, trigger, references on
  public.loto_sessions, public.loto_drawn_numbers, public.loto_session_tickets, public.loto_events,
  public.loto_tickets, public.loto_ticket_rows
  from public, anon, authenticated;

-- The Data API may return card covers directly. Reading either representation
-- of the actual numbers requires the checked detail function below.
revoke select on public.loto_tickets, public.loto_ticket_rows from public, anon, authenticated;
grant select (id, ticket_number, code, name, color_name, color_hex, bg_hex, border_hex,
  text_hex, grid_rows, grid_cols, numbers_per_row, is_active, created_at)
  on public.loto_tickets to authenticated;

drop trigger trg_profiles_protect_columns on public.profiles;
drop trigger trg_loto_session_tickets_protect on public.loto_session_tickets;
drop function private.protect_profile_columns();
drop function private.protect_loto_session_ticket_columns();

drop policy profiles_select_active_or_self on public.profiles;
create policy profiles_select_self_or_admin on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
drop policy loto_tickets_select_active_users on public.loto_tickets;
create policy loto_tickets_select_visible on public.loto_tickets for select to authenticated
  using ((select private.is_admin()) or (is_active and (select private.can_access_loto())));
drop policy loto_ticket_rows_select_active_users on public.loto_ticket_rows;
drop policy loto_sessions_select_active_users on public.loto_sessions;
create policy loto_sessions_select_permitted on public.loto_sessions for select to authenticated
  using ((select private.can_access_loto()));
drop policy loto_drawn_numbers_select_active_users on public.loto_drawn_numbers;
create policy loto_drawn_numbers_select_permitted on public.loto_drawn_numbers for select to authenticated
  using ((select private.can_access_loto()));
drop policy loto_events_select_active_users on public.loto_events;
create policy loto_events_select_permitted on public.loto_events for select to authenticated
  using ((select private.can_access_loto()));
drop policy lst_select_active_users on public.loto_session_tickets;
create policy lst_select_owner_or_admin on public.loto_session_tickets for select to authenticated
  using ((select private.is_admin()) or (user_id = (select auth.uid()) and (select private.can_access_loto())));
drop policy lst_insert_permitted_player_or_admin on public.loto_session_tickets;
drop policy lst_update_owner_or_admin on public.loto_session_tickets;
drop policy lst_delete_owner_or_admin on public.loto_session_tickets;

create function private.loto_ticket_catalog(p_session_id bigint)
returns table(ticket_id bigint, ticket_number smallint, code text, name text, color_name text,
  color_hex text, bg_hex text, border_hex text, text_hex text, is_taken boolean,
  is_mine boolean, can_select boolean)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.ticket_number, t.code, t.name, t.color_name, t.color_hex, t.bg_hex,
    t.border_hex, t.text_hex, st.id is not null, coalesce(st.user_id = caller.uid, false),
    s.status = 'waiting' and st.id is null and caller.can_pick
      and owned.ticket_count < case when caller.is_admin then 10 else coalesce(permission.max_tickets, 1) end
  from public.loto_sessions s
  cross join (select auth.uid() uid, private.is_admin() is_admin,
    private.can_pick_loto_ticket() can_pick, private.can_access_loto() can_access) caller
  cross join public.loto_tickets t
  cross join lateral (select count(*) ticket_count from public.loto_session_tickets mine
    where mine.session_id = s.id and mine.user_id = caller.uid) owned
  left join public.games g on g.code = 'loto_60'
  left join public.user_game_permissions permission on permission.game_id = g.id and permission.user_id = caller.uid
  left join public.loto_session_tickets st on st.session_id = s.id and st.ticket_id = t.id
  where s.id = p_session_id and t.is_active and caller.can_access
  order by t.ticket_number;
$$;

create function private.loto_ticket_detail(p_session_id bigint, p_ticket_id bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('ticket_id', t.id, 'ticket_number', t.ticket_number,
    'name', t.name, 'color_name', t.color_name, 'color_hex', t.color_hex,
    'bg_hex', t.bg_hex, 'border_hex', t.border_hex, 'text_hex', t.text_hex,
    'grid_rows', t.grid_rows, 'grid_cols', t.grid_cols, 'numbers_per_row', t.numbers_per_row,
    'grid', t.grid, 'selection', to_jsonb(st))
  from public.loto_sessions s cross join public.loto_tickets t
  left join public.loto_session_tickets st on st.session_id = p_session_id and st.ticket_id = t.id
  where s.id = p_session_id and t.id = p_ticket_id and private.can_access_loto()
    and (private.is_admin() or st.user_id = (select auth.uid()));
$$;

create function private.loto_board(p_session_id bigint)
returns table(ticket_id bigint, ticket_number smallint, display_name text, color_hex text,
  is_waiting boolean, is_kinh boolean, kinh_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select st.ticket_id, t.ticket_number, p.display_name, t.color_hex,
    st.is_waiting, st.is_kinh, st.kinh_at
  from public.loto_session_tickets st
  join public.profiles p on p.id = st.user_id
  join public.loto_tickets t on t.id = st.ticket_id
  where st.session_id = p_session_id and private.can_access_loto()
  order by t.ticket_number;
$$;

create function public.loto_ticket_catalog(p_session_id bigint)
returns table(ticket_id bigint, ticket_number smallint, code text, name text, color_name text,
  color_hex text, bg_hex text, border_hex text, text_hex text, is_taken boolean,
  is_mine boolean, can_select boolean)
language sql stable set search_path = ''
as $$ select * from private.loto_ticket_catalog(p_session_id); $$;
create function public.loto_ticket_detail(p_session_id bigint, p_ticket_id bigint)
returns jsonb language sql stable set search_path = ''
as $$ select private.loto_ticket_detail(p_session_id, p_ticket_id); $$;
create function public.loto_board(p_session_id bigint)
returns table(ticket_id bigint, ticket_number smallint, display_name text, color_hex text,
  is_waiting boolean, is_kinh boolean, kinh_at timestamptz)
language sql stable set search_path = ''
as $$ select * from private.loto_board(p_session_id); $$;

revoke all on function private.loto_ticket_catalog(bigint), private.loto_ticket_detail(bigint,bigint),
  private.loto_board(bigint), public.loto_ticket_catalog(bigint), public.loto_ticket_detail(bigint,bigint),
  public.loto_board(bigint) from public, anon;
grant execute on function private.loto_ticket_catalog(bigint), private.loto_ticket_detail(bigint,bigint),
  private.loto_board(bigint), public.loto_ticket_catalog(bigint), public.loto_ticket_detail(bigint,bigint),
  public.loto_board(bigint) to authenticated;

-- Keep the existing username@tet.local login convention. Only the trusted Auth
-- Admin API can set app_metadata and approve a new account for this project.
create or replace function private.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_username text := new.raw_app_meta_data ->> 'username';
  v_role text;
  v_creator uuid;
begin
  if new.raw_app_meta_data ->> 'role' = 'admin' then
    v_role := 'admin';
  elsif new.raw_app_meta_data ->> 'tet_provisioned' = 'true' then
    v_role := 'player';
    v_creator := (new.raw_app_meta_data ->> 'created_by')::uuid;
    if not exists (select 1 from public.profiles where id = v_creator and role = 'admin' and is_active) then
      raise exception 'Only an active administrator can provision a player';
    end if;
  else
    raise exception 'An administrator must provision this account';
  end if;

  if v_username is null or v_username !~ '^[a-z0-9_.-]{3,32}$'
     or new.email is distinct from v_username || '@tet.local' then
    raise exception 'Invalid Tet account username';
  end if;
  insert into public.profiles (id, username, display_name, role, created_by)
  values (new.id, v_username,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), v_username), v_role, v_creator);
  return new;
end;
$$;

create function private.admin_set_player_active(p_user_id uuid, p_is_active boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_is_active is null then raise exception 'Account status is required'; end if;
  update public.profiles set is_active = p_is_active where id = p_user_id and role = 'player';
  return found;
end;
$$;
create function public.admin_set_player_active(p_user_id uuid, p_is_active boolean)
returns boolean language sql set search_path = ''
as $$ select private.admin_set_player_active(p_user_id, p_is_active); $$;
revoke all on function private.admin_set_player_active(uuid,boolean),
  public.admin_set_player_active(uuid,boolean) from public, anon;
grant execute on function private.admin_set_player_active(uuid,boolean),
  public.admin_set_player_active(uuid,boolean) to authenticated;
