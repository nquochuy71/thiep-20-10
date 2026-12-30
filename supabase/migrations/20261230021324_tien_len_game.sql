-- Four seats per table. The game trigger seeds account permissions.
insert into public.games (code,name,subtitle,description,icon,theme_color,route_path,status,sort_order)
values ('tien_len','Tiến lên miền Nam','4 người · 52 lá','Tạo bàn riêng cùng bạn bè hoặc chơi với máy.',
        'spade','#0b6659','/tien-len','active',5);

create function private.can_play_tl() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p join public.games g on g.code='tien_len' and g.status='active'
    left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
    where p.id=auth.uid() and p.is_active and (p.role='admin' or u.can_access));
$$;
revoke all on function private.can_play_tl from public,anon;
grant execute on function private.can_play_tl to authenticated;

create or replace function private.thiep_check_active_profile()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid := auth.uid();
  v_profile jsonb;
begin
  select jsonb_build_object('id',id,'role',role,'is_active',true,
    'can_clock',can_clock,'can_tet',can_tet,'can_wheel',can_wheel,'can_loto',private.can_access_loto(),'can_bau',private.can_play_bau(),
    'can_draw',private.can_draw_lixi(),'can_tien_len',private.can_play_tl())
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
    access_ok := (settings->>'can_access')::boolean;
    perform private.admin_set_user_game_permission(target,'loto_60',access_ok,
      access_ok and (settings->>'can_pick_ticket')::boolean,1::smallint);
    update public.user_game_permissions set can_send_reactions=(settings->>'can_send_reactions')::boolean,
      can_change_mark_mode=(settings->>'can_change_mark_mode')::boolean
      where user_id=target and game_id=(select id from public.games where code='loto_60');
  else raise exception 'invalid'; end if;
end $$;

create or replace function public.tet_game_menu() returns jsonb language sql security invoker set search_path='' as $$
  select public.lucky_wheel('menu') || jsonb_build_object('bau',private.can_play_bau(),'draw',private.can_draw_lixi(),'tien_len',private.can_play_tl());
$$;
revoke all on function public.tet_game_menu from public,anon;
grant execute on function public.tet_game_menu to authenticated;

-- The only replicated data is a version number and an unrelated random ID.
create table private.tl_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default upper(encode(extensions.gen_random_bytes(4),'hex')),
  rev int not null default 0,
  phase text not null default 'waiting' check(phase in ('waiting','playing','finished')),
  host int not null default 0,
  round_no int not null default 0,
  turn int, leader int, deadline timestamptz,
  opening boolean not null default false,
  pile int[] not null default '{}',
  passed int[] not null default '{}',
  places int[] not null default '{}',
  note text not null default ''
);
create table private.tl_seats (
  room_id uuid not null references private.tl_rooms on delete cascade,
  seat int not null check(seat between 0 and 3),
  user_id uuid unique references public.profiles on delete set null,
  hand int[] not null default '{}',
  primary key(room_id,seat)
);
create table public.tl_signal (
  id uuid primary key references private.tl_rooms on delete cascade,
  revision int not null
);
alter table private.tl_rooms enable row level security;
alter table private.tl_seats enable row level security;
alter table public.tl_signal enable row level security;
revoke all on private.tl_rooms,private.tl_seats,public.tl_signal from public,anon,authenticated;
grant select on public.tl_signal to authenticated;
create function private.tl_my_room() returns uuid language sql stable security definer set search_path='' as $$
  select room_id from private.tl_seats where user_id=auth.uid();
$$;
revoke all on function private.tl_my_room() from public,anon;
grant execute on function private.tl_my_room() to authenticated;
create policy tl_members on public.tl_signal for select to authenticated
  using (id=(select private.tl_my_room()));
alter publication supabase_realtime add table public.tl_signal;

-- Card = rank * 4 + suit. 0 = 3 spades, 51 = 2 hearts.
create function private.tl_kind(cards int[]) returns text
language plpgsql immutable set search_path='' as $$
declare
  n int := cardinality(cards);
  lo int; hi int; ranks int; distinct_cards int;
begin
  if n is null or n not between 1 and 13 or array_ndims(cards)<>1 then return null; end if;
  select min(x),max(x),count(distinct x/4),count(distinct x)
    into lo,hi,ranks,distinct_cards from unnest(cards) x;
  if distinct_cards<>n or lo<0 or hi>51 then return null; end if;
  if ranks=1 then return (array['single','pair','triple','quad'])[n]; end if;
  if hi>=48 or hi/4-lo/4+1<>ranks or ranks<3 then return null; end if;
  if n=ranks then return 'straight'; end if;
  if n=2*ranks and not exists(select from unnest(cards) x group by x/4 having count(*)<>2)
    then return 'run'; end if;
  return null;
