begin;
do $$
declare
  u uuid;
  full_data jsonb;
  compact jsonb;
  r bigint;
begin
  assert not has_function_privilege('anon','public.tet_loto_snapshot(boolean)','execute');
  for u in select id from public.profiles where is_active limit 20 loop
    perform set_config('request.jwt.claim.sub',u::text,true);
    set local role authenticated;
    full_data := public.tet_loto_snapshot();
    compact := public.tet_loto_snapshot(false);
    assert full_data-'covers'=compact-'covers';
    r := (full_data->'round'->>'id')::bigint;
    if r is not null then
      assert full_data->'live'=public.loto_live_status(r);
      assert full_data->'presence'=public.loto_room_presence(r);
      if private.is_admin() then
        assert full_data->'participants'=public.admin_loto_participants(r);
      else
        assert (full_data->'ticket'->>'ticket_id')::bigint is not distinct from
          (select ticket_id from public.loto_ticket_catalog(r) where is_mine);
      end if;
    end if;
    reset role;
  end loop;
end $$;
select true as passed;
rollback;
