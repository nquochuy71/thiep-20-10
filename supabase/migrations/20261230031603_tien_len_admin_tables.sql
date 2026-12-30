-- Preserve existing deals. New tables use an admin-selected roster, never a join code.
alter table private.tl_rooms
  add column manager uuid unique references public.profiles(id) on delete cascade,
  add column seconds int not null default 60 check(seconds between 10 and 300),
  add column fill_bots boolean not null default true,
  add column penalize boolean not null default false,
  add column tease boolean not null default true,
  add column events jsonb not null default '[]';
update private.tl_rooms set seconds=40 where phase='playing';
alter table private.tl_seats add column ready boolean not null default false,
  add column penalty int not null default 0;

create or replace function private.tl_my_room() returns uuid language sql stable security definer set search_path='' as $$
  select coalesce((select room_id from private.tl_seats where user_id=auth.uid()),
                  (select id from private.tl_rooms where manager=auth.uid()));
$$;


-- A departing player cannot stall a game. Revoking access uses the same path.
create or replace function private.tl_depart(actor uuid) returns void language plpgsql security definer set search_path='' as $$
declare
  r private.tl_rooms;
  departing int;
  remaining int;
begin
  delete from private.tl_rooms where manager=actor;
  if found then return; end if;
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


create function private.tl_eligible() returns table(id uuid,name text,busy boolean)
language sql stable security definer set search_path='' as $$
  select p.id,coalesce(nullif(p.display_name,''),p.username),
    exists(select from private.tl_seats s where s.user_id=p.id)
      or exists(select from private.tl_rooms r where r.manager=p.id)
  from public.profiles p join public.games g on g.code='tien_len' and g.status='active'
    left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
  where p.is_active and (p.role='admin' or u.can_access);
$$;
revoke all on function private.tl_eligible() from public,anon,authenticated;