end $$;

create function private.tl_valid(cards int[], pile int[], opening boolean) returns boolean
language plpgsql immutable set search_path='' as $$
declare
  kind text := private.tl_kind(cards);
  other text;
  high int;
begin
  if kind is null or (opening and not 0=any(cards)) then return false; end if;
  if cardinality(pile)=0 then return true; end if;
  other := private.tl_kind(pile);
  select max(x) into high from unnest(pile) x;
  if kind=other and cardinality(cards)=cardinality(pile) then
    return (select max(x)>high from unnest(cards) x);
  end if;
  if kind='run' and cardinality(cards)=6 then return other='single' and high>=48; end if;
  if kind='quad' or (kind='run' and cardinality(cards)>=8) then
    return (other in ('single','pair') and high>=48)
      or (other='run' and cardinality(pile)=6) or (kind='run' and other='quad');
  end if;
  return false;
end $$;

-- Build minimal groups from a sorted hand, varying the last suit for close calls.
-- Hints and computer seats use only their own cards and the public pile.
create function private.tl_hint(hand int[], pile int[], opening boolean) returns int[]
language plpgsql immutable set search_path='' as $$
declare
  buckets jsonb;
  bucket int[]; prefix int[]; candidate int[]; best int[];
  first_rank int; last_rank int; width int; k int; cost int; best_cost int;
begin
  if private.tl_valid(hand,pile,opening) then return hand; end if;
  select jsonb_object_agg(rank,grouped) into buckets from
    (select x/4 as rank,array_agg(x order by x) grouped from unnest(hand) x group by x/4) g;
  for first_rank in 0..12 loop
    if not buckets ? first_rank::text then continue; end if;
    for width in 1..4 loop
      prefix := '{}';
      for last_rank in first_rank..12 loop
        exit when last_rank<>first_rank and (width>2 or last_rank=12);
        bucket := array(select jsonb_array_elements_text(buckets->last_rank::text)::int);
        exit when cardinality(bucket)<width;
        if last_rank<>first_rank+1 then
          for k in width..cardinality(bucket) loop
            candidate := prefix || bucket[1:width-1] || bucket[k];
            if private.tl_valid(candidate,pile,opening) then
              -- Lead low, favor long combinations. Save bombs when following.
              cost := case when cardinality(pile)=0 then first_rank*4-cardinality(candidate)*6
                when cardinality(pile)=cardinality(candidate) then 0 else 100 end;
              cost := cost + bucket[k];
              if best_cost is null or cost<best_cost then
                best := candidate;
                best_cost := cost;
              end if;
              exit;
            end if;
          end loop;
        end if;
        prefix := prefix || bucket[1:width];
      end loop;
    end loop;
  end loop;
  return best;
end $$;
revoke all on function private.tl_kind(int[]),private.tl_valid(int[],int[],boolean),
  private.tl_hint(int[],int[],boolean) from public,anon,authenticated;

-- A departing player cannot stall a game. Revoking access uses the same path.
create function private.tl_depart(actor uuid) returns void language plpgsql security definer set search_path='' as $$
declare
  r private.tl_rooms;
  departing int;
  remaining int;
begin
  select * into r from private.tl_rooms where id=(select room_id from private.tl_seats where user_id=actor) for update;
  if not found then return; end if;
  select seat into departing from private.tl_seats where room_id=r.id and user_id=actor;
  if not found then return; end if;
  if r.phase='waiting' then
    delete from private.tl_seats where user_id=actor;
  else
    update private.tl_seats set user_id=null where user_id=actor;
    if departing=r.turn then r.deadline := clock_timestamp()+interval '1 second'; end if;
  end if;
  select min(seat) into remaining from private.tl_seats where room_id=r.id and user_id is not null;
  if remaining is null then
    delete from private.tl_rooms where id=r.id;
  else
    update private.tl_rooms set rev=r.rev+1,deadline=r.deadline,
      host=case when departing=r.host then remaining else r.host end where id=r.id;
    update public.tl_signal set revision=r.rev+1 where id=r.id;
  end if;
end $$;

