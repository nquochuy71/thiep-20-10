-- Xe tăng cán bóng (Trò chơi vui vẻ): 2–4 players, admin-managed tables, 2-minute matches.
-- Realtime gameplay frames flow over Supabase Broadcast keyed by room UUID;
-- Postgres stores room lifecycle, roster, ready state, deadline, and final scores.

insert into public.games (code,name,subtitle,description,icon,theme_color,route_path,status,sort_order)
values ('xe_tang','Xe tăng cán bóng','2–4 người · 2 phút','Lái xe tăng thả bóng và cán bể bóng đối thủ trong khung vuông.',
        'gamepad-2','#0f766e','/xe-tang','active',6)
on conflict (code) do nothing;

create or replace function private.can_play_xt() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1
    from public.profiles p
    join public.games g on g.code='xe_tang' and g.status='active'
    left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
    where p.id=(select auth.uid()) and p.is_active and (p.role='admin' or u.can_access)
  );
$$;
revoke all on function private.can_play_xt() from public,anon;
grant execute on function private.can_play_xt() to authenticated;

create or replace function private.thiep_check_active_profile()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid := auth.uid();
  v_profile jsonb;
begin
  select jsonb_build_object(
    'id',id,'role',role,'is_active',true,
    'can_clock',can_clock,'can_tet',can_tet,'can_wheel',can_wheel,
    'can_loto',private.can_access_loto(),'can_bau',private.can_play_bau(),
    'can_draw',private.can_draw_lixi(),'can_tien_len',private.can_play_tl(),
    'can_xe_tang',private.can_play_xt()
  )
  into v_profile from public.profiles where id=v_user and is_active;
  if not found then return null; end if;
  update public.profiles set last_seen_at=clock_timestamp()
    where id=v_user and is_active and (last_seen_at is null or last_seen_at < clock_timestamp()-interval '30 seconds');
  return v_profile;
end $$;

