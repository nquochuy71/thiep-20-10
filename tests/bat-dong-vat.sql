-- Smoke test for Bắt động vật (run in Supabase SQL Editor; rolls back cleanly).
begin;

do $$
declare
  v_admin uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();
  v_res jsonb;
  v_room uuid;
  v_rev int;
begin
  insert into auth.users(id, email) values
    (v_admin, 'bdv_test_admin_' || v_admin || '@tet.local'),
    (v_p1, 'bdv_test_p1_' || v_p1 || '@tet.local');
  insert into public.profiles(id, username, display_name, role, is_active) values
    (v_admin, 'bdv_adm_' || left(v_admin::text, 6), 'Admin BDV', 'admin', true),
    (v_p1, 'bdv_p1_' || left(v_p1::text, 6), 'Khách BDV', 'player', true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform private.admin_set_user_game_permission(v_p1, 'bat_dong_vat', true, false, 1::smallint);

  -- Create 2P table
  v_res := public.bdv_table('create', null, null, null, jsonb_build_object('players', jsonb_build_array(v_admin, v_p1)));
  v_room := (v_res->>'id')::uuid;
  v_rev := (v_res->>'revision')::int;
  assert v_room is not null;

  -- Player marks ready
  perform set_config('request.jwt.claims', json_build_object('sub', v_p1, 'role', 'authenticated')::text, true);
  v_res := public.bdv_table('ready', v_room, v_rev);
  v_rev := (v_res->>'revision')::int;

  -- Admin starts match
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.bdv_table('start', v_room, v_rev);
  assert v_res->>'phase' = 'playing';

  -- Finish with scores
  v_res := public.bdv_table('finish', v_room, null, '[
    {"seat":0,"score":185,"caught":7},
    {"seat":1,"score":130,"caught":9}
  ]'::jsonb);
  assert v_res->>'phase' = 'finished';
  assert (v_res->>'tied')::boolean = false;

  -- Rematch
  v_rev := (v_res->>'revision')::int;
  v_res := public.bdv_table('start', v_room, v_rev);
  assert v_res->>'phase' = 'playing';
  assert (v_res->>'round')::int = 2;

  -- Close
  v_rev := (v_res->>'revision')::int;
  perform public.bdv_table('leave', v_room, v_rev);
  raise notice 'bat_dong_vat SQL smoke test PASSED';
end $$;

rollback;
