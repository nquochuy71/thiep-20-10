begin;
do $test$
declare a uuid; b uuid; conf jsonb; v bigint;
begin
select id into a from public.profiles where role='admin' and is_active limit 1;
select id,to_jsonb(p) into b,conf from public.profiles p where role='player' and is_active limit 1;
if a is null or b is null then raise exception 'fixtures'; end if;
conf:=conf||'{"can_access":true,"can_pick_ticket":true,"can_change_mark_mode":true,"can_send_reactions":true,"can_clock":false,"can_tet":false,"can_wheel":true,"can_spin":true}'::jsonb;
perform set_config('request.jwt.claim.sub',a::text,true);
perform public.manage_player(b,'save',conf);
v:=(public.lucky_wheel()->>'revision')::bigint;
perform public.lucky_wheel('publish',v,jsonb_build_object('title','test','labels',array['A','B'],'colors',array['#123456','#234567'],'spinner',b));
perform public.manage_player(b,'save',conf||'{"can_wheel":false}'::jsonb);
if not (public.lucky_wheel()#>>'{room,canSpin}')::boolean then raise exception 'handoff'; end if;
perform set_config('request.jwt.claim.sub',b::text,true);
if (public.lucky_wheel('menu')->>'visible')::boolean or (public.thiep_check_active_profile()->>'can_clock')::boolean then raise exception 'access'; end if;
begin
  perform public.manage_player(b,'save',conf);
  raise exception 'unauthorized';
exception when others then if sqlerrm <> 'denied' then raise; end if; end;
perform set_config('request.jwt.claim.sub',a::text,true);
perform public.manage_player(b,'trash');
perform public.manage_player(b,'restore');
if exists(select from public.profiles where id=b and (removed_at is not null or is_active)) then raise exception 'restore'; end if;
end $test$;
rollback;
