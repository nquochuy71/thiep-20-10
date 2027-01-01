begin;
-- Synthetic accounts only. Run as database owner and roll back cleanly.
do $$
declare
  ids uuid[] := array(select gen_random_uuid() from generate_series(1,6));
  j int; n int; s jsonb; room uuid; rev int; results jsonb;
begin
  assert not has_function_privilege('anon','public.mc_table(text,uuid,int,jsonb,jsonb)','execute');
  assert not has_function_privilege('anon','public.fun_game_menu()','execute');

  for j in 1..6 loop
    insert into auth.users(id) values(ids[j]);
    insert into public.profiles(id,username,display_name,is_active)
      values(ids[j],'mc'||left(ids[j]::text,12),'Maze '||j,true);
    update public.user_game_permissions set can_access=true where user_id=ids[j]
      and game_id=(select id from public.games where code='me_cung');
  end loop;
  update public.profiles set role='admin' where id=ids[1];

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  begin
    perform public.mc_table('directory');
    raise exception 'directory leaked';
  exception when raise_exception then assert sqlerrm='admin_only'; end;

  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  assert jsonb_array_length(public.mc_table('directory')) >= 6;

  for n in 2..4 loop
    s := public.mc_table('create',settings=>jsonb_build_object('players',ids[2:n+1]));
    room := (s->>'id')::uuid;
    assert (s->>'capacity')::int = n;
    assert (s->>'mazeSeed')::int >= 1;

    perform set_config('request.jwt.claim.sub',ids[6]::text,true);
    assert not public.mc_table() ? 'id';
    assert not (public.fun_game_menu()->>'has_mc_table')::boolean;

    for j in 2..n+1 loop
      perform set_config('request.jwt.claim.sub',ids[j]::text,true);
      assert exists(select from public.mc_signal where id=room);
      assert (public.fun_game_menu()->>'has_mc_table')::boolean;
      s := public.mc_table('ready',room,(s->>'revision')::int);
    end loop;

    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    s := public.mc_table('start',room,(s->>'revision')::int);
    assert s->>'phase' = 'playing';

    -- Cannot finish while 2+ tanks still have HP > 0
    results := (select jsonb_agg(jsonb_build_object('seat',k,'hp',40,'hits',10,'gifts',1))
      from generate_series(0,n-1) k);
    begin
      perform public.mc_table('finish',room,(s->>'revision')::int,results);
      raise exception 'finished early';
    exception when raise_exception then assert sqlerrm='match_not_over'; end;

    -- Finish cleanly with 1 survivor
    results := (select jsonb_agg(jsonb_build_object(
      'seat',k,'hp',case when k=0 then 58 else 0 end,'hits',case when k=0 then 50 else 12 end,'gifts',k
    )) from generate_series(0,n-1) k);
    s := public.mc_table('finish',room,(s->>'revision')::int,results);
    assert s->>'phase' = 'finished';
    assert (s->'places'->>0)::int = 0;

    -- Rematch generates fresh HP & maze
    rev := (s->>'revision')::int;
    s := public.mc_table('start',room,rev);
    assert s->>'phase' = 'playing';
    assert (s->'players'->1->>'hp')::int = 100;

    perform public.mc_table('leave',room,(s->>'revision')::int);
    assert not public.mc_table() ? 'id';
  end loop;
end $$;
rollback;
