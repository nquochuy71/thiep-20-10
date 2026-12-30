-- Exercise two isolated wallets and a disabled account. Leaves no test data.
begin;
do $$
declare
  a uuid; b uuid; first_id uuid := gen_random_uuid(); claim_id uuid := gen_random_uuid();
  s jsonb; repeated jsonb; v bigint; balance int; n int;
begin
  if exists (select from private.lixi_prizes() p where p.chance<>(
    select count(*) from generate_series(0,99) i where private.lixi_prize(i)=p.reward))
    or (select sum(chance) from private.lixi_prizes())<>100 then raise exception 'odds'; end if;
  if has_table_privilege('authenticated','private.lixi_wallets','UPDATE')
    or has_function_privilege('anon','public.lixi_play(text,bigint,uuid,integer)','EXECUTE')
    then raise exception 'privileges'; end if;
  select id into strict a from public.profiles where role='admin' and is_active limit 1;
  select p.id into strict b from public.profiles p join public.user_game_permissions u on u.user_id=p.id
    join public.games g on g.id=u.game_id and g.code='rut_tham'
    where p.role='player' and p.is_active and u.can_access limit 1;
  perform set_config('request.jwt.claim.sub',b::text,true);
  if not (public.tet_game_menu()->>'draw')::boolean then raise exception 'menu'; end if;
  s:=public.lixi_play();
  v:=(s->>'revision')::bigint;
  if v=0 and (s->>'balance')::int<>50 then raise exception 'initial'; end if;
  update private.lixi_wallets set balance=50,bonus_day=null where user_id=b;
  begin perform public.lixi_play('draw',v,gen_random_uuid(),4); raise exception 'invalid packet';
  exception when others then if sqlerrm<>'invalid' then raise;end if;end;
  begin perform public.lixi_play('bonus',v,gen_random_uuid()); raise exception 'early bonus';
  exception when others then if sqlerrm<>'bonus_unavailable' then raise;end if;end;
  s:=public.lixi_play('draw',v,first_id,1);
  balance:=(s->>'balance')::int;
  if balance<>45+(s#>>'{receipt,reward}')::int or (s->>'revision')::bigint<>v+1
     or (s#>>'{history,0,fee}')::int<>5 then raise exception 'fee';end if;
  repeated:=public.lixi_play('draw',v,first_id,1);
  if repeated->'receipt'<>s->'receipt' or repeated->'revision'<>s->'revision' then raise exception 'duplicate';end if;
  begin perform public.lixi_play('draw',v,gen_random_uuid(),2); raise exception 'old version';
  exception when others then if sqlerrm<>'stale' then raise;end if;end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if public.lixi_play(request_id=>first_id)->>'receipt' is not null then raise exception 'leak';end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  if public.lixi_play(request_id=>first_id)->'receipt' is distinct from s->'receipt' then raise exception 'recovery';end if;
  update private.lixi_wallets set balance=4 where user_id=b;
  begin perform public.lixi_play('draw',v+1,gen_random_uuid(),2); raise exception 'overdraft';
  exception when others then if sqlerrm<>'insufficient' then raise;end if;end;
  s:=public.lixi_play('bonus',v+1,claim_id);
  if (s->>'balance')::int<>19 or (s#>>'{receipt,fee}')::int<>0 then raise exception 'claim';end if;
  update private.lixi_wallets set balance=0 where user_id=b;
  begin perform public.lixi_play('bonus',v+2,gen_random_uuid()); raise exception 'extra claim';
  exception when others then if sqlerrm<>'bonus_unavailable' then raise;end if;end;
  update private.lixi_wallets set bonus_day=bonus_day-1 where user_id=b;
  perform public.lixi_play('bonus',v+2,gen_random_uuid());
  update private.lixi_wallets set balance=100 where user_id=b;
  for n in 3..14 loop
    s:=public.lixi_play('draw',v+n,gen_random_uuid(),1+n%3);
  end loop;
  if jsonb_array_length(s->'history')<>10 or (s#>>'{history,0,revision}')::bigint<>v+15 then raise exception 'history';end if;
  update public.user_game_permissions set can_access=false where user_id=b and game_id=(select id from public.games where code='rut_tham');
  if (public.tet_game_menu()->>'draw')::boolean then raise exception 'menu after revocation'; end if;
  begin perform public.lixi_play(); raise exception 'access';
  exception when others then if sqlerrm<>'forbidden' then raise;end if;end;
end $$;
select true as passed;
rollback;
