begin;
-- Synthetic accounts only. Run as the database owner and roll back the entire test.
do $$
declare
  ids uuid[] := array(select gen_random_uuid() from generate_series(1,7));
  j int; cap int; s jsonb; snapshot jsonb; room uuid; winner int; turns int;
  opts jsonb; seq int;
begin
  assert not has_function_privilege('anon','public.tl_table(text,uuid,int,int[],jsonb)','execute');
  for j in 1..7 loop
    insert into auth.users(id) values(ids[j]);
    insert into public.profiles(id,username,display_name,is_active)
      values(ids[j],'tl'||left(ids[j]::text,12),'Test '||j,true);
    update public.user_game_permissions set can_access=true where user_id=ids[j]
      and game_id=(select id from public.games where code='tien_len');
  end loop;
  update public.profiles set role='admin' where id=ids[1];
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  begin
    perform public.tl_table('directory');
    raise exception 'directory leaked';
  exception when raise_exception then assert sqlerrm='admin_only'; end;
  begin
    perform public.tl_table('create');
    raise exception 'unauthorized';
  exception when raise_exception then assert sqlerrm='admin_only'; end;
  begin
    perform public.tl_play('join','00000000');
    raise exception 'old invite';
  exception when raise_exception then assert sqlerrm='unavailable'; end;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  assert jsonb_array_length(public.tl_table('directory'))>=7;
  for cap in 4..5 loop
    opts := jsonb_build_object('players',ids[2:cap+1],'capacity',cap);
    s := public.tl_table('create',settings=>opts);
    room := (s->>'id')::uuid;
    assert s->>'me' is null and (s->>'manage')::boolean and (s->>'seconds')::int=60;
    assert not s ? 'code';
    begin
      perform public.tl_table('start',room,1);
      raise exception 'unready';
    exception when raise_exception then assert sqlerrm='not_ready'; end;
    perform set_config('request.jwt.claim.sub',ids[7]::text,true);
    assert not public.tl_table() ? 'id';
    assert not (public.tet_game_menu()->>'has_table')::boolean;
    assert not exists(select from public.tl_signal);
    for j in 2..cap+1 loop
      perform set_config('request.jwt.claim.sub',ids[j]::text,true);
      assert exists(select from public.tl_signal where id=room);
      assert (public.tet_game_menu()->>'has_table')::boolean;
      s := public.tl_table('ready',room,1);
      assert (s->>'me')::int=j-2;
    end loop;
    begin
      perform public.tl_table('start',room,cap+1);
      raise exception 'unauthorized';
    exception when raise_exception then assert sqlerrm='host_only'; end;
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    s := public.tl_table('start',room,cap+1);
    assert (s->>'ms')::int between 58000 and 60000;
    begin
      perform public.tl_table('play',room,cap+2,array[0]);
      raise exception 'observer played';
    exception when raise_exception then assert sqlerrm='wrong_turn'; end;
    reset role;
    assert (select count(distinct x)=13*cap from private.tl_seats,unnest(hand) x where room_id=room);
    set local role authenticated;
    perform set_config('request.jwt.claim.sub',ids[2+(s->>'turn')::int]::text,true);
    begin
      perform public.tl_table('pass',room,cap+2);
      raise exception 'pass on opening';
    exception when raise_exception then assert sqlerrm='cannot_pass'; end;
    begin
      perform public.tl_table('play',room,cap+2,array[0,0]);
      raise exception 'duplicate card';
    exception when raise_exception then assert sqlerrm='invalid_cards'; end;
    turns := 0;
    while s->>'phase'='playing' loop
      turns := turns+1;
      assert turns<=325;
      for j in 1..cap+1 loop
        perform set_config('request.jwt.claim.sub',ids[j]::text,true);
        snapshot := public.tl_table();
        assert snapshot-array['hand','me','hint','ms','admin','manage']=s-array['hand','me','hint','ms','admin','manage'];
        if j=1 then assert snapshot->'hand'='[]'::jsonb; end if;
        assert not jsonb_path_exists(snapshot,'$.players[*].hand');
        if j-2<>(s->>'turn')::int then assert snapshot->>'hint' is null; end if;
      end loop;
      perform set_config('request.jwt.claim.sub',ids[2+(s->>'turn')::int]::text,true);
      s := public.tl_table();
      seq := (s->>'revision')::int;
      if s->>'hint' is null then
        s := public.tl_table('pass',room,seq);
      else
        s := public.tl_table('play',room,seq,array(select jsonb_array_elements_text(s->'hint')::int));
      end if;
      begin
        perform public.tl_table('pass',room,seq);
        raise exception 'duplicate';
      exception when raise_exception then assert sqlerrm='stale'; end;
    end loop;
    assert jsonb_array_length(s->'places')=cap;
    winner := (s->'places'->>0)::int;
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    s := public.tl_table('start',room,(s->>'revision')::int);
    assert (s->>'turn')::int=winner;
    perform public.tl_table('leave',room,(s->>'revision')::int);
    assert not public.tl_table() ? 'id';
  end loop;

  opts := jsonb_build_object('capacity',5,'players',ids[1:2],'seconds',35,'fill_bots',false,'penalize',true);
  s := public.tl_table('create',settings=>opts);
  room := (s->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',ids[2]::text,true);
  perform public.tl_table('ready',room,1);
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  s := public.tl_table('start',room,2);
  assert jsonb_array_length(s->'players')=2 and (s->>'ms')::int between 33000 and 35000;
  reset role;
  assert (select count(distinct x)=26 and min(x)=0 from private.tl_seats,unnest(hand) x where room_id=room);
  update private.tl_rooms set opening=false,pile=array[60,61,62],leader=1,turn=0 where id=room;
  update private.tl_seats set hand=case when seat=0 then array[0,1,2,3,4] else array[5,63,64] end where room_id=room;
  s := public.tl_table('play',room,3,array[0,1,2,3,4]);
  assert s->'events' @> '[{"kind":"cut","seat":1,"n":3},{"kind":"stuck","seat":1,"n":2}]'::jsonb;
  assert s->'players'->1->>'penalty'='2';
  s := public.tl_table('start',room,4);
  assert s->'events'='[]'::jsonb and s->'players'->1->>'penalty'='0';
  update private.tl_rooms set turn=0 where id=room;
  update private.tl_seats set hand=case when seat=0 then array[64] else array[8] end where room_id=room;
  s := public.tl_table('play',room,5,array[64]);
  assert s->'events' @> '[{"kind":"last","seat":0,"n":1}]'::jsonb;
  perform public.tl_table('leave',room,6);
  begin
    perform public.tl_table('create',settings=>opts||'{"seconds":0}'::jsonb);
    raise exception 'invalid seconds';
  exception when raise_exception then assert sqlerrm='bad_settings'; end;
  begin
    perform public.tl_table('create',settings=>opts||jsonb_build_object('players',array[ids[1],ids[1]]));
    raise exception 'duplicate member';
  exception when raise_exception then assert sqlerrm='roster_changed'; end;
  s := public.tl_table('create',settings=>jsonb_build_object('capacity',4,'players',ids[1:1],'tease',false));
  room := (s->>'id')::uuid;
  s := public.tl_table('start',room,1);
  assert jsonb_array_length(s->'players')=4;
  update private.tl_rooms set turn=0,opening=false,places=array[1,2] where id=room;
  update private.tl_seats set hand=case when seat=0 then array[51] else array[49] end where room_id=room;
  s := public.tl_table('play',room,2,array[51]);
  assert s->'events'='[]'::jsonb and s->'players'->0->>'penalty'='0';
  perform public.tl_table('leave',room,3);
  s := public.tl_table('create',settings=>opts);
  room := (s->>'id')::uuid;
  update public.user_game_permissions set can_access=false where user_id=ids[2]
    and game_id=(select id from public.games where games.code='tien_len');
  assert jsonb_array_length(public.tl_table()->'players')=1;
  update public.profiles set is_active=false where id=ids[1];
  assert not exists(select from private.tl_rooms where id=room);
end $$;
select true as passed;
rollback;