create or replace function private.manage_player(target uuid, op text, settings jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  p public.profiles;
  access_ok boolean;
begin
  if auth.uid() is null or private.is_admin() is not true then raise exception 'denied'; end if;
  select * into p from public.profiles where id=target and role='player' for update;
  if not found then raise exception 'missing'; end if;
  if op='trash' and p.removed_at is null then
    update public.profiles set removed_at=now(),is_active=false where id=target;
  elsif op='restore' and p.removed_at is not null then
    update public.profiles set removed_at=null,is_active=false where id=target;
  elsif op='save' and p.removed_at is null then
    if coalesce(length(trim(settings->>'display_name')),0) not between 1 and 80 then raise exception 'invalid'; end if;
    update public.profiles set display_name=trim(settings->>'display_name'),
      is_active=(settings->>'is_active')::boolean,
      can_clock=(settings->>'can_clock')::boolean, can_tet=(settings->>'can_tet')::boolean,
      can_wheel=(settings->>'can_wheel')::boolean,
      can_spin=(settings->>'can_wheel')::boolean and (settings->>'can_spin')::boolean
      where id=target;
    if settings ? 'can_bau' then
      perform private.admin_set_user_game_permission(target,'bau_cua',(settings->>'can_bau')::boolean,false,1::smallint);
    end if;
    if settings ? 'can_draw' then
      perform private.admin_set_user_game_permission(target,'rut_tham',coalesce((settings->>'can_draw')::boolean,false),false,1::smallint);
    end if;
    if settings ? 'can_tien_len' then
      perform private.admin_set_user_game_permission(target,'tien_len',coalesce((settings->>'can_tien_len')::boolean,false),false,1::smallint);
    end if;
    if settings ? 'can_xe_tang' then
      perform private.admin_set_user_game_permission(target,'xe_tang',coalesce((settings->>'can_xe_tang')::boolean,false),false,1::smallint);
      if not coalesce((settings->>'can_xe_tang')::boolean,false) then
        perform private.xt_depart(target);
      end if;
    end if;
    access_ok := (settings->>'can_access')::boolean;
    perform private.admin_set_user_game_permission(target,'loto_60',access_ok,
      access_ok and (settings->>'can_pick_ticket')::boolean,1::smallint);
    update public.user_game_permissions set can_send_reactions=(settings->>'can_send_reactions')::boolean,
      can_change_mark_mode=(settings->>'can_change_mark_mode')::boolean
      where user_id=target and game_id=(select id from public.games where code='loto_60');
  else raise exception 'invalid'; end if;
end $$;

create table private.xt_rooms (
  id uuid primary key default gen_random_uuid(),
  manager uuid not null unique references public.profiles(id) on delete cascade,
  rev int not null default 0,
  phase text not null default 'waiting' check(phase in ('waiting','playing','finished')),
  capacity int not null check(capacity between 2 and 4),
  round_no int not null default 0,
  duration_sec int not null default 120 check(duration_sec = 120),
  started_at timestamptz,
  ends_at timestamptz,
  places int[] not null default '{}',
  tied boolean not null default false,
  created_at timestamptz not null default now()
);

create table private.xt_seats (
  room_id uuid not null references private.xt_rooms(id) on delete cascade,
  seat int not null check(seat between 0 and 3),
  user_id uuid unique references public.profiles(id) on delete set null,
  display_name text not null default '',
  ready boolean not null default false,
  balloons_remaining int not null default 0 check(balloons_remaining between 0 and 150),
  balloons_popped int not null default 0 check(balloons_popped between 0 and 600),
  balloons_spawned int not null default 0 check(balloons_spawned between 0 and 600),
  left_at timestamptz,
  primary key(room_id,seat)
);

-- Minimal replicated metadata: random UUID, version number, and phase only.
create table public.xt_signal (
  id uuid primary key references private.xt_rooms(id) on delete cascade,
  revision int not null,
  phase text not null
);

alter table private.xt_rooms enable row level security;
alter table private.xt_seats enable row level security;
alter table public.xt_signal enable row level security;

revoke all on private.xt_rooms,private.xt_seats,public.xt_signal from public,anon,authenticated;
grant select on public.xt_signal to authenticated;

create function private.xt_my_room() returns uuid
language sql stable security definer set search_path='' as $$
  select coalesce(
    (select room_id from private.xt_seats where user_id=(select auth.uid())),
    (select id from private.xt_rooms where manager=(select auth.uid()))
  );
$$;
revoke all on function private.xt_my_room() from public,anon;
grant execute on function private.xt_my_room() to authenticated;

create policy xt_members on public.xt_signal for select to authenticated
  using (id=(select private.xt_my_room()));

alter publication supabase_realtime add table public.xt_signal;

create function private.xt_eligible()
returns table(id uuid, name text, busy boolean)
language sql stable security definer set search_path='' as $$
  select p.id, coalesce(nullif(p.display_name,''),p.username),
    exists(select 1 from private.xt_seats s where s.user_id=p.id)
      or exists(select 1 from private.xt_rooms r where r.manager=p.id)
  from public.profiles p
  join public.games g on g.code='xe_tang' and g.status='active'
  left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
  where p.is_active and (p.role='admin' or u.can_access);
$$;
revoke all on function private.xt_eligible() from public,anon,authenticated;

create function private.xt_depart(actor uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  r private.xt_rooms;
  remaining_humans int;
begin
  delete from private.xt_rooms where manager=actor;
  if found then return; end if;

  select * into r from private.xt_rooms
    where id=(select room_id from private.xt_seats where user_id=actor)
    for update;
  if not found then return; end if;

  if r.phase='waiting' then
    delete from private.xt_seats where room_id=r.id and user_id=actor;
  else
    update private.xt_seats set user_id=null,left_at=clock_timestamp()
      where room_id=r.id and user_id=actor;
  end if;

  select count(*) into remaining_humans from private.xt_seats
    where room_id=r.id and user_id is not null;

  if remaining_humans=0 and not exists(select 1 from public.profiles where id=r.manager and is_active) then
    delete from private.xt_rooms where id=r.id;
  else
    update private.xt_rooms set rev=r.rev+1 where id=r.id;
    insert into public.xt_signal(id,revision,phase) values(r.id,r.rev+1,r.phase)
      on conflict(id) do update set revision=excluded.revision,phase=excluded.phase;
  end if;
end $$;
revoke all on function private.xt_depart(uuid) from public,anon,authenticated;

create function private.xt_withdraw_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform private.xt_depart(new.id);
  return new;
end $$;
revoke all on function private.xt_withdraw_access() from public,anon,authenticated;

create trigger xt_withdraw after update of is_active on public.profiles
for each row when (old.is_active and not new.is_active)
execute function private.xt_withdraw_access();

create function private.xt_table(
  op text,
  table_id uuid,
  expected int,
  scores jsonb,
  settings jsonb
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  admin boolean := private.is_admin();
  r private.xt_rooms;
  mine private.xt_seats;
  invited uuid[];
  seat_count int;
  can_manage boolean;
  changed boolean := true;
  item jsonb;
  s_seat int;
  s_rem int;
  s_pop int;
  s_spawn int;
  seen_seats int[] := '{}';
  top_rem int;
  result jsonb;
begin
  if actor is null or not private.can_play_xt() then raise exception 'forbidden'; end if;

  if op='directory' then
    if not admin then raise exception 'admin_only'; end if;
    return coalesce(
      (select jsonb_agg(to_jsonb(p) order by p.id=actor desc,p.name,p.id) from private.xt_eligible() p),
      '[]'::jsonb
    );
  elsif op='create' then
    if not admin then raise exception 'admin_only'; end if;
    if jsonb_typeof(settings->'players') is distinct from 'array' then raise exception 'bad_settings'; end if;
    invited := array(
      select uid from (
        select distinct on (elem::uuid) elem::uuid as uid, ord
        from jsonb_array_elements_text(settings->'players') with ordinality as t(elem, ord)
        order by elem::uuid, ord
      ) dedup order by ord
    );
    seat_count := cardinality(invited);
    if seat_count is null or seat_count not between 2 and 4 then raise exception 'bad_settings'; end if;

    perform 1 from public.profiles where id=any(invited) or id=actor order by id for update;
    if not private.is_admin() or private.xt_my_room() is not null or
      (select count(*) from private.xt_eligible() e where e.id=any(invited) and not e.busy) <> seat_count
      then raise exception 'roster_changed'; end if;

    insert into private.xt_rooms(manager,capacity,duration_sec)
      values(actor,seat_count,120) returning * into r;

    insert into private.xt_seats(room_id,seat,user_id,display_name,ready)
      select r.id, idx-1, p.id, coalesce(nullif(p.display_name,''),p.username), p.id=actor
      from unnest(invited) with ordinality as picked(uid,idx)
      join public.profiles p on p.id=picked.uid;
  else
    select * into r from private.xt_rooms where id=private.xt_my_room() for update;
    if not found then return jsonb_build_object('admin',admin); end if;
    if op<>'sync' and op<>'finish' and (table_id is distinct from r.id or (op<>'ready' and expected is distinct from r.rev))
      then raise exception 'stale'; end if;
  end if;

  select * into mine from private.xt_seats where room_id=r.id and user_id=actor;
  can_manage := admin and r.manager=actor;
  if mine.seat is null and not can_manage then return jsonb_build_object('admin',admin); end if;

  if op='leave' then
    perform private.xt_depart(actor);
    return jsonb_build_object('admin',admin);
  elsif op='ready' then
    if mine.seat is null or r.phase<>'waiting' then raise exception 'wrong_phase'; end if;
    if mine.ready then changed := false;
    else update private.xt_seats set ready=true where room_id=r.id and user_id=actor; end if;
  elsif op='start' then
    if not can_manage or r.phase='playing' then raise exception 'host_only'; end if;
    select count(*) into seat_count from private.xt_seats where room_id=r.id;
    if seat_count < 2 then raise exception 'need_players'; end if;
    if r.phase='waiting' and exists(
      select 1 from private.xt_seats where room_id=r.id and not ready
    ) then raise exception 'not_ready'; end if;
    if r.phase='finished' and exists(
      select 1 from private.xt_seats where room_id=r.id and user_id is null
    ) then raise exception 'need_players'; end if;

    update private.xt_seats set
      balloons_remaining=0,balloons_popped=0,balloons_spawned=0,left_at=null
      where room_id=r.id;

    r.phase := 'playing';
    r.round_no := r.round_no + 1;
    r.started_at := clock_timestamp();
    r.ends_at := r.started_at + interval '120 seconds';
    r.places := '{}';
    r.tied := false;
  elsif op='finish' then
    if table_id is distinct from r.id then raise exception 'stale'; end if;
    if r.phase='finished' then
      changed := false;
    elsif r.phase<>'playing' then
      raise exception 'wrong_phase';
    elsif clock_timestamp() < r.ends_at - interval '2 seconds' then
      raise exception 'too_early';
    else
      if jsonb_typeof(scores) is distinct from 'array' then raise exception 'bad_scores'; end if;
      select count(*) into seat_count from private.xt_seats where room_id=r.id;
      if jsonb_array_length(scores) <> seat_count then raise exception 'bad_scores'; end if;

      for item in select value from jsonb_array_elements(scores) loop
        s_seat := (item->>'seat')::int;
        s_rem := (item->>'remaining')::int;
        s_pop := (item->>'popped')::int;
        s_spawn := (item->>'spawned')::int;
        if s_seat is null or s_seat = any(seen_seats)
          or s_rem is null or s_rem not between 0 and 150
          or s_pop is null or s_pop not between 0 and 600
          or s_spawn is null or s_spawn not between 0 and 600
          or not exists(select 1 from private.xt_seats where room_id=r.id and seat=s_seat)
          then raise exception 'bad_scores'; end if;
        seen_seats := array_append(seen_seats,s_seat);
        update private.xt_seats set
          balloons_remaining=s_rem,
          balloons_popped=s_pop,
          balloons_spawned=s_spawn
          where room_id=r.id and seat=s_seat;
      end loop;

      select max(balloons_remaining) into top_rem from private.xt_seats where room_id=r.id;
      select array_agg(seat order by balloons_remaining desc, balloons_popped desc, seat asc)
        into r.places from private.xt_seats where room_id=r.id;
      r.tied := (select count(*) from private.xt_seats where room_id=r.id and balloons_remaining=top_rem) > 1;
      r.phase := 'finished';
    end if;
  elsif op='sync' then
    changed := false;
  elsif op is null or op<>'create' then
    raise exception 'unknown_op';
  end if;

  if changed then
    r.rev := r.rev + 1;
    update private.xt_rooms set
      rev=r.rev,phase=r.phase,capacity=r.capacity,round_no=r.round_no,
      started_at=r.started_at,ends_at=r.ends_at,places=r.places,tied=r.tied
      where id=r.id;
    insert into public.xt_signal(id,revision,phase) values(r.id,r.rev,r.phase)
      on conflict(id) do update set revision=excluded.revision,phase=excluded.phase;
  end if;

  select jsonb_build_object(
    'id',r.id,'capacity',r.capacity,'revision',r.rev,'admin',admin,'manage',can_manage,
    'me',mine.seat,'phase',r.phase,'round',r.round_no,'durationSec',r.duration_sec,
    'startedAtMs',floor(extract(epoch from r.started_at)*1000),
    'endsAtMs',floor(extract(epoch from r.ends_at)*1000),
    'serverNowMs',floor(extract(epoch from clock_timestamp())*1000),
    'remainingMs',case when r.phase='playing' and r.ends_at is not null
      then greatest(0,ceil(extract(epoch from (r.ends_at-clock_timestamp()))*1000)) else 0 end,
    'places',r.places,'tied',r.tied,
    'players',(
      select coalesce(jsonb_agg(jsonb_build_object(
        'seat',t.seat,
        'name',coalesce(nullif(p.display_name,''),p.username,t.display_name,'Người chơi '||(t.seat+1)),
        'ready',t.ready,
        'left',t.left_at is not null or t.user_id is null,
        'remaining',t.balloons_remaining,
        'popped',t.balloons_popped,
        'spawned',t.balloons_spawned
      ) order by t.seat),'[]'::jsonb)
      from private.xt_seats t
      left join public.profiles p on p.id=t.user_id
      where t.room_id=r.id
    )
  ) into result;
  return result;
end $$;

create function public.xt_table(
  op text default 'sync',
  table_id uuid default null,
  expected int default null,
  scores jsonb default null,
  settings jsonb default null
) returns jsonb
language sql security invoker set search_path='' as $$
  select private.xt_table(op,table_id,expected,scores,settings);
$$;

revoke all on function public.xt_table(text,uuid,int,jsonb,jsonb),
  private.xt_table(text,uuid,int,jsonb,jsonb) from public,anon;
grant execute on function public.xt_table(text,uuid,int,jsonb,jsonb),
  private.xt_table(text,uuid,int,jsonb,jsonb) to authenticated;

create function public.fun_game_menu() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'admin',private.is_admin(),
    'xe_tang',private.can_play_xt(),
    'has_table',private.xt_my_room() is not null
  );
$$;
revoke all on function public.fun_game_menu() from public,anon;
grant execute on function public.fun_game_menu() to authenticated;

notify pgrst, 'reload schema';
