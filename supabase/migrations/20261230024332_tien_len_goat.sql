-- The deck size belongs to the room and cannot change on a rematch.
-- Existing rooms keep their original seat count and card IDs.
alter table private.tl_rooms add column capacity int not null default 4 check(capacity in (4,5));
alter table private.tl_seats drop constraint tl_seats_seat_check,
  add constraint tl_seats_seat_check check(seat between 0 and 4);
update public.games set subtitle='4 hoặc 5 người · 52 hoặc 65 lá',
  description='Chơi Tiến lên cổ điển hoặc thêm chất Dê cho bàn 5 người.'
  where code='tien_len';

-- Card ID = rank * suits + suit, with Goat above hearts. IDs start at 3 spades.
create function private.tl_kind(cards int[], suits int) returns text
language plpgsql immutable set search_path='' as $$
declare
  n int := cardinality(cards);
  lo int; hi int; ranks int; distinct_cards int;
begin
  if suits is null or suits not in (4,5) or n is null or n not between 1 and 13 or array_ndims(cards)<>1 then return null; end if;
  select min(x),max(x),count(distinct x/suits),count(distinct x)
    into lo,hi,ranks,distinct_cards from unnest(cards) x;
  if distinct_cards<>n or lo<0 or hi>=13*suits then return null; end if;
  if ranks=1 then return (array['single','pair','triple','quad','quint'])[n]; end if;
  if hi>=12*suits or hi/suits-lo/suits+1<>ranks or ranks<3 then return null; end if;
  if n=ranks then return 'straight'; end if;
  if n=2*ranks and not exists(select from unnest(cards) x group by x/suits having count(*)<>2)
    then return 'run'; end if;
  return null;
end $$;

create function private.tl_valid(cards int[], pile int[], opening boolean, suits int) returns boolean
language plpgsql immutable set search_path='' as $$
declare
  kind text := private.tl_kind(cards,suits);
  other text;
  high int;
begin
  if kind is null or (opening and not 0=any(cards)) then return false; end if;
  if cardinality(pile)=0 then return true; end if;
  other := private.tl_kind(pile,suits);
  select max(x) into high from unnest(pile) x;
  if kind=other and cardinality(cards)=cardinality(pile) then
    return (select max(x)>high from unnest(cards) x);
  end if;
  if kind='quint' then
    return other in ('run','quad') or (other in ('single','pair','triple') and high>=12*suits);
  end if;
  if kind='run' and cardinality(cards)=6 then return other='single' and high>=12*suits; end if;
  if kind='quad' or (kind='run' and cardinality(cards)>=8) then
    return (other in ('single','pair') and high>=12*suits)
      or (other='run' and cardinality(pile)=6) or (kind='run' and other='quad');
  end if;
  return false;
end $$;

-- Build minimal groups from a sorted hand, varying the last suit for close calls.
-- Hints and computer seats use only their own cards and the public pile.
create function private.tl_hint(hand int[], pile int[], opening boolean, suits int) returns int[]
language plpgsql immutable set search_path='' as $$
declare
  buckets jsonb;
  bucket int[]; prefix int[]; candidate int[]; best int[];
  first_rank int; last_rank int; width int; k int; cost int; best_cost int;
begin
  if private.tl_valid(hand,pile,opening,suits) then return hand; end if;
  select jsonb_object_agg(rank,grouped) into buckets from
    (select x/suits as rank,array_agg(x order by x) grouped from unnest(hand) x group by x/suits) g;
  for first_rank in 0..12 loop
    if not buckets ? first_rank::text then continue; end if;
    for width in 1..suits loop
      prefix := '{}';
      for last_rank in first_rank..12 loop
        exit when last_rank<>first_rank and (width>2 or last_rank=12);
        bucket := array(select jsonb_array_elements_text(buckets->last_rank::text)::int);
        exit when cardinality(bucket)<width;
        if last_rank<>first_rank+1 then
          for k in width..cardinality(bucket) loop
            candidate := prefix || bucket[1:width-1] || bucket[k];
            if private.tl_valid(candidate,pile,opening,suits) then
              -- Lead low, favor long combinations. Save bombs when following.
              cost := case when cardinality(pile)=0 then first_rank*suits-cardinality(candidate)*6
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
revoke all on function private.tl_kind(int[],int),private.tl_valid(int[],int[],boolean,int),
  private.tl_hint(int[],int[],boolean,int) from public,anon,authenticated;