create function private.tl_withdraw() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='profiles' then
    perform private.tl_depart(old.id);
  elsif exists(select from public.games where id=old.game_id and code='tien_len') then
    perform private.tl_depart(old.user_id);
  end if;
  return old;
end $$;
revoke all on function private.tl_depart(uuid),private.tl_withdraw() from public,anon,authenticated;
create trigger tl_profile_off after update of is_active on public.profiles
  for each row when (old.is_active and not new.is_active) execute function private.tl_withdraw();
create trigger tl_profile_delete before delete on public.profiles
  for each row execute function private.tl_withdraw();
create trigger tl_permission_off after update of can_access on public.user_game_permissions
  for each row when (old.can_access and not new.can_access) execute function private.tl_withdraw();
create trigger tl_permission_delete after delete on public.user_game_permissions
  for each row when (old.can_access) execute function private.tl_withdraw();

-- Serialize actions per room, including simultaneous taps and client-driven timer ticks.
create function private.tl_play(op text, room_code text, expected int, cards int[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  r private.tl_rooms;
  mine private.tl_seats;
  current_seat private.tl_seats;
  deck int[]; chosen int[];
  who text; next_seat int;
  changed boolean := true;
  expired boolean;
  human_count int;
  result jsonb;
begin
  if actor is null or not private.can_play_tl() then raise exception 'forbidden'; end if;
  if op in ('create','join','practice') then
    perform 1 from public.profiles where id=actor for update;
    if private.tl_my_room() is not null then raise exception 'already_seated'; end if;
    if op='join' then
      select * into r from private.tl_rooms where code=upper(trim(room_code)) for update;
      if not found or r.phase<>'waiting' then raise exception 'unavailable'; end if;
    else
      insert into private.tl_rooms default values returning * into r;
    end if;
    select i into next_seat from generate_series(0,3) i where not exists
      (select from private.tl_seats where room_id=r.id and seat=i) order by i limit 1;
    if next_seat is null then raise exception 'full'; end if;
    insert into private.tl_seats(room_id,seat,user_id) values (r.id,next_seat,actor) returning * into mine;
    if op='practice' then op := 'bots'; end if;
  else
    select * into r from private.tl_rooms where id=private.tl_my_room() for update;
    if not found then return null; end if;
    select * into mine from private.tl_seats where room_id=r.id and user_id=actor;
    if not found then return null; end if;
    if op<>'sync' and (room_code is distinct from r.code or expected is distinct from r.rev)
      then raise exception 'stale'; end if;
  end if;

  expired := r.phase='playing' and clock_timestamp()>=r.deadline;
  if op='leave' then
    perform private.tl_depart(actor);
    return null;
  elsif op in ('start','bots','wait') then
    if mine.seat<>r.host or r.phase='playing' then raise exception 'host_only'; end if;
    if op='wait' then
      delete from private.tl_seats where room_id=r.id and user_id is null;
      update private.tl_seats set hand='{}' where room_id=r.id;
      r.phase := 'waiting';
      r.round_no := 0;
      r.note := '';
    else
      select count(*) into human_count from private.tl_seats where room_id=r.id and user_id is not null;
      if op='start' and human_count<>4 then raise exception 'need_four'; end if;
      insert into private.tl_seats(room_id,seat)
        select r.id,i from generate_series(0,3) i on conflict do nothing;
      select array_agg(i order by extensions.gen_random_bytes(16)) into deck from generate_series(0,51) i;
      update private.tl_seats s set hand=array(
        select x from unnest(deck[(s.seat*13+1):(s.seat*13+13)]) x order by x
      ) where room_id=r.id;
      r.phase := 'playing';
      r.round_no := r.round_no+1;
      r.opening := r.round_no=1;
      if r.opening then
        select seat into r.turn from private.tl_seats where room_id=r.id and 0=any(hand);
        r.note := 'Mở ván bằng 3♠';
      else
        r.turn := r.places[1];
        r.note := 'Người thắng ván trước đi đầu';
      end if;
    end if;
    r.leader := null;
    r.pile := '{}';
    r.passed := '{}';
    r.places := '{}';
  elsif op in ('play','pass') or (op='sync' and expired) then
    if r.phase<>'playing' or (op<>'sync' and r.turn<>mine.seat) then raise exception 'wrong_turn'; end if;
    select * into current_seat from private.tl_seats where room_id=r.id and seat=r.turn;
    select coalesce((select coalesce(nullif(p.display_name,''),p.username)
      from public.profiles p where p.id=current_seat.user_id),'Máy '||(r.turn+1)) into who;
    if expired then
      if current_seat.user_id is null then
        chosen := private.tl_hint(current_seat.hand,r.pile,r.opening);
      elsif cardinality(r.pile)=0 then
        chosen := current_seat.hand[1:1];
      end if;
      op := case when chosen is null then 'pass' else 'play' end;
    else
      chosen := cards;
    end if;
    if op='pass' then
      if cardinality(r.pile)=0 then raise exception 'cannot_pass'; end if;
      r.passed := array_append(r.passed,r.turn);
      r.note := who||' bỏ lượt';
    else
      if not private.tl_valid(chosen,r.pile,r.opening) or not chosen <@ current_seat.hand
        then raise exception 'invalid_cards'; end if;
      update private.tl_seats set hand=array(select x from unnest(hand) x where not x=any(chosen) order by x)
        where room_id=r.id and seat=r.turn returning hand into current_seat.hand;
      r.pile := array(select x from unnest(chosen) x order by x);
      r.opening := false;
      r.leader := r.turn;
      r.note := who||' đánh '||cardinality(chosen)||' lá';
      if cardinality(current_seat.hand)=0 then
        r.places := array_append(r.places,r.turn);
        r.note := who||' về hạng '||cardinality(r.places);
        if cardinality(r.places)=3 then
          select seat into next_seat from private.tl_seats where room_id=r.id and not seat=any(r.places);
          r.places := array_append(r.places,next_seat);
          r.phase := 'finished';
          r.turn := null;
          r.deadline := null;
        end if;
      end if;
    end if;
    if r.phase='playing' then
      select seat into next_seat from private.tl_seats where room_id=r.id and seat<>r.leader
        and not seat=any(r.passed) and not seat=any(r.places)
        order by (seat-r.turn+4)%4 limit 1;
      if next_seat is null then
        -- If the leader went out, the next live seat inherits the lead.
        select seat into next_seat from private.tl_seats where room_id=r.id and not seat=any(r.places)
          order by (seat-r.leader+4)%4 limit 1;
        r.leader := null;
        r.passed := '{}';
        r.pile := '{}';
      end if;
      r.turn := next_seat;
    end if;
  elsif op='sync' then
    changed := false;
  elsif op is null or op not in ('create','join') then
    raise exception 'unknown_op';
  end if;

  if changed then
    if r.phase='playing' then
      select clock_timestamp()+case when user_id is null then interval '1.4 seconds' else interval '40 seconds' end
        into r.deadline from private.tl_seats where room_id=r.id and seat=r.turn;
    end if;
    r.rev := r.rev+1;
    update private.tl_rooms set rev=r.rev,phase=r.phase,host=r.host,round_no=r.round_no,
      turn=r.turn,leader=r.leader,deadline=r.deadline,opening=r.opening,pile=r.pile,
      passed=r.passed,places=r.places,note=r.note where id=r.id;
    insert into public.tl_signal values (r.id,r.rev) on conflict (id) do update set revision=excluded.revision;
  end if;

  select jsonb_build_object(
    'id',r.id,'code',r.code,'revision',r.rev,'host',r.host,'me',mine.seat,'phase',r.phase,
    'round',r.round_no,'turn',r.turn,'leader',r.leader,'passed',r.passed,'places',r.places,
    'pile',r.pile,'opening',r.opening,'note',r.note,
    'ms',ceil(extract(epoch from (r.deadline-clock_timestamp()))*1000),
    'hand',s.hand,'hint',case when r.turn=mine.seat then private.tl_hint(s.hand,r.pile,r.opening) end,
    'players',(select jsonb_agg(jsonb_build_object('seat',t.seat,'count',cardinality(t.hand),
      'bot',t.user_id is null,'name',coalesce(nullif(p.display_name,''),p.username,'Máy '||(t.seat+1))) order by t.seat)
      from private.tl_seats t left join public.profiles p on t.user_id=p.id where t.room_id=r.id)
  ) into result from private.tl_seats s where s.user_id=actor and s.room_id=r.id;
  return result;
end $$;

create function public.tl_play(op text default 'sync',room_code text default null,
  expected int default null,cards int[] default null)
returns jsonb language sql security invoker set search_path='' as $$
  select private.tl_play(op,room_code,expected,cards);
$$;
revoke all on function public.tl_play(text,text,int,int[]),private.tl_play(text,text,int,int[])
  from public,anon;
grant execute on function public.tl_play(text,text,int,int[]),private.tl_play(text,text,int,int[])
  to authenticated;
