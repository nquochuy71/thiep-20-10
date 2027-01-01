-- Smoke test for Xây lâu đài bắn ná (run in Supabase SQL Editor; rolls back cleanly).
begin;

do $$
declare
  v_admin uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();
  v_res jsonb;
  v_room uuid;
  v_rev int;
  v_bad boolean := false;
begin
  insert into auth.users(id, email) values
    (v_admin, 'ld_test_admin_' || v_admin || '@tet.local'),
    (v_p1, 'ld_test_p1_' || v_p1 || '@tet.local');
  insert into public.profiles(id, username, display_name, role, is_active) values
    (v_admin, 'ld_adm_' || left(v_admin::text, 6), 'Admin LD', 'admin', true),
    (v_p1, 'ld_p1_' || left(v_p1::text, 6), 'Khách LD', 'player', true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform private.admin_set_user_game_permission(v_p1, 'lau_dai', true, false, 1::smallint);

  -- Create 2P table
  v_res := public.ld_table('create', null, null, null, jsonb_build_object('players', jsonb_build_array(v_admin, v_p1)));
  v_room := (v_res->>'id')::uuid;
  v_rev := (v_res->>'revision')::int;
  assert v_room is not null;

  -- Player marks ready
  perform set_config('request.jwt.claims', json_build_object('sub', v_p1, 'role', 'authenticated')::text, true);
  v_res := public.ld_table('ready', v_room, v_rev);
  v_rev := (v_res->>'revision')::int;

  -- Admin starts match
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.ld_table('start', v_room, v_rev);
  assert v_res->>'phase' = 'playing';

  -- Early finish rejected when >1 player still has bricks
  begin
    perform public.ld_table('finish', v_room, null, '[
      {"seat":0,"gathered":10,"left":4,"broken":2},
      {"seat":1,"gathered":10,"left":3,"broken":1}
    ]'::jsonb);
  exception when others then
    v_bad := sqlerrm = 'match_not_over';
  end;
  assert v_bad, 'Expected match_not_over when 2 castles survive';

  -- Valid finish with 1 surviving castle
  v_res := public.ld_table('finish', v_room, null, '[
    {"seat":0,"gathered":12,"left":5,"broken":10},
    {"seat":1,"gathered":10,"left":0,"broken":7}
  ]'::jsonb);
  assert v_res->>'phase' = 'finished';
  assert (v_res->>'tied')::boolean = false;

  -- Rematch
  v_rev := (v_res->>'revision')::int;
  v_res := public.ld_table('start', v_room, v_rev);
  assert v_res->>'phase' = 'playing';
  assert (v_res->>'round')::int = 2;

  -- Close
  v_rev := (v_res->>'revision')::int;
  perform public.ld_table('leave', v_room, v_rev);
  raise notice 'lau_dai SQL smoke test PASSED';
end $$;

rollback;