-- Old private signatures are the classic four-seat rules.
create or replace function private.tl_kind(cards int[]) returns text
language sql immutable set search_path='' as $$
  select private.tl_kind(cards,4);
$$;
create or replace function private.tl_valid(cards int[],pile int[],opening boolean) returns boolean
language sql immutable set search_path='' as $$
  select private.tl_valid(cards,pile,opening,4);
$$;
create or replace function private.tl_hint(hand int[],pile int[],opening boolean) returns int[]
language sql immutable set search_path='' as $$
  select private.tl_hint(hand,pile,opening,4);
$$;

-- Serialize actions per room, including simultaneous taps and client-driven timer ticks.
create or replace function private.tl_play(op text, room_code text, expected int, cards int[])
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
  requested_size int := 4;
  result jsonb;
begin
  if actor is null or not private.can_play_tl() then raise exception 'forbidden'; end if;
  if op in ('create_goat','practice_goat') then
    requested_size := 5;
    op := case when op='create_goat' then 'create' else 'practice' end;
  end if;
  if op in ('create','join','practice') then
    perform 1 from public.profiles where id=actor for update;
    if private.tl_my_room() is not null then raise exception 'already_seated'; end if;
    if op='join' then
      select * into r from private.tl_rooms where code=upper(trim(room_code)) for update;
      if not found or r.phase<>'waiting' then raise exception 'unavailable'; end if;
    else
      insert into private.tl_rooms(capacity) values(requested_size) returning * into r;
    end if;
    select i into next_seat from generate_series(0,r.capacity-1) i where not exists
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
      if op='start' and human_count<>r.capacity then
        if r.capacity=5 then raise exception 'need_five'; end if;
        raise exception 'need_four';
      end if;
      insert into private.tl_seats(room_id,seat)
        select r.id,i from generate_series(0,r.capacity-1) i on conflict do nothing;
      select array_agg(i order by extensions.gen_random_bytes(16)) into deck from generate_series(0,r.capacity*13-1) i;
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
      update private.tl_seats set hand=array(select x from unnest(hand) x where not x=any(chosen) order by x)
        where room_id=r.id and seat=r.turn returning hand into current_seat.hand;
      r.pile := array(select x from unnest(chosen) x order by x);
      r.opening := false;
      r.leader := r.turn;
      r.note := who||' đánh '||cardinality(chosen)||' lá';
      if cardinality(current_seat.hand)=0 then
        r.places := array_append(r.places,r.turn);
        r.note := who||' về hạng '||cardinality(r.places);
        if cardinality(r.places)=r.capacity-1 then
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
    'id',r.id,'code',r.code,'capacity',r.capacity,'revision',r.rev,'host',r.host,'me',mine.seat,'phase',r.phase,
    'round',r.round_no,'turn',r.turn,'leader',r.leader,'passed',r.passed,'places',r.places,
    'pile',r.pile,'opening',r.opening,'note',r.note,
    'ms',ceil(extract(epoch from (r.deadline-clock_timestamp()))*1000),
    'hand',s.hand,'hint',case when r.turn=mine.seat then private.tl_hint(s.hand,r.pile,r.opening,r.capacity) end,
    'players',(select jsonb_agg(jsonb_build_object('seat',t.seat,'count',cardinality(t.hand),
      'bot',t.user_id is null,'name',coalesce(nullif(p.display_name,''),p.username,'Máy '||(t.seat+1))) order by t.seat)
      from private.tl_seats t left join public.profiles p on t.user_id=p.id where t.room_id=r.id)
  ) into result from private.tl_seats s where s.user_id=actor and s.room_id=r.id;
  return result;
end $$;
