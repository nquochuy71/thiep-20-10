begin;
-- Only synthetic accounts are used, and the whole exercise rolls back.
do $$
declare
  ids uuid[] := array(select gen_random_uuid() from generate_series(1,6));
  j int; x uuid; s jsonb; snapshot jsonb; code text; room uuid; winner int;
  five int[] := array[0,1,2,3,4];
  turns int := 0;
begin
  assert private.tl_kind(five,5)='quint' and private.tl_kind(five,4) is null;
  assert private.tl_kind(array[64],5)='single' and private.tl_kind(array[65],5) is null;
  assert private.tl_kind(array[0,1,2,3,3],5) is null;
  assert private.tl_kind(array[49,54,59],5)='straight';
  assert private.tl_kind(array[54,59,64],5) is null;
  assert private.tl_kind(array[3,4,8,9,13,14],5)='run';
  assert private.tl_kind(array[53,54,58,59,63,64],5) is null;
  for j in 0..12 loop
    assert private.tl_valid(array[5*j+4],array[5*j+3],false,5);
    assert not private.tl_valid(array[5*j+3],array[5*j+4],false,5);
  end loop;
  assert private.tl_valid(array[5],array[4],false,5);
  assert private.tl_valid(array[0,4],array[2,3],false,5);
  assert private.tl_valid(five,'{}',true,5);
  assert private.tl_valid(five,array[60,62,64],false,5);
  assert private.tl_valid(five,array[20,21,22,23],false,5);
  assert private.tl_valid(five,array[10,11,15,16,20,21,25,26],false,5);
  assert not private.tl_valid(five,array[59],false,5);
  assert not private.tl_valid(five,array[5,6,7,8,9],false,5);
  assert private.tl_valid(array[5,6,7,8,9],five,false,5);
  assert not private.tl_valid(array[60,61,62,63],five,false,5);
  assert private.tl_hint(five||array[49,51],array[60,62,64],false,5)=five;
  assert private.tl_hint(array[60,64],array[63],false,5)=array[64];

  for j in 1..6 loop
    x := ids[j];
    insert into auth.users(id) values(x);
    insert into public.profiles(id,username,display_name,is_active)
      values(x,'goat'||left(x::text,8),'Seat '||j,true);
    update public.user_game_permissions set can_access=true where user_id=x
      and game_id=(select id from public.games where games.code='tien_len');
  end loop;

  set local role authenticated;
  for j in 1..5 loop
    perform set_config('request.jwt.claim.sub',ids[j]::text,true);
    if j=1 then
      s := public.tl_play('create_goat');
      code := s->>'code'; room := (s->>'id')::uuid;
    else
      s := public.tl_play('join',code);
    end if;
    assert (s->>'capacity')::int=5 and (s->>'me')::int=j-1;
    if j=4 then
      perform set_config('request.jwt.claim.sub',ids[1]::text,true);
      begin
        perform public.tl_play('start',code,4);
        raise exception 'premature deal';
      exception when raise_exception then assert sqlerrm='need_five'; end;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub',ids[6]::text,true);
  assert public.tl_play('sync',code) is null;
  begin
    perform public.tl_play('join',code);
    raise exception 'sixth player admitted';
  exception when raise_exception then assert sqlerrm='full'; end;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  s := public.tl_play('start',code,5);
  reset role;
  assert (select count(distinct card)=65 and min(card)=0 and max(card)=64
    from private.tl_seats,unnest(hand) card where room_id=room);
  assert (select bool_and(cardinality(hand)=13) from private.tl_seats where room_id=room);
  assert (select 0=any(hand) from private.tl_seats where room_id=room and seat=(s->>'turn')::int);
  set local role authenticated;
  while s->>'phase'='playing' loop
    turns := turns+1;
    assert turns<=325;
    for j in 1..5 loop
      perform set_config('request.jwt.claim.sub',ids[j]::text,true);
      snapshot := public.tl_play();
      assert snapshot-array['hand','me','hint','ms']=s-array['hand','me','hint','ms'];
      assert (snapshot->>'me')::int=j-1;
      assert not jsonb_path_exists(snapshot,'$.players[*].hand');
      if j-1<>(s->>'turn')::int then assert snapshot->>'hint' is null; end if;
    end loop;
    perform set_config('request.jwt.claim.sub',ids[1+(s->>'turn')::int]::text,true);
    s := public.tl_play();
    if s->>'hint' is null then
      s := public.tl_play('pass',code,(s->>'revision')::int);
    else
      s := public.tl_play('play',code,(s->>'revision')::int,array(select jsonb_array_elements_text(s->'hint')::int));
    end if;
  end loop;
  assert s->>'phase'='finished' and s->'places' @> '[0,1,2,3,4]'::jsonb and jsonb_array_length(s->'places')=5;
  winner := (s->'places'->>0)::int;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  s := public.tl_play('start',code,(s->>'revision')::int);
  assert (s->>'turn')::int=winner and not (s->>'opening')::boolean and (s->>'capacity')::int=5;
  for j in 1..5 loop
    perform set_config('request.jwt.claim.sub',ids[j]::text,true);
    s := public.tl_play();
    assert (s->>'host')::int=j-1;
    assert public.tl_play('leave',code,(s->>'revision')::int) is null;
  end loop;
  s := public.tl_play('practice_goat');
  assert jsonb_array_length(s->'players')=5 and jsonb_array_length(s->'hand')=13;
  assert (select count(*)=4 from jsonb_array_elements(s->'players') p where (p->>'bot')::boolean);
  reset role;

  -- Exercise the RPC with a deterministic endgame: beat three twos with a quint.
  room := (s->>'id')::uuid;
  update private.tl_rooms set turn=0,leader=4,pile=array[60,61,63],opening=false,
    deadline=clock_timestamp()+interval '40 seconds' where id=room;
  update private.tl_seats set hand=case when seat=0 then five else array[10+seat] end where room_id=room;
  set local role authenticated;
  s := public.tl_play();
  assert s->'hint'=to_jsonb(five);
  s := public.tl_play('play',s->>'code',(s->>'revision')::int,array[4,2,3,0,1]);
  assert s->'pile'=to_jsonb(five) and s->'places'='[0]'::jsonb and s->'hand'='[]'::jsonb;
  reset role;
end $$;
select true as passed;
rollback;
