-- Bắt động vật (Trò chơi vui vẻ): 2–4 players, 2-minute lasso catching match.
-- 68 roaming animals across 10 species (Voi, Tê giác, Hà mã, Hổ, Sư tử, Gấu, Trâu, Bò, Heo, Gà).
-- Aim & throw lasso -> rapid tap "Kéo" to reel in -> highest score after 2 minutes wins.

insert into public.games (code,name,subtitle,description,icon,theme_color,route_path,status,sort_order)
values ('bat_dong_vat','Bắt động vật','2–4 người · 2 phút · Quăng dây thòng lọng','Quăng dây thòng lọng bắt 10 loài thú chạy quanh sân, bấm Kéo liên tục để ăn điểm!',
        'lasso','#15803d','/bat-dong-vat','active',10)
on conflict (code) do nothing;

create or replace function private.can_play_bdv() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1
    from public.profiles p
    join public.games g on g.code='bat_dong_vat' and g.status='active'
    left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
    where p.id=(select auth.uid()) and p.is_active and (p.role='admin' or u.can_access)
  );
$$;
revoke all on function private.can_play_bdv() from public,anon;
grant execute on function private.can_play_bdv() to authenticated;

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
    'can_xe_tang',private.can_play_xt(),'can_bong_nay',private.can_play_bn(),
    'can_me_cung',private.can_play_mc(),'can_lau_dai',private.can_play_ld(),
    'can_bat_dong_vat',private.can_play_bdv()
  )
  into v_profile from public.profiles where id=v_user and is_active;
  if not found then return null; end if;
  update public.profiles set last_seen_at=clock_timestamp()
    where id=v_user and is_active and (last_seen_at is null or last_seen_at < clock_timestamp()-interval '30 seconds');
  return v_profile;
end $$;

