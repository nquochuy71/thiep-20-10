create function private.can_play_bau() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p join public.games g on g.code='bau_cua' and g.status='active'
    left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
    where p.id=auth.uid() and p.is_active and (p.role='admin' or u.can_access));
$$;
revoke all on function private.can_play_bau from public,anon;
grant execute on function private.can_play_bau to authenticated;

create or replace function private.thiep_check_active_profile()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid := auth.uid();
  v_profile jsonb;
begin
  select jsonb_build_object('id',id,'role',role,'is_active',true,
    'can_clock',can_clock,'can_tet',can_tet,'can_wheel',can_wheel,'can_loto',private.can_access_loto(),'can_bau',private.can_play_bau())
    into v_profile from public.profiles where id=v_user and is_active;
  if not found then return null; end if;
  update public.profiles set last_seen_at=clock_timestamp()
    where id=v_user and is_active and (last_seen_at is null or last_seen_at < clock_timestamp()-interval '30 seconds');
  return v_profile;
end $$;

create or replace function private.manage_player(target uuid, op text, settings jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  p public.profiles;
  access_ok boolean;
begin
  if auth.uid() is null or private.is_admin() is not true then raise exception 'denied'; end if;
  select * into p from public.profiles where id=target and role='player' for update;
  if not found then raise exception 'missing'; end if;
  if op='trash' and p.removed_at is null then
    update public.profiles set removed_at=now(),is_active=false where id=target;
  elsif op='restore' and p.removed_at is not null then
    update public.profiles set removed_at=null,is_active=false where id=target;
  elsif op='save' and p.removed_at is null then
    if coalesce(length(trim(settings->>'display_name')),0) not between 1 and 80 then raise exception 'invalid'; end if;
    update public.profiles set display_name=trim(settings->>'display_name'),
      is_active=(settings->>'is_active')::boolean,
      can_clock=(settings->>'can_clock')::boolean, can_tet=(settings->>'can_tet')::boolean,
      can_wheel=(settings->>'can_wheel')::boolean,
      can_spin=(settings->>'can_wheel')::boolean and (settings->>'can_spin')::boolean
      where id=target;
    if settings ? 'can_bau' then
      perform private.admin_set_user_game_permission(target,'bau_cua',(settings->>'can_bau')::boolean,false,1::smallint);
    end if;
    access_ok := (settings->>'can_access')::boolean;
    perform private.admin_set_user_game_permission(target,'loto_60',access_ok,
      access_ok and (settings->>'can_pick_ticket')::boolean,1::smallint);
    update public.user_game_permissions set can_send_reactions=(settings->>'can_send_reactions')::boolean,
      can_change_mark_mode=(settings->>'can_change_mark_mode')::boolean
      where user_id=target and game_id=(select id from public.games where code='loto_60');
  else raise exception 'invalid'; end if;
end $$;

create function public.tet_game_menu() returns jsonb language sql security invoker set search_path='' as $$
  select public.lucky_wheel('menu') || jsonb_build_object('bau',private.can_play_bau());
$$;
revoke all on function public.tet_game_menu from public,anon;
grant execute on function public.tet_game_menu to authenticated;

-- Only the version is broadcast. One shared table, with a new turn token on every phase change.
create table public.bau_signal (
  singleton boolean primary key default true check(singleton),
  revision bigint not null default 0
);
insert into public.bau_signal default values;
alter table public.bau_signal enable row level security;
revoke all on public.bau_signal from public,anon,authenticated;
grant select on public.bau_signal to authenticated;
create policy bau_updates on public.bau_signal for select to authenticated using ((select private.can_play_bau()));
alter publication supabase_realtime add table public.bau_signal;

create table private.bau_table (
  singleton boolean primary key default true check(singleton),
  token bigint not null default 0,
  round_no int not null default 0,
  reveal_at timestamptz,
  faces int[],
  history jsonb not null default '[]'
);
insert into private.bau_table default values;
create table private.bau_scores (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  points bigint not null default 100 check(points>=0),
  stake int[] not null default array[0,0,0,0,0,0],
  net int not null default 0,
  edit bigint not null default 0
);
alter table private.bau_table enable row level security;
alter table private.bau_scores enable row level security;
revoke all on private.bau_table,private.bau_scores from public,anon,authenticated;

create function private.bau_play(op text, expected bigint, bets int[], edit_no bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  host boolean;
  r private.bau_table;
  mine private.bau_scores;
  revision_no bigint;
  die integer;
  dice integer[] := '{}';
  previous jsonb;
  leaders jsonb;
  zeros constant int[] := array[0,0,0,0,0,0];
begin
  if actor is null or not private.can_play_bau() then raise exception 'forbidden'; end if;
  host := private.is_admin();
  if op='read' then
    select * into r from private.bau_table for share;
  else
    select * into r from private.bau_table for update;
    if expected is distinct from r.token then raise exception 'stale'; end if;
  end if;
  if op='open' and host and r.round_no=0 then
    update private.bau_table set round_no=1,token=token+1 where singleton returning * into r;
  elsif op='bet' and r.round_no>0 and r.reveal_at is null then
    if array_ndims(bets) is distinct from 1 or array_lower(bets,1)<>1 or cardinality(bets)<>6
       or exists(select from unnest(bets) x where x is null or x not between 0 and 100)
       then raise exception 'invalid_bet'; end if;
    insert into private.bau_scores(user_id) values(actor) on conflict do nothing;
    update private.bau_scores set stake=bets,edit=edit+1
      where user_id=actor and edit=edit_no and (select sum(x) from unnest(bets) x)<=least(points,100);
    if not found then raise exception 'check_bet'; end if;
  elsif op='shake' and host and r.round_no>0 and r.reveal_at is null then
    update private.bau_scores s set stake=zeros where not exists (
      select 1 from public.profiles p left join public.user_game_permissions u on u.user_id=p.id
        and u.game_id=(select id from public.games where code='bau_cua')
      where p.id=s.user_id and p.is_active and (p.role='admin' or u.can_access));
    if not exists(select 1 from private.bau_scores where stake<>zeros) then raise exception 'empty'; end if;
    -- 252 is divisible by six. Reject 252..255 so the six faces have equal probability.
    while cardinality(dice)<3 loop
      die := get_byte(extensions.gen_random_bytes(1),0);
      if die<252 then dice := array_append(dice,1+die%6); end if;
    end loop;
    update private.bau_scores s set net=(select sum(case when hits=0 then -amount else amount*hits end)
      from unnest(s.stake) with ordinality b(amount,face)
      cross join lateral (select count(*) as hits from unnest(dice) d where d=face) h);
    update private.bau_scores set points=points+net;
    select coalesce(jsonb_agg(value order by idx),'[]') into previous
      from jsonb_array_elements(r.history) with ordinality h(value,idx) where idx<8;
    update private.bau_table set token=token+1, faces=dice, reveal_at=clock_timestamp()+interval '4 seconds',
      history=jsonb_build_array(dice)||previous where singleton returning * into r;
  elsif op='next' and host and clock_timestamp()>=r.reveal_at then
    update private.bau_scores set stake=zeros,net=0,points=case when points=0 then 20 else points end;
    update private.bau_table set token=token+1,round_no=round_no+1,reveal_at=null,faces=null where singleton returning * into r;
  elsif op='close' and host and r.round_no>0 and (r.reveal_at is null or clock_timestamp()>=r.reveal_at) then
    delete from private.bau_scores;
    update private.bau_table set token=token+1,round_no=0,reveal_at=null,faces=null,history='[]' where singleton returning * into r;
  elsif op is distinct from 'read' then raise exception 'denied'; end if;

  if op<>'read' then
    update public.bau_signal set revision=revision+1 where singleton returning revision into revision_no;
  else
    select revision into revision_no from public.bau_signal;
  end if;
  select * into mine from private.bau_scores where user_id=actor;
  select coalesce(jsonb_agg(jsonb_build_object('name',p.display_name,'me',p.id=actor,
      'points',s.points,'net',s.net,'ready',s.stake<>zeros) order by s.points desc,p.username),'[]') into leaders
    from private.bau_scores s join public.profiles p on s.user_id=p.id and p.is_active;
  return jsonb_build_object('host',host,'token',r.token,'revision',revision_no,'round',r.round_no,
    'now',extract(epoch from clock_timestamp())*1000,'reveal',extract(epoch from r.reveal_at)*1000,
    'faces',r.faces,'history',r.history,'leaders',leaders,'points',coalesce(mine.points,100),
    'stake',coalesce(mine.stake,zeros),'net',coalesce(mine.net,0),'edit',coalesce(mine.edit,0));
end $$;

create function public.bau_play(op text default 'read',expected bigint default null,bets int[] default null,edit_no bigint default null)
returns jsonb language sql security invoker set search_path='' as $$
  select private.bau_play(op,expected,bets,edit_no);
$$;
revoke all on function private.bau_play,public.bau_play from public,anon;
grant execute on function private.bau_play,public.bau_play to authenticated;

update public.games set name='Bầu cua tôm cá',status='active' where code='bau_cua' and status='coming_soon';
