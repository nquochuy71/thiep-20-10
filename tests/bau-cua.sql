-- Use an idle test table. The transaction rolls back all test actions.
begin;
do $$
declare a uuid; b uuid; state jsonb; v bigint; points int; faces int[];
begin
select id into strict a from public.profiles where is_active and role='admin' limit 1;
select p.id into strict b from public.profiles p join public.user_game_permissions u on p.id=u.user_id join public.games g on g.id=u.game_id
  where p.is_active and p.role='player' and g.code='bau_cua' and u.can_access limit 1;
perform set_config('request.jwt.claim.sub',b::text,true);
state:=public.bau_play();
if state->>'round'<>'0' then raise exception 'room in use'; end if;
v:=(state->>'token')::bigint;
begin perform public.bau_play('open',v); raise exception 'player opened table';
exception when others then if sqlerrm<>'denied' then raise; end if; end;
perform set_config('request.jwt.claim.sub',a::text,true);
perform public.bau_play('open',v);
perform set_config('request.jwt.claim.sub',b::text,true);
begin perform public.bau_play('bet',v+1,array[90,90,0,0,0,0],0); raise exception 'overdraft';
exception when others then if sqlerrm<>'check_bet' then raise; end if; end;
perform public.bau_play('bet',v+1,array[10,10,10,10,10,10],0);
begin perform public.bau_play('bet',v+1,array[1,0,0,0,0,0],0); raise exception 'duplicate';
exception when others then if sqlerrm<>'check_bet' then raise; end if; end;
begin perform public.bau_play('shake',v+1); raise exception 'player shake';
exception when others then if sqlerrm<>'denied' then raise; end if; end;
perform set_config('request.jwt.claim.sub',a::text,true);
state:=public.bau_play('shake',v+1);
begin perform public.bau_play('next',v+2); raise exception 'skipped reveal';
exception when others then if sqlerrm<>'denied' then raise; end if; end;
select array_agg(x::int) into faces from jsonb_array_elements_text(state->'faces') x;
if cardinality(faces)<>3 or exists(select from unnest(faces) x where x not between 1 and 6) then raise exception 'invalid dice'; end if;
begin perform public.bau_play('shake',v+1); raise exception 'second shake';
exception when others then if sqlerrm<>'stale' then raise; end if; end;
perform set_config('request.jwt.claim.sub',b::text,true);
begin perform public.bau_play('bet',v+2,array[1,0,0,0,0,0],1); raise exception 'late bet';
exception when others then if sqlerrm<>'denied' then raise; end if; end;
state:=public.bau_play();
points:=70+10*(select count(distinct x) from unnest(faces) x);
if (state->>'points')::int<>points or (state->>'net')::int<>points-100 then raise exception 'scoring'; end if;
perform set_config('request.jwt.claim.sub',a::text,true);
update private.bau_table set reveal_at=clock_timestamp()-interval '1 second';
state:=public.bau_play('next',v+2);
if state->>'round'<>'2' or jsonb_array_length(state->'history')<>1 then raise exception 'next round'; end if;
state:=public.bau_play('close',v+3);
if state->>'round'<>'0' or jsonb_array_length(state->'leaders')<>0 or jsonb_array_length(state->'history')<>0
  then raise exception 'close did not reset'; end if;
end $$;
rollback;
