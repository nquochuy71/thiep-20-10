begin;
-- Synthetic identities live only in this transaction. No existing game data touched.
do $$
declare
  ids uuid[] := array(select gen_random_uuid() from generate_series(1,5));
  x uuid; j int; s jsonb; original jsonb; code text; room uuid; win int; other_card int;
  each_view jsonb;
  n int := 0;
begin
  assert not has_function_privilege('anon','public.tl_play(text,text,int,int[])','execute');
  assert not has_table_privilege('authenticated','private.tl_seats','select');
  assert not has_table_privilege('authenticated','public.tl_signal','update');
  assert private.tl_kind(array[0,4,8])='straight';
  assert private.tl_kind(array[40,44,48]) is null;
  assert private.tl_kind(array[0,1,4,5,6,8]) is null;
  assert private.tl_kind(array[0,0]) is null;
  assert private.tl_kind(array[null,3]::int[]) is null;
  assert private.tl_kind(array[-1]) is null;
  assert private.tl_kind(array[52]) is null;
  assert private.tl_valid(array[0,1,4,5,8,9],array[51],false);
  assert not private.tl_valid(array[0,1,4,5,8,9],array[50,51],false);
  assert private.tl_valid(array[0,1,2,3],array[50,51],false);
  assert private.tl_valid(array[0,1,4,5,8,9,12,13],array[4,5,6,7],false);
  assert private.tl_valid(array[4,6],array[4,5],false);
  assert not private.tl_valid(array[4,5],array[4,6],false);
  assert private.tl_hint(array[4,5,6,7],array[4,6],false)=array[4,7];
  assert not private.tl_valid(array[1], '{}',true);
  for j in 1..5 loop
    x := ids[j];
    insert into auth.users(id) values(x);
    insert into public.profiles(id,username,display_name,is_active)
      values(x,'tltest'||left(x::text,8),'Seat '||j,true);
    update public.user_game_permissions set can_access=true
      where user_id=x and game_id=(select id from public.games where games.code='tien_len');
    perform set_config('request.jwt.claim.sub',x::text,true);
    assert private.can_play_tl();
    assert (public.tet_game_menu()->>'tien_len')::boolean;
    assert (private.thiep_check_active_profile()->>'can_tien_len')::boolean;
    assert public.tl_play() is null;
    if j=1 then
      s := public.tl_play('create');
      code := s->>'code'; room := (s->>'id')::uuid;
      begin
        perform public.tl_play('start',code,1);
        raise exception 'started early';
      exception when raise_exception then assert sqlerrm='need_four'; end;
    elsif j<=4 then
      s := public.tl_play('join',code);
      assert (s->>'me')::int=j-1;
      begin
        perform public.tl_play('bots',code,j);
        raise exception 'started as guest';
      exception when raise_exception then assert sqlerrm='host_only'; end;
    else
      begin
        perform public.tl_play('join',code);
        raise exception 'fifth seat';
      exception when raise_exception then assert sqlerrm='full'; end;
      assert public.tl_play('sync',code) is null;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  original := public.tl_play('start',code,4);
  assert (select count(distinct card)=52 from private.tl_seats,unnest(hand) card where room_id=room);
  for j in 1..4 loop
    perform set_config('request.jwt.claim.sub',ids[j]::text,true);
    s := public.tl_play();
    assert jsonb_array_length(s->'hand')=13 and s->'hand'=(select to_jsonb(hand) from private.tl_seats where user_id=ids[j]);
    assert not jsonb_path_exists(s,'$.players[*].hand') and not jsonb_path_exists(s,'$.players[*].user_id');
    if (s->>'turn')::int<>j-1 then
      begin
        perform public.tl_play('play',code,5,array[0]);
        raise exception 'wrong player';
      exception when raise_exception then assert sqlerrm='wrong_turn'; end;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub',ids[1+(s->>'turn')::int]::text,true);
  select x1 into other_card from private.tl_seats,unnest(hand) x1
    where room_id=room and user_id<>auth.uid() and x1 between 1 and 3 limit 1;
  if other_card is not null then
    begin
      perform public.tl_play('play',code,5,array[0,other_card]);
      raise exception 'not owned';
    exception when raise_exception then assert sqlerrm='invalid_cards'; end;
  end if;
  begin
    perform public.tl_play('pass',code,5);
    raise exception 'passed on opening';
  exception when raise_exception then assert sqlerrm='cannot_pass'; end;
  s := public.tl_play('play',code,5,array[0]);
  begin
    perform public.tl_play('play',code,5,array[0]);
    raise exception 'duplicate';
  exception when raise_exception then assert sqlerrm='stale'; end;
  for j in 1..3 loop
    perform set_config('request.jwt.claim.sub',ids[1+(s->>'turn')::int]::text,true);
    s := public.tl_play('pass',code,(s->>'revision')::int);
  end loop;
  assert s->'pile'='[]'::jsonb and s->'passed'='[]'::jsonb and s->'turn'=original->'turn';
  update private.tl_rooms set deadline=now()-interval '1 second' where id=room;
  s := public.tl_play();
  assert jsonb_array_length(s->'pile')=1;
  while s->>'phase'='playing' loop
    n := n+1;
    assert n<=205;
    -- The public snapshot must agree across four independently authenticated reads.
    for j in 1..4 loop
      perform set_config('request.jwt.claim.sub',ids[j]::text,true);
      each_view := public.tl_play();
      assert each_view-array['hand','me','hint','ms']=s-array['hand','me','hint','ms'];
      assert (each_view->>'me')::int=j-1;
      assert each_view->'hand'=(select to_jsonb(hand) from private.tl_seats where user_id=ids[j]);
      if j-1<>(s->>'turn')::int then assert each_view->>'hint' is null; end if;
    end loop;
    perform set_config('request.jwt.claim.sub',ids[1+(s->>'turn')::int]::text,true);
    s := public.tl_play();
    if s->>'hint' is null then
      s := public.tl_play('pass',code,(s->>'revision')::int);
    else
      s := public.tl_play('play',code,(s->>'revision')::int,array(select jsonb_array_elements_text(s->'hint')::int));
    end if;
  end loop;
  assert s->>'phase'='finished' and s->'places' @> '[0,1,2,3]'::jsonb;
  win := (s->'places'->>0)::int;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  s := public.tl_play('start',code,(s->>'revision')::int);
  assert (s->>'turn')::int=win and (s->>'opening')::boolean=false;
  for j in 1..4 loop
    perform set_config('request.jwt.claim.sub',ids[j]::text,true);
    s := public.tl_play();
    assert (s->>'host')::int=j-1;
    assert public.tl_play('leave',code,(s->>'revision')::int) is null;
  end loop;
  assert not exists(select from private.tl_rooms where id=room);
  s := public.tl_play('practice');
  assert jsonb_array_length(s->'players')=4;
  update private.tl_rooms set deadline=now()-interval '1 second' where id=(s->>'id')::uuid;
  assert (public.tl_play()->>'revision')::int=2;
  n := 0;
  while s->>'phase'='playing' loop
    n := n+1;
    assert n<=205;
    update private.tl_rooms set deadline=now()-interval '1 second' where id=(s->>'id')::uuid;
    s := public.tl_play();
  end loop;
  assert s->'places' @> '[0,1,2,3]'::jsonb;
  s := public.tl_play('wait',s->>'code',(s->>'revision')::int);
  assert s->>'phase'='waiting' and jsonb_array_length(s->'players')=1 and s->'hand'='[]'::jsonb;
  update public.user_game_permissions set can_access=false where user_id=ids[4]
    and game_id=(select id from public.games where games.code='tien_len');
  assert not exists(select from private.tl_rooms where id=(s->>'id')::uuid);
  begin
    perform public.tl_play();
    raise exception 'permission bypass';
  exception when raise_exception then assert sqlerrm='forbidden'; end;
end $$;
-- Exercise RPC grants and the realtime membership policy as actual client roles.
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  s jsonb;
begin
  insert into auth.users(id) values(a),(b);
  insert into public.profiles(id,username,display_name,is_active)
    values(a,'tltest'||left(a::text,8),'Test A',true),(b,'tltest'||left(b::text,8),'Test B',true);
  update public.user_game_permissions set can_access=true where user_id in (a,b)
    and game_id=(select id from public.games where code='tien_len');
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  s := public.tl_play('practice');
  assert (select count(*)=1 from public.tl_signal);
  assert public.tl_play()->>'code'=s->>'code';
  perform set_config('request.jwt.claim.sub',b::text,true);
  assert not exists(select from public.tl_signal);
  assert public.tl_play('sync',s->>'code') is null;
  reset role;
  update public.profiles set is_active=false where id=a;
  assert not exists(select from private.tl_rooms where id=(s->>'id')::uuid);
end $$;
select true as passed;
rollback;
