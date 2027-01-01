begin;
-- Synthetic accounts only. Run as database owner and roll back cleanly.
do $$
declare
  ids uuid[] := array(select gen_random_uuid() from generate_series(1,6));
  j int; n int; s jsonb; room uuid; rev int; scores jsonb;
begin
  assert not has_function_privilege('anon','public.bn_table(text,uuid,int,jsonb,jsonb)','execute');
  assert not has_function_privilege('anon','public.fun_game_menu()','execute');

  for j in 1..6 loop
    insert into auth.users(id) values(ids[j]);
    insert into public.profiles(id,username,display_name,is_active)
      values(ids[j],'bn'||left(ids[j]::text,12),'Bounce '||j,true);
    update public.user_game_permissions set can_access=true where user_id=ids[j]
      and game_id=(select id from public.games where code='bong_nay');
  end loop;
  update public.profiles set role='admin' where id=ids[1];

  -- Non-admin cannot access directory or create rooms
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  begin
    perform public.bn_table('directory');
    raise exception 'directory leaked';
  exception when raise_exception then assert sqlerrm='admin_only'; end;

  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  assert jsonb_array_length(public.bn_table('directory')) >= 6;

  -- Reject invalid player counts or target score
  begin
    perform public.bn_table('create',settings=>jsonb_build_object('players',ids[2:2],'target_score',5));
    raise exception 'allowed 1 player';
  exception when raise_exception then assert sqlerrm='bad_settings'; end;
  begin
    perform public.bn_table('create',settings=>jsonb_build_object('players',ids[2:3],'target_score',0));
    raise exception 'allowed target 0';
  exception when raise_exception then assert sqlerrm='bad_settings'; end;

  for n in 2..4 loop
    s := public.bn_table('create',settings=>jsonb_build_object('players',ids[2:n+1],'target_score',3));
    room := (s->>'id')::uuid;
    assert (s->>'capacity')::int = n;
    assert (s->>'targetScore')::int = 3;
    assert (s->>'isHost')::boolean and (s->>'manage')::boolean;

    -- Uninvited user cannot see room or signal
    perform set_config('request.jwt.claim.sub',ids[6]::text,true);
    assert not public.bn_table() ? 'id';
    assert not (public.fun_game_menu()->>'has_bn_table')::boolean;
    assert not exists(select from public.bn_signal where id=room);

    -- Players ready up
    for j in 2..n+1 loop
      perform set_config('request.jwt.claim.sub',ids[j]::text,true);
      assert exists(select from public.bn_signal where id=room);
      assert (public.fun_game_menu()->>'has_bn_table')::boolean;
      s := public.bn_table('ready',room,(s->>'revision')::int);
      assert (s->>'me')::int = j-2;
    end loop;

    -- Start match
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    s := public.bn_table('start',room,(s->>'revision')::int);
    assert s->>'phase' = 'playing';

    -- Finish with negative score allowed for conceding player and target 3 reached
    scores := (select jsonb_agg(jsonb_build_object(
      'seat',k,
      'score',case when k=0 then 3 when k=1 then -2 else 0 end,
      'scored',case when k=0 then 3 else 0 end,
      'conceded',case when k=1 then 2 else 0 end
    )) from generate_series(0,n-1) k);
    s := public.bn_table('finish',room,(s->>'revision')::int,scores);
    assert s->>'phase' = 'finished';
    assert (s->'places'->>0)::int = 0;
    assert not (s->>'tied')::boolean;

    -- Rematch with new target_score = 7
    rev := (s->>'revision')::int;
    s := public.bn_table('start',room,rev,null,jsonb_build_object('target_score',7));
    assert s->>'phase' = 'playing' and (s->>'targetScore')::int = 7;

    -- Admin closes table
    perform public.bn_table('leave',room,(s->>'revision')::int);
    assert not public.bn_table() ? 'id';
  end loop;
end $$;
rollback;
