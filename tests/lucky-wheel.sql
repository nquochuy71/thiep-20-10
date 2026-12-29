-- Run on an idle test database as migration owner. Changes are rolled back.
begin;
do $test$
declare a uuid; b uuid; c uuid; s jsonb; t jsonb; v bigint;
begin
select id into a from public.profiles where is_active and role='admin' limit 1;
select id into b from public.profiles where is_active and role='player' limit 1;
select id into c from public.profiles where is_active and role='player' and id<>b limit 1;
if a is null or b is null or c is null then raise exception 'Need active admin and two players'; end if;
perform set_config('request.jwt.claim.sub',a::text,true);
v := (public.lucky_wheel()->>'revision')::bigint;
s:= public.lucky_wheel('publish',v,jsonb_build_object('title','test','labels',array['A','B'],'colors',array['#123456','#234567'],'spinner',b));
if (s#>>'{room,canSpin}')::boolean then raise exception 'delegation'; end if;
if s#>>'{room,duration}' is distinct from '5' or s#>>'{room,speed}' is distinct from '1' then raise exception 'defaults'; end if;
perform set_config('request.jwt.claim.sub',c::text,true);
if public.lucky_wheel() ->> 'room' is not null then raise exception 'privacy'; end if;
begin
perform public.lucky_wheel('spin',v+1);
raise exception 'permission';
exception when others then if sqlerrm <> 'denied' then raise; end if; end;
perform set_config('request.jwt.claim.sub',b::text,true);
s:=public.lucky_wheel('spin',v+1);
begin
  perform public.lucky_wheel('spin',v+1);
  raise exception 'duplicate spin';
exception when others then if sqlerrm <> 'stale' then raise; end if; end;
begin
  perform public.lucky_wheel('close',v+2);
  raise exception 'player closed room';
exception when others then if sqlerrm <> 'denied' then raise; end if; end;
perform set_config('request.jwt.claim.sub',a::text,true);
t:=public.lucky_wheel();
if t#>>'{room,winner}' is null or s#>>'{room,winner}' <> t#>>'{room,winner}' then raise exception 'winner'; end if;
begin
  perform public.lucky_wheel('next',v+2);
  raise exception 'early next';
exception when others then if sqlerrm <> 'denied' then raise; end if; end;
update wheel_private.room set starts=now()-interval '10 seconds';
perform public.lucky_wheel('next',v+2);
perform public.lucky_wheel('close',v+3);
begin
  perform public.lucky_wheel('publish',v+4,'{"duration":1,"speed":0}'::jsonb);
  raise exception 'invalid duration accepted';
exception when others then if sqlerrm <> 'invalid_timing' then raise; end if; end;
begin
  perform public.lucky_wheel('publish',v+4,'{"duration":5,"speed":3.5}'::jsonb);
  raise exception 'invalid speed accepted';
exception when others then if sqlerrm <> 'invalid_timing' then raise; end if; end;
perform public.lucky_wheel('publish',v+4,jsonb_build_object('title','test','labels',array['A','B','C'],
  'colors',array['#123456','#234567','#345678'],'viewers',array[c],'duration',20,'speed',2.5));
s:=public.lucky_wheel('spin',v+5,'{"duration":3,"speed":1,"winner":99}'::jsonb);
if s#>>'{room,duration}' is distinct from '20' or s#>>'{room,speed}' is distinct from '2.5'
  or (s#>>'{room,winner}')::int not between 0 and 2 then raise exception 'spin settings'; end if;
update wheel_private.room set starts=clock_timestamp()-interval '10 seconds';
begin
  perform public.lucky_wheel('next',v+6);
  raise exception 'early reset';
exception when others then if sqlerrm <> 'denied' then raise; end if; end;
begin
  perform public.lucky_wheel('close',v+6);
  raise exception 'early close';
exception when others then if sqlerrm <> 'denied' then raise; end if; end;
update wheel_private.room set starts=clock_timestamp()-interval '21 seconds';
perform public.lucky_wheel('next',v+6);
perform public.lucky_wheel('close',v+7);
end $test$;
rollback;
