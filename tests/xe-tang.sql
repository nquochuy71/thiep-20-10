begin;
-- Synthetic accounts only. Run as the database owner and roll back the entire test.
do $$
declare
  ids uuid[] := array(select gen_random_uuid() from generate_series(1,6));
  j int; n int; s jsonb; room uuid; rev int; scores jsonb;
begin
  assert not has_function_privilege('anon','public.xt_table(text,uuid,int,jsonb,jsonb)','execute');
  assert not has_function_privilege('anon','public.fun_game_menu()','execute');

  for j in 1..6 loop
    insert into auth.users(id) values(ids[j]);
    insert into public.profiles(id,username,display_name,is_active)
      values(ids[j],'xt'||left(ids[j]::text,12),'Tank '||j,true);
    update public.user_game_permissions set can_access=true where user_id=ids[j]
      and game_id=(select id from public.games where code='xe_tang');
  end loop;
  update public.profiles set role='admin' where id=ids[1];

  -- Non-admin cannot open directory or create rooms
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  begin
    perform public.xt_table('directory');
    raise exception 'directory leaked';
  exception when raise_exception then assert sqlerrm='admin_only'; end;
  begin
    perform public.xt_table('create',settings=>jsonb_build_object('players',ids[2:3]));
    raise exception 'unauthorized create';
  exception when raise_exception then assert sqlerrm='admin_only'; end;

  -- Admin creates 2, 3, and 4 player tables
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  assert jsonb_array_length(public.xt_table('directory')) >= 6;

  -- Reject 1 player or 5 players
  begin
    perform public.xt_table('create',settings=>jsonb_build_object('players',ids[2:2]));
    raise exception 'allowed 1 player';
  exception when raise_exception then assert sqlerrm='bad_settings'; end;
  begin
    perform public.xt_table('create',settings=>jsonb_build_object('players',ids[2:6]));
    raise exception 'allowed 5 players';
  exception when raise_exception then assert sqlerrm='bad_settings'; end;

  for n in 2..4 loop
    s := public.xt_table('create',settings=>jsonb_build_object('players',ids[2:n+1]));
    room := (s->>'id')::uuid;
    assert (s->>'capacity')::int = n;
    assert (s->>'durationSec')::int = 120;
    assert s->>'me' is null and (s->>'manage')::boolean;

    -- Uninvited player cannot see room or signal
    perform set_config('request.jwt.claim.sub',ids[6]::text,true);
    assert not public.xt_table() ? 'id';
    assert not (public.fun_game_menu()->>'has_table')::boolean;
    assert not exists(select from public.xt_signal where id=room);

    -- Admin cannot start before everyone is ready
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    begin
      perform public.xt_table('start',room,(s->>'revision')::int);
      raise exception 'started while unready';
    exception when raise_exception then assert sqlerrm='not_ready'; end;

    -- Invited players ready up
    for j in 2..n+1 loop
      perform set_config('request.jwt.claim.sub',ids[j]::text,true);
      assert exists(select from public.xt_signal where id=room);
      assert (public.fun_game_menu()->>'has_table')::boolean;
      s := public.xt_table('ready',room,(s->>'revision')::int);
      assert (s->>'me')::int = j-2;
    end loop;

    -- Non-admin cannot start
    perform set_config('request.jwt.claim.sub',ids[2]::text,true);
    begin
      perform public.xt_table('start',room,(s->>'revision')::int);
      raise exception 'non-admin started';
    exception when raise_exception then assert sqlerrm='host_only'; end;

    -- Admin starts match (exact 120s timer)
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    s := public.xt_table('start',room,(s->>'revision')::int);
    assert s->>'phase' = 'playing';
    assert (s->>'remainingMs')::int between 118000 and 120000;

    -- Cannot finish early
    scores := (select jsonb_agg(jsonb_build_object('seat',k,'remaining',10+k,'popped',k,'spawned',20))
      from generate_series(0,n-1) k);
    begin
      perform public.xt_table('finish',room,(s->>'revision')::int,scores);
      raise exception 'finished early';
    exception when raise_exception then assert sqlerrm='too_early'; end;

    -- Simulate match end timestamp
    reset role;
    update private.xt_rooms set ends_at=clock_timestamp()-interval '1 second' where id=room;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub',ids[2]::text,true);
    s := public.xt_table('finish',room,(s->>'revision')::int,scores);
    assert s->>'phase' = 'finished';
    assert (s->'places'->>0)::int = n-1;
    assert not (s->>'tied')::boolean;

    -- Idempotent duplicate finish
    rev := (s->>'revision')::int;
    s := public.xt_table('finish',room,rev,scores);
    assert (s->>'revision')::int = rev;

    -- Admin closes table
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    perform public.xt_table('leave',room,rev);
    assert not public.xt_table() ? 'id';
  end loop;
end $$;
rollback;
