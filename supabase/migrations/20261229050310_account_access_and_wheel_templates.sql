alter table public.profiles
  add column can_clock boolean not null default true,
  add column can_tet boolean not null default true,
  add column can_wheel boolean not null default true,
  add column can_spin boolean not null default true,
  add column removed_at timestamptz,
  add constraint trash_inactive check (removed_at is null or (not is_active and role='player'));

create table public.wheel_templates (
  id uuid primary key default gen_random_uuid(),
  config jsonb not null check (jsonb_typeof(config)='object' and octet_length(config::text)<200000),
  updated_at timestamptz not null default now()
);
alter table public.wheel_templates enable row level security;
revoke all on public.wheel_templates from anon, public, authenticated;
grant select,insert,update,delete on public.wheel_templates to authenticated;
create policy admin_templates on public.wheel_templates for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create trigger template_time before update on public.wheel_templates
  for each row execute function public.set_updated_at();

create or replace function private.thiep_check_active_profile()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid := auth.uid();
  v_profile jsonb;
begin
  select jsonb_build_object('id',id,'role',role,'is_active',true,
    'can_clock',can_clock,'can_tet',can_tet,'can_wheel',can_wheel,'can_loto',private.can_access_loto())
    into v_profile from public.profiles where id=v_user and is_active;
  if not found then return null; end if;
  update public.profiles set last_seen_at=clock_timestamp()
    where id=v_user and is_active and (last_seen_at is null or last_seen_at < clock_timestamp()-interval '30 seconds');
  return v_profile;
end $$;

create function private.manage_player(target uuid, op text, settings jsonb)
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
    access_ok := (settings->>'can_access')::boolean;
    perform private.admin_set_user_game_permission(target,'loto_60',access_ok,
      access_ok and (settings->>'can_pick_ticket')::boolean,1::smallint);
    update public.user_game_permissions set can_send_reactions=(settings->>'can_send_reactions')::boolean,
      can_change_mark_mode=(settings->>'can_change_mark_mode')::boolean
      where user_id=target and game_id=(select id from public.games where code='loto_60');
  else raise exception 'invalid'; end if;
end $$;
create function public.manage_player(target uuid, op text, settings jsonb default null)
returns void language sql security invoker set search_path='' as $$
  select private.manage_player(target,op,settings)
$$;
revoke all on function private.manage_player, public.manage_player from public,anon;
grant execute on function private.manage_player, public.manage_player to authenticated;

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
    insert into wheel_private.room(title,labels,colors,viewers,spinner)
      values(r.title,r.labels,r.colors,r.viewers,r.spinner) returning * into r;
  elsif op='spin' and r.singleton and r.starts is null and
    ((r.spinner=uid and viewer.can_wheel and viewer.can_spin) or (r.spinner is null and manager)) then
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
  visible := manager or viewer.can_wheel and coalesce(uid=any(r.viewers) or r.spinner=uid,false);
  if op='menu' then return jsonb_build_object('visible',visible,'admin',manager,'clock',viewer.can_clock,'tet',viewer.can_tet,'loto',private.can_access_loto()); end if;
  allowed := coalesce(uid=r.spinner and viewer.can_spin,manager);
  if visible and r.singleton then
    result := jsonb_build_object('title',r.title,'labels',r.labels,'colors',r.colors,
      'turn',r.turn,'start',extract(epoch from r.starts)*1000,'winner',r.winner,
      'canSpin',allowed,'delegated',r.spinner is not null);
  end if;
  return jsonb_build_object('admin',manager,'revision',rev,'room',result,
    'now',extract(epoch from clock_timestamp())*1000);
end $$;

-- Withdraw active invitations immediately. An unavailable spinner hands control back to admin.
create function wheel_private.withdraw_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.wheel_signal for update;
  update wheel_private.room set
    viewers=case when new.is_active and new.can_wheel then viewers else array_remove(viewers,new.id) end,
    spinner=case when spinner=new.id then null else spinner end
    where new.id=any(viewers) or new.id=spinner;
  if found then update public.wheel_signal set revision=revision+1 where singleton; end if;
  return new;
end $$;
revoke all on function wheel_private.withdraw_access from public,anon,authenticated;
create trigger wheel_withdraw after update of is_active,can_wheel,can_spin on public.profiles
for each row when ((old.is_active and not new.is_active) or (old.can_wheel and not new.can_wheel)
  or (old.can_spin and not new.can_spin)) execute function wheel_private.withdraw_access();