create function private.tl_table(op text,table_id uuid,expected int,cards int[],settings jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  admin boolean := private.is_admin();
  r private.tl_rooms;
  mine private.tl_seats;
  current_seat private.tl_seats;
  deck int[]; chosen int[];
  who text; next_seat int;
  changed boolean := true;
  expired boolean;
  invited uuid[];
  can_manage boolean;
  seats int;
  pigs int;
  first_card int;
  result jsonb;
begin
  if actor is null or not private.can_play_tl() then raise exception 'forbidden'; end if;
  if op='directory' then
    if not admin then raise exception 'admin_only'; end if;
    return (select jsonb_agg(to_jsonb(p) order by p.id=actor desc,p.name,p.id) from private.tl_eligible() p);
  elsif op='create' then
    if not admin then raise exception 'admin_only'; end if;
    invited := array(select jsonb_array_elements_text(settings->'players')::uuid);
    seats := cardinality(invited);
    r.capacity := (settings->>'capacity')::int;
    r.seconds := coalesce((settings->>'seconds')::int,60);
    r.fill_bots := coalesce((settings->>'fill_bots')::boolean,true);
    if r.capacity is null or r.capacity not in (4,5) or seats not between 1 and r.capacity
      or (not r.fill_bots and seats<2) or r.seconds not between 10 and 300
      then raise exception 'bad_settings'; end if;
    -- Concurrent admins cannot reserve the same player, even as observer.
    perform 1 from public.profiles where id=any(invited) or id=actor order by id for update;
    if not private.is_admin() or private.tl_my_room() is not null or
      (select count(*) from private.tl_eligible() e where e.id=any(invited) and not e.busy)<>seats
      then raise exception 'roster_changed'; end if;
    insert into private.tl_rooms(manager,capacity,seconds,fill_bots,penalize,tease,host)
      values(actor,r.capacity,r.seconds,r.fill_bots,coalesce((settings->>'penalize')::boolean,false),
        coalesce((settings->>'tease')::boolean,true),coalesce(array_position(invited,actor)-1,-1)) returning * into r;
    insert into private.tl_seats(room_id,seat,user_id,ready)
      select r.id,i-1,x,x=actor from unnest(invited) with ordinality as p(x,i);
  else
    select * into r from private.tl_rooms where id=private.tl_my_room() for update;
    if not found then return jsonb_build_object('admin',admin); end if;
    if op<>'sync' and (table_id is distinct from r.id or (op<>'ready' and expected is distinct from r.rev))
      then raise exception 'stale'; end if;
  end if;
  select * into mine from private.tl_seats where room_id=r.id and user_id=actor;
  can_manage := case when r.manager is null then coalesce(mine.seat=r.host,false)
                     else admin and r.manager=actor end;
  if mine.seat is null and not can_manage then return jsonb_build_object('admin',admin); end if;
  expired := r.phase='playing' and clock_timestamp()>=r.deadline;
  if op='leave' then
    perform private.tl_depart(actor);
    return jsonb_build_object('admin',admin);
  elsif op='ready' then
    if mine.seat is null or r.phase<>'waiting' then raise exception 'wrong_turn'; end if;
    if mine.ready then changed := false;
    else update private.tl_seats set ready=true where user_id=actor; end if;
  elsif op='start' then
    if not can_manage or r.phase='playing' then raise exception 'host_only'; end if;
    select count(*) into seats from private.tl_seats where room_id=r.id;
    if seats=0 or (not r.fill_bots and seats<2) then raise exception 'need_players'; end if;
    if r.phase='waiting' and r.manager is not null and exists(
      select from private.tl_seats where room_id=r.id and not ready
    ) then raise exception 'not_ready'; end if;
    if r.fill_bots then
      insert into private.tl_seats(room_id,seat)
        select r.id,i from generate_series(0,r.capacity-1) i on conflict do nothing;
      seats := r.capacity;
    end if;
    select array_agg(i order by extensions.gen_random_bytes(16)) into deck from generate_series(0,r.capacity*13-1) i;
    -- For short tables, keep 3 spades in play on the first deal. Each seat gets 13.
    if r.round_no=0 and array_position(deck,0)>seats*13 then
      select i into first_card from generate_series(1,seats*13) i order by extensions.gen_random_bytes(16) limit 1;
      deck[first_card] := 0;
    end if;
    with numbered as (select seat,row_number() over(order by seat)::int as pos from private.tl_seats where room_id=r.id)
    update private.tl_seats s set penalty=0, hand=array(
      select x from unnest(deck[(n.pos*13-12):(n.pos*13)]) x order by x
    ) from numbered n where s.room_id=r.id and s.seat=n.seat;
    r.events := '[]';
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
    r.leader := null;
    r.pile := '{}';
    r.passed := '{}';
    r.places := '{}';
  elsif op in ('play','pass') or (op='sync' and expired) then
    if r.phase<>'playing' or (op<>'sync' and r.turn is distinct from mine.seat) then raise exception 'wrong_turn'; end if;
    select * into current_seat from private.tl_seats where room_id=r.id and seat=r.turn;
    select coalesce((select coalesce(nullif(p.display_name,''),p.username)
      from public.profiles p where p.id=current_seat.user_id),'Máy '||(r.turn+1)) into who;
    if expired then
      if current_seat.user_id is null then
        chosen := private.tl_hint(current_seat.hand,r.pile,r.opening,r.capacity);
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
      if not private.tl_valid(chosen,r.pile,r.opening,r.capacity) or not chosen <@ current_seat.hand
        then raise exception 'invalid_cards'; end if;
      if r.tease and cardinality(r.pile)<=3 and r.pile[1]>=12*r.capacity and chosen[1]<12*r.capacity then
        r.events := r.events || jsonb_build_object('kind','cut','seat',r.leader,'by',r.turn,'n',cardinality(r.pile));
      end if;
      update private.tl_seats set hand=array(select x from unnest(hand) x where not x=any(chosen) order by x)
        where room_id=r.id and seat=r.turn returning hand into current_seat.hand;
      r.pile := array(select x from unnest(chosen) x order by x);
      r.opening := false;
      r.leader := r.turn;
      r.note := who||' đánh '||cardinality(chosen)||' lá';
      if cardinality(current_seat.hand)=0 then
        r.places := array_append(r.places,r.turn);
        r.note := who||' về hạng '||cardinality(r.places);
        if r.penalize and r.pile[1]>=12*r.capacity then
          pigs := cardinality(r.pile);
          update private.tl_seats set penalty=pigs where room_id=r.id and seat=r.turn;
          r.events := r.events || jsonb_build_object('kind','last','seat',r.turn,'n',pigs);
        end if;
        if cardinality(r.places)=(select count(*)-1 from private.tl_seats where room_id=r.id) then
          select seat into next_seat from private.tl_seats where room_id=r.id and not seat=any(r.places);
          r.places := array_append(r.places,next_seat);
          if r.penalize then
            select count(*) into pigs from private.tl_seats s,unnest(s.hand) x
              where s.room_id=r.id and s.seat=next_seat and x>=12*r.capacity;
            if pigs>0 then
              update private.tl_seats set penalty=pigs where room_id=r.id and seat=next_seat;
              r.events := r.events || jsonb_build_object('kind','stuck','seat',next_seat,'n',pigs);
            end if;
          end if;
          r.phase := 'finished';
          r.turn := null;
          r.deadline := null;
        end if;
      end if;
    end if;
    if r.phase='playing' then
      select seat into next_seat from private.tl_seats where room_id=r.id and seat<>r.leader
        and not seat=any(r.passed) and not seat=any(r.places)
        order by (seat-r.turn+r.capacity)%r.capacity limit 1;
      if next_seat is null then
        -- If the leader went out, the next live seat inherits the lead.
        select seat into next_seat from private.tl_seats where room_id=r.id and not seat=any(r.places)
          order by (seat-r.leader+r.capacity)%r.capacity limit 1;
        r.leader := null;
        r.passed := '{}';
        r.pile := '{}';
      end if;
      r.turn := next_seat;
    end if;
  elsif op='sync' then
    changed := false;
  elsif op is null or op<>'create' then
    raise exception 'unknown_op';
  end if;

  if changed then
    if r.phase='playing' then
      select clock_timestamp()+case when user_id is null then interval '1.4 seconds' else make_interval(secs=>r.seconds) end
        into r.deadline from private.tl_seats where room_id=r.id and seat=r.turn;
    end if;
    r.rev := r.rev+1;
    update private.tl_rooms set rev=r.rev,events=r.events,phase=r.phase,host=r.host,round_no=r.round_no,
      turn=r.turn,leader=r.leader,deadline=r.deadline,opening=r.opening,pile=r.pile,
      passed=r.passed,places=r.places,note=r.note where id=r.id;
    insert into public.tl_signal values (r.id,r.rev) on conflict (id) do update set revision=excluded.revision;
  end if;

  select jsonb_build_object(
    'id',r.id,'capacity',r.capacity,'revision',r.rev,'manage',can_manage,'managed',r.manager is not null,
    'admin',admin,'host',r.host,'me',mine.seat,'phase',r.phase,'seconds',r.seconds,'fill_bots',r.fill_bots,
    'penalize',r.penalize,'tease',r.tease,'events',r.events,
    'round',r.round_no,'turn',r.turn,'leader',r.leader,'passed',r.passed,'places',r.places,
    'pile',r.pile,'opening',r.opening,'note',r.note,
    'ms',ceil(extract(epoch from (r.deadline-clock_timestamp()))*1000),
    'hand',coalesce(s.hand,'{}'),'hint',case when r.turn=mine.seat then private.tl_hint(s.hand,r.pile,r.opening,r.capacity) end,
    'players',(select jsonb_agg(jsonb_build_object('seat',t.seat,'count',cardinality(t.hand),
      'bot',t.user_id is null,'ready',t.ready,'penalty',t.penalty,
      'name',coalesce(nullif(p.display_name,''),p.username,'Máy '||(t.seat+1))) order by t.seat)
      from private.tl_seats t left join public.profiles p on t.user_id=p.id where t.room_id=r.id)
  ) into result from (values (actor)) client(uid)
    left join private.tl_seats s on s.user_id=client.uid and s.room_id=r.id;
  return result;
end $$;

create function public.tl_table(op text default 'sync',table_id uuid default null,
  expected int default null,cards int[] default null,settings jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$
  select private.tl_table(op,table_id,expected,cards,settings);
$$;
revoke all on function public.tl_table(text,uuid,int,int[],jsonb),private.tl_table(text,uuid,int,int[],jsonb) from public,anon;
grant execute on function public.tl_table(text,uuid,int,int[],jsonb),private.tl_table(text,uuid,int,int[],jsonb) to authenticated;

-- Old pages can finish legacy games, but cannot create or join tables by code.
create or replace function private.tl_play(op text,room_code text,expected int,cards int[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  r private.tl_rooms;
  result jsonb;
begin
  if op is null or op not in ('sync','play','pass','leave','start','bots') then raise exception 'unavailable'; end if;
  select * into r from private.tl_rooms where id=private.tl_my_room() and manager is null for update;
  if not found then return null; end if;
  if op<>'sync' and room_code is distinct from r.code then raise exception 'stale'; end if;
  result := private.tl_table(case when op='bots' then 'start' else op end,r.id,expected,cards,null);
  if result ? 'id' then return result||jsonb_build_object('code',r.code); end if;
  return null;
end $$;

create or replace function public.tet_game_menu() returns jsonb language sql security invoker set search_path='' as $$
  select public.lucky_wheel('menu') || jsonb_build_object('bau',private.can_play_bau(),'draw',private.can_draw_lixi(),
    'tien_len',private.can_play_tl(),'has_table',private.tl_my_room() is not null);
$$;
