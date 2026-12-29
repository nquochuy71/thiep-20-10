-- Keep the old deadline for a spin already in progress during deployment.
alter table wheel_private.room
  add column duration_seconds numeric not null default 7
    check (duration_seconds between 3 and 30 and duration_seconds=trunc(duration_seconds)),
  add column speed_rps numeric not null default 1
    check (speed_rps between 0.5 and 3 and mod(speed_rps,0.5)=0);
alter table wheel_private.room alter column duration_seconds set default 5;

create or replace function wheel_private.command(op text, expected bigint, config jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  manager boolean;
  viewer public.profiles;
  rev bigint;
  r wheel_private.room;
  visible boolean;
  allowed boolean;
  result jsonb;
  entropy bytea;
  sample_value integer;
  slots integer;
begin
  select * into viewer from public.profiles where id=uid and is_active;
  manager := viewer.role='admin';
  if uid is null or manager is null then raise exception 'inactive'; end if;

  if op in ('read','menu') then
    select revision into rev from public.wheel_signal for share;
  else
    select revision into rev from public.wheel_signal for update;
    if expected is distinct from rev then raise exception 'stale'; end if;
  end if;
  select * into r from wheel_private.room;
  if op='publish' and manager and r.singleton is null then
    r.duration_seconds := coalesce((config->>'duration')::numeric,5);
    r.speed_rps := coalesce((config->>'speed')::numeric,1);
    if r.duration_seconds not between 3 and 30 or r.duration_seconds <> trunc(r.duration_seconds)
       or r.speed_rps not between 0.5 and 3 or mod(r.speed_rps,0.5) <> 0
      then raise exception 'invalid_timing'; end if;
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
        and not exists(select from public.profiles where id=x and is_active and can_wheel and (x is distinct from r.spinner or can_spin)))
      or array_position(r.viewers,null) is not null
      then raise exception 'invalid'; end if;
    insert into wheel_private.room(title,labels,colors,viewers,spinner,duration_seconds,speed_rps)
      values(r.title,r.labels,r.colors,r.viewers,r.spinner,r.duration_seconds,r.speed_rps) returning * into r;
  elsif op='spin' and r.singleton and r.starts is null and
    ((r.spinner=uid and viewer.can_wheel and viewer.can_spin) or (r.spinner is null and manager)) then
    -- Keep only complete groups of equal size so every slot has the same probability.
    -- The lock on wheel_signal serializes competing spin requests.
    slots := cardinality(r.labels);
    loop
      entropy := extensions.gen_random_bytes(2);
      sample_value := get_byte(entropy,0) * 256 + get_byte(entropy,1);
      exit when sample_value < 65536 - mod(65536,slots);
    end loop;
    update wheel_private.room set starts=clock_timestamp()+interval '1.5 seconds',
      winner=mod(sample_value,slots) where singleton returning * into r;
  elsif op='next' and manager and clock_timestamp() >= r.starts+make_interval(secs => r.duration_seconds::double precision) then
    update wheel_private.room set starts=null,winner=null,turn=turn+1 where singleton returning * into r;
  elsif op='close' and manager and r.singleton
    and (r.starts is null or clock_timestamp() >= r.starts+make_interval(secs => r.duration_seconds::double precision)) then
    delete from wheel_private.room where singleton;
    r := null;
  elsif op is null or op not in ('read','menu') then
    raise exception 'denied';
  end if;
  if op not in ('read','menu') then
    update public.wheel_signal set revision=revision+1 where singleton returning revision into rev;
  end if;
  visible := manager or viewer.can_wheel and coalesce(uid=any(r.viewers) or r.spinner=uid,false);
  if op='menu' then return jsonb_build_object('visible',visible,'admin',manager,'clock',viewer.can_clock,'tet',viewer.can_tet,'loto',private.can_access_loto()); end if;
  allowed := coalesce(uid=r.spinner and viewer.can_spin,manager);
  if visible and r.singleton then
    result := jsonb_build_object('title',r.title,'labels',r.labels,'colors',r.colors,
      'duration',r.duration_seconds,'speed',r.speed_rps,
      'turn',r.turn,'start',extract(epoch from r.starts)*1000,'winner',r.winner,
      'canSpin',allowed,'delegated',r.spinner is not null);
  end if;
  return jsonb_build_object('admin',manager,'revision',rev,'room',result,
    'now',extract(epoch from clock_timestamp())*1000);
end $$;
