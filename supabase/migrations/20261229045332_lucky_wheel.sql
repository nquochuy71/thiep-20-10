create schema wheel_private;
revoke all on schema wheel_private from public, anon, authenticated;
grant usage on schema wheel_private to authenticated;

-- Only a change notification is replicated. Audience and results stay private.
create table public.wheel_signal (
  singleton boolean primary key default true check(singleton),
  revision bigint not null default 0
);
insert into public.wheel_signal default values;
alter table public.wheel_signal enable row level security;
revoke all on public.wheel_signal from public, anon, authenticated;
grant select on public.wheel_signal to authenticated;
create policy wheel_notify on public.wheel_signal for select to authenticated
  using ((select auth.uid()) is not null);
alter publication supabase_realtime add table public.wheel_signal;

create table wheel_private.room (
  singleton boolean primary key default true check(singleton),
  title text not null,
  labels text[] not null,
  colors text[] not null,
  viewers uuid[] not null,
  spinner uuid,
  turn int not null default 1,
  starts timestamptz,
  winner int
);
alter table wheel_private.room enable row level security;
revoke all on wheel_private.room from public, anon, authenticated;

create function wheel_private.command(op text, expected bigint, config jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  manager boolean;
  rev bigint;
  r wheel_private.room;
  visible boolean;
  allowed boolean;
  result jsonb;
begin
  select role='admin' into manager from public.profiles where id=uid and is_active;
  if uid is null or manager is null then raise exception 'inactive'; end if;

  if op in ('read','menu') then
    select revision into rev from public.wheel_signal for share;
  else
    select revision into rev from public.wheel_signal for update;
    if expected is distinct from rev then raise exception 'stale'; end if;
  end if;
  select * into r from wheel_private.room;
  if op='publish' and manager and r.singleton is null then
    r.title := trim(config->>'title');
    r.labels := array(select trim(value) from jsonb_array_elements_text(config->'labels'));
    r.colors := array(select value from jsonb_array_elements_text(config->'colors'));
    r.spinner := (config->>'spinner')::uuid;
    r.viewers := array(select distinct value::uuid from jsonb_array_elements_text(config->'viewers'));
    if length(r.title) not between 1 and 80 or cardinality(r.labels) not between 2 and 100
      or cardinality(r.labels) <> cardinality(r.colors)
      or exists(select from unnest(r.labels) x where x is null or length(x) not between 1 and 60)
      or exists(select from unnest(r.colors) x where x is null or x !~ '^#[0-9a-fA-F]{6}$')
      or exists(select from unnest(array_append(r.viewers,r.spinner)) x where x is not null
        and not exists(select from public.profiles where id=x and is_active))
      or array_position(r.viewers,null) is not null
      then raise exception 'invalid'; end if;
    insert into wheel_private.room(title,labels,colors,viewers,spinner)
      values(r.title,r.labels,r.colors,r.viewers,r.spinner) returning * into r;
  elsif op='spin' and r.singleton and r.starts is null and
    (r.spinner=uid or (r.spinner is null and manager)) then
    update wheel_private.room set starts=clock_timestamp()+interval '1.5 seconds',
      winner=floor(random()*cardinality(labels))::int where singleton returning * into r;
  elsif op='next' and manager and clock_timestamp() >= r.starts+interval '7 seconds' then
    update wheel_private.room set starts=null,winner=null,turn=turn+1 where singleton returning * into r;
  elsif op='close' and manager and r.singleton then
    delete from wheel_private.room where singleton;
    r := null;
  elsif op is null or op not in ('read','menu') then
    raise exception 'denied';
  end if;
  if op not in ('read','menu') then
    update public.wheel_signal set revision=revision+1 where singleton returning revision into rev;
  end if;
  visible := manager or coalesce(uid=any(r.viewers) or r.spinner=uid,false);
  if op='menu' then return jsonb_build_object('visible',visible); end if;
  allowed := coalesce(uid=r.spinner,manager);
  if visible and r.singleton then
    result := jsonb_build_object('title',r.title,'labels',r.labels,'colors',r.colors,
      'turn',r.turn,'start',extract(epoch from r.starts)*1000,'winner',r.winner,
      'canSpin',allowed,'delegated',r.spinner is not null);
  end if;
  return jsonb_build_object('admin',manager,'revision',rev,'room',result,
    'now',extract(epoch from clock_timestamp())*1000);
end $$;
revoke all on function wheel_private.command from public, anon, authenticated;
grant execute on function wheel_private.command to authenticated;

create function public.lucky_wheel(op text default 'read', expected bigint default null, config jsonb default null)
returns jsonb language sql security invoker set search_path = ''
as $$ select wheel_private.command(op,expected,config) $$;
revoke all on function public.lucky_wheel from public, anon, authenticated;
grant execute on function public.lucky_wheel to authenticated;