create table if not exists private.bdv_rooms (
  id uuid primary key default gen_random_uuid(),
  manager uuid not null unique references public.profiles(id) on delete cascade,
  rev int not null default 0,
  phase text not null default 'waiting' check(phase in ('waiting','playing','finished')),
  capacity int not null check(capacity between 2 and 4),
  round_no int not null default 0,
  arena_seed int not null default 1,
  started_at timestamptz,
  places int[] not null default '{}',
  tied boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists private.bdv_seats (
  room_id uuid not null references private.bdv_rooms(id) on delete cascade,
  seat int not null check(seat between 0 and 3),
  user_id uuid unique references public.profiles(id) on delete set null,
  display_name text not null default '',
  ready boolean not null default false,
  score int not null default 0 check(score between 0 and 2000),
  caught int not null default 0 check(caught between 0 and 100),
  left_at timestamptz,
  primary key(room_id,seat)
);

-- Minimal replicated signal metadata only (active gameplay runs over Realtime Broadcast).
create table if not exists public.bdv_signal (
  id uuid primary key references private.bdv_rooms(id) on delete cascade,
  revision int not null,
  phase text not null
);

alter table private.bdv_rooms enable row level security;
alter table private.bdv_seats enable row level security;
alter table public.bdv_signal enable row level security;

revoke all on private.bdv_rooms,private.bdv_seats,public.bdv_signal from public,anon,authenticated;
grant select on public.bdv_signal to authenticated;

create or replace function private.bdv_my_room() returns uuid
language sql stable security definer set search_path='' as $$
  select coalesce(
    (select room_id from private.bdv_seats where user_id=(select auth.uid())),
    (select id from private.bdv_rooms where manager=(select auth.uid()))
  );
$$;
revoke all on function private.bdv_my_room() from public,anon;
grant execute on function private.bdv_my_room() to authenticated;

drop policy if exists bdv_members on public.bdv_signal;
create policy bdv_members on public.bdv_signal for select to authenticated
  using (id=(select private.bdv_my_room()));

do $$
begin
  alter publication supabase_realtime add table public.bdv_signal;
exception when duplicate_object then null;
end $$;

create or replace function private.bdv_eligible()
returns table(id uuid, name text, busy boolean)
language sql stable security definer set search_path='' as $$
  select p.id, coalesce(nullif(p.display_name,''),p.username),
    exists(select 1 from private.bdv_seats s where s.user_id=p.id)
      or exists(select 1 from private.bdv_rooms r where r.manager=p.id)
  from public.profiles p
  join public.games g on g.code='bat_dong_vat' and g.status='active'
  left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
  where p.is_active and (p.role='admin' or u.can_access);
$$;
revoke all on function private.bdv_eligible() from public,anon,authenticated;

create or replace function private.bdv_depart(actor uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  r private.bdv_rooms;
  remaining_humans int;
begin
  delete from private.bdv_rooms where manager=actor;
  if found then return; end if;

  select * into r from private.bdv_rooms
    where id=(select room_id from private.bdv_seats where user_id=actor)
    for update;
  if not found then return; end if;

  if r.phase='waiting' then
    delete from private.bdv_seats where room_id=r.id and user_id=actor;
  else
    update private.bdv_seats set user_id=null,left_at=clock_timestamp()
      where room_id=r.id and user_id=actor;
  end if;

  select count(*) into remaining_humans from private.bdv_seats
    where room_id=r.id and user_id is not null;

  if remaining_humans=0 and not exists(select 1 from public.profiles where id=r.manager and is_active) then
    delete from private.bdv_rooms where id=r.id;
  else
    update private.bdv_rooms set rev=r.rev+1 where id=r.id;
    insert into public.bdv_signal(id,revision,phase) values(r.id,r.rev+1,r.phase)
      on conflict(id) do update set revision=excluded.revision,phase=excluded.phase;
  end if;
end $$;
revoke all on function private.bdv_depart(uuid) from public,anon,authenticated;

create or replace function private.bdv_withdraw_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform private.bdv_depart(new.id);
  return new;
end $$;
revoke all on function private.bdv_withdraw_access() from public,anon,authenticated;

drop trigger if exists bdv_withdraw on public.profiles;
create trigger bdv_withdraw after update of is_active on public.profiles
for each row when (old.is_active and not new.is_active)
execute function private.bdv_withdraw_access();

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
    if settings ? 'can_bong_nay' then
      perform private.admin_set_user_game_permission(target,'bong_nay',coalesce((settings->>'can_bong_nay')::boolean,false),false,1::smallint);
      if not coalesce((settings->>'can_bong_nay')::boolean,false) then
        perform private.bn_depart(target);
      end if;
    end if;
    if settings ? 'can_me_cung' then
      perform private.admin_set_user_game_permission(target,'me_cung',coalesce((settings->>'can_me_cung')::boolean,false),false,1::smallint);
      if not coalesce((settings->>'can_me_cung')::boolean,false) then
        perform private.mc_depart(target);
      end if;
    end if;
    if settings ? 'can_lau_dai' then
      perform private.admin_set_user_game_permission(target,'lau_dai',coalesce((settings->>'can_lau_dai')::boolean,false),false,1::smallint);
      if not coalesce((settings->>'can_lau_dai')::boolean,false) then
        perform private.ld_depart(target);
      end if;
    end if;
    if settings ? 'can_bat_dong_vat' then
      perform private.admin_set_user_game_permission(target,'bat_dong_vat',coalesce((settings->>'can_bat_dong_vat')::boolean,false),false,1::smallint);
      if not coalesce((settings->>'can_bat_dong_vat')::boolean,false) then
        perform private.bdv_depart(target);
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

create or replace function private.bdv_table(
  op text,
  table_id uuid,
  expected int,
  results jsonb,
  settings jsonb
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  admin boolean := private.is_admin();
  r private.bdv_rooms;
  mine private.bdv_seats;
  invited uuid[];
  seat_count int;
  can_manage boolean;
  changed boolean := true;
  item jsonb;
  s_seat int;
  s_score int;
  s_caught int;
  seen_seats int[] := '{}';
  top_score int;
  host_uid uuid;
  result jsonb;
begin
  if actor is null or not private.can_play_bdv() then raise exception 'forbidden'; end if;

  if op='directory' then
    if not admin then raise exception 'admin_only'; end if;
    return coalesce(
      (select jsonb_agg(to_jsonb(p) order by p.id=actor desc,p.name,p.id) from private.bdv_eligible() p),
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
    if not private.is_admin() or private.bdv_my_room() is not null or
      (select count(*) from private.bdv_eligible() e where e.id=any(invited) and not e.busy) <> seat_count
      then raise exception 'roster_changed'; end if;

    insert into private.bdv_rooms(manager,capacity,arena_seed)
      values(actor,seat_count,floor(1 + random() * 2000000000)::int) returning * into r;

    insert into private.bdv_seats(room_id,seat,user_id,display_name,ready)
      select r.id, idx-1, p.id, coalesce(nullif(p.display_name,''),p.username), p.id=actor
      from unnest(invited) with ordinality as picked(uid,idx)
      join public.profiles p on p.id=picked.uid;
  else
    select * into r from private.bdv_rooms where id=private.bdv_my_room() for update;
    if not found then return jsonb_build_object('admin',admin); end if;
    if op<>'sync' and op<>'finish' and (table_id is distinct from r.id or (op<>'ready' and expected is distinct from r.rev))
      then raise exception 'stale'; end if;
  end if;

  select * into mine from private.bdv_seats where room_id=r.id and user_id=actor;
  can_manage := admin and r.manager=actor;
  if mine.seat is null and not can_manage then return jsonb_build_object('admin',admin); end if;

  if op='leave' then
    perform private.bdv_depart(actor);
    return jsonb_build_object('admin',admin);
  elsif op='ready' then
    if mine.seat is null or r.phase<>'waiting' then raise exception 'wrong_phase'; end if;
    if mine.ready then changed := false;
    else update private.bdv_seats set ready=true where room_id=r.id and user_id=actor; end if;
  elsif op='start' then
    if not can_manage or r.phase='playing' then raise exception 'host_only'; end if;
    select count(*) into seat_count from private.bdv_seats where room_id=r.id;
    if seat_count < 2 then raise exception 'need_players'; end if;
    if r.phase='waiting' and exists(
      select 1 from private.bdv_seats where room_id=r.id and not ready
    ) then raise exception 'not_ready'; end if;
    if r.phase='finished' and exists(
      select 1 from private.bdv_seats where room_id=r.id and user_id is null
    ) then raise exception 'need_players'; end if;

    update private.bdv_seats set score=0,caught=0,left_at=null where room_id=r.id;
    r.phase := 'playing';
    r.round_no := r.round_no + 1;
    r.arena_seed := floor(1 + random() * 2000000000)::int;
    r.started_at := clock_timestamp();
    r.places := '{}';
    r.tied := false;
  elsif op='finish' then
    if table_id is distinct from r.id then raise exception 'stale'; end if;
    if r.phase='finished' then
      changed := false;
    elsif r.phase<>'playing' then
      raise exception 'wrong_phase';
    else
      if jsonb_typeof(results) is distinct from 'array' then raise exception 'bad_results'; end if;
      select count(*) into seat_count from private.bdv_seats where room_id=r.id;
      if jsonb_array_length(results) <> seat_count then raise exception 'bad_results'; end if;

      for item in select value from jsonb_array_elements(results) loop
        s_seat := (item->>'seat')::int;
        s_score := (item->>'score')::int;
        s_caught := (item->>'caught')::int;
        if s_seat is null or s_seat = any(seen_seats)
          or s_score is null or s_score not between 0 and 2000
          or s_caught is null or s_caught not between 0 and 100
          or not exists(select 1 from private.bdv_seats where room_id=r.id and seat=s_seat)
          then raise exception 'bad_results'; end if;
        seen_seats := array_append(seen_seats,s_seat);
        update private.bdv_seats set score=s_score,caught=s_caught
          where room_id=r.id and seat=s_seat;
      end loop;

      select max(score) into top_score from private.bdv_seats where room_id=r.id;
      select array_agg(seat order by score desc, caught desc, seat asc)
        into r.places from private.bdv_seats where room_id=r.id;
      r.tied := (select count(*) from private.bdv_seats where room_id=r.id and score=top_score) > 1;
      r.phase := 'finished';
    end if;
  elsif op='sync' then
    changed := false;
  elsif op is null or op<>'create' then
    raise exception 'unknown_op';
  end if;

  if changed then
    r.rev := r.rev + 1;
    update private.bdv_rooms set
      rev=r.rev,phase=r.phase,capacity=r.capacity,round_no=r.round_no,
      arena_seed=r.arena_seed,started_at=r.started_at,places=r.places,tied=r.tied
      where id=r.id;
    insert into public.bdv_signal(id,revision,phase) values(r.id,r.rev,r.phase)
      on conflict(id) do update set revision=excluded.revision,phase=excluded.phase;
  end if;

  select case
    when exists(select 1 from public.profiles where id=r.manager and is_active) then r.manager
    else (select user_id from private.bdv_seats where room_id=r.id and user_id is not null order by seat limit 1)
  end into host_uid;

  select jsonb_build_object(
    'id',r.id,'capacity',r.capacity,'revision',r.rev,'admin',admin,'manage',can_manage,
    'isHost',actor=host_uid,'me',mine.seat,'phase',r.phase,'round',r.round_no,
    'arenaSeed',r.arena_seed,'places',r.places,'tied',r.tied,
    'startedAtMs',case when r.started_at is not null then floor(extract(epoch from r.started_at)*1000) else null end,
    'serverNowMs',floor(extract(epoch from clock_timestamp())*1000),
    'players',(
      select coalesce(jsonb_agg(jsonb_build_object(
        'seat',t.seat,
        'name',coalesce(nullif(p.display_name,''),p.username,t.display_name,'Người chơi '||(t.seat+1)),
        'ready',t.ready,
        'left',t.left_at is not null or t.user_id is null,
        'score',t.score,
        'caught',t.caught
      ) order by t.seat),'[]'::jsonb)
      from private.bdv_seats t
      left join public.profiles p on p.id=t.user_id
      where t.room_id=r.id
    )
  ) into result;
  return result;
end $$;

create or replace function public.bdv_table(
  op text default 'sync',
  table_id uuid default null,
  expected int default null,
  results jsonb default null,
  settings jsonb default null
) returns jsonb
language sql security invoker set search_path='' as $$
  select private.bdv_table(op,table_id,expected,results,settings);
$$;

revoke all on function public.bdv_table(text,uuid,int,jsonb,jsonb),
  private.bdv_table(text,uuid,int,jsonb,jsonb) from public,anon;
grant execute on function public.bdv_table(text,uuid,int,jsonb,jsonb),
  private.bdv_table(text,uuid,int,jsonb,jsonb) to authenticated;

create or replace function public.fun_game_menu() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'admin',private.is_admin(),
    'xe_tang',private.can_play_xt(),
    'has_table',private.xt_my_room() is not null,
    'bong_nay',private.can_play_bn(),
    'has_bn_table',private.bn_my_room() is not null,
    'me_cung',private.can_play_mc(),
    'has_mc_table',private.mc_my_room() is not null,
    'lau_dai',private.can_play_ld(),
    'has_ld_table',private.ld_my_room() is not null,
    'bat_dong_vat',private.can_play_bdv(),
    'has_bdv_table',private.bdv_my_room() is not null
  );
$$;
revoke all on function public.fun_game_menu() from public,anon;
grant execute on function public.fun_game_menu() to authenticated;

notify pgrst, 'reload schema';
