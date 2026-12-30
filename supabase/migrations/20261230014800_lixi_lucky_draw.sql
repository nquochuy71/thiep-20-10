-- Personal Tet envelopes. The existing game trigger also seeds account permissions.
insert into public.games (code,name,subtitle,description,icon,theme_color,route_path,status,sort_order)
values ('rut_tham','Rút thăm may mắn','Mở lì xì · 5 xu mỗi lượt','Chọn một bao lì xì để nhận xu vui ngày Tết.',
        'gift','#ba2925','/rut-tham','active',4);

create function private.can_draw_lixi() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p join public.games g on g.code='rut_tham' and g.status='active'
    left join public.user_game_permissions u on u.game_id=g.id and u.user_id=p.id
    where p.id=auth.uid() and p.is_active and (p.role='admin' or u.can_access));
$$;
revoke all on function private.can_draw_lixi from public,anon;
grant execute on function private.can_draw_lixi to authenticated;

create or replace function private.thiep_check_active_profile()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid := auth.uid();
  v_profile jsonb;
begin
  select jsonb_build_object('id',id,'role',role,'is_active',true,
    'can_clock',can_clock,'can_tet',can_tet,'can_wheel',can_wheel,'can_loto',private.can_access_loto(),'can_bau',private.can_play_bau(),
    'can_draw',private.can_draw_lixi())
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
    if settings ? 'can_draw' then
      perform private.admin_set_user_game_permission(target,'rut_tham',coalesce((settings->>'can_draw')::boolean,false),false,1::smallint);
    end if;
    access_ok := (settings->>'can_access')::boolean;
    perform private.admin_set_user_game_permission(target,'loto_60',access_ok,
      access_ok and (settings->>'can_pick_ticket')::boolean,1::smallint);
    update public.user_game_permissions set can_send_reactions=(settings->>'can_send_reactions')::boolean,
      can_change_mark_mode=(settings->>'can_change_mark_mode')::boolean
      where user_id=target and game_id=(select id from public.games where code='loto_60');
  else raise exception 'invalid'; end if;
end $$;

create or replace function public.tet_game_menu() returns jsonb language sql security invoker set search_path='' as $$
  select public.lucky_wheel('menu') || jsonb_build_object('bau',private.can_play_bau(),'draw',private.can_draw_lixi());
$$;
revoke all on function public.tet_game_menu from public,anon;
grant execute on function public.tet_game_menu to authenticated;

-- No direct table access, including from authenticated clients. Only the RPC writes.
create table private.lixi_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance bigint not null default 50 check(balance>=0),
  revision bigint not null default 0,
  draws bigint not null default 0,
  bonus_day date
);
create table private.lixi_receipts (
  user_id uuid not null references private.lixi_wallets(user_id) on delete cascade,
  revision bigint not null,
  request_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  packet smallint,
  fee smallint not null,
  reward smallint not null,
  balance bigint not null check(balance>=0),
  primary key(user_id,revision),
  unique(user_id,request_id),
  check ((packet is null and fee=0 and reward=15)
    or (packet is not null and packet between 1 and 3 and fee=5 and reward in (1,2,5,10,20,50)))
);
alter table private.lixi_wallets enable row level security;
alter table private.lixi_receipts enable row level security;
revoke all on private.lixi_wallets,private.lixi_receipts from public,anon,authenticated;

-- Both the published probabilities and the random sampler use these same 100 tickets.
create function private.lixi_prizes() returns table(reward int, chance int)
language sql immutable set search_path='' as $$
  values (1,30),(2,25),(5,25),(10,15),(20,4),(50,1);
$$;
create function private.lixi_prize(ticket int) returns int
language sql immutable set search_path='' as $$
  select p.reward from (
    select reward,sum(chance) over(order by reward) as upper_bound from private.lixi_prizes()
  ) p where ticket between 0 and 99 and ticket < upper_bound order by upper_bound limit 1;
$$;
revoke all on function private.lixi_prizes(),private.lixi_prize(int) from public,anon,authenticated;

create function private.lixi_play(op text, expected bigint, request_id uuid, packet int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  w private.lixi_wallets;
  receipt private.lixi_receipts;
  today date;
  sample int;
  cost constant int := 5;
  bonus constant int := 15;
  prize int;
  history jsonb;
  prizes jsonb;
begin
  if actor is null or not private.can_draw_lixi() then raise exception 'forbidden'; end if;
  if op is null or op not in ('read','draw','bonus') then raise exception 'invalid'; end if;
  if op<>'read' and (request_id is null or expected is null or
    (op='draw' and (packet is null or packet not between 1 and 3)) or
    (op='bonus' and packet is not null)) then raise exception 'invalid'; end if;

  insert into private.lixi_wallets(user_id) values(actor) on conflict do nothing;
  -- Serialize only this player's wallet. Even a duplicate from another tab must
  -- observe the committed revision before it can spend or claim a bonus.
  select * into strict w from private.lixi_wallets where user_id=actor for update;
  today := (clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  if request_id is not null then
    select * into receipt from private.lixi_receipts r
      where r.user_id=actor and r.request_id=lixi_play.request_id;
  end if;
  if op<>'read' and receipt.request_id is null then
    if expected<>w.revision then raise exception 'stale'; end if;
    if op='draw' then
      if w.balance<cost then raise exception 'insufficient'; end if;
      -- 200 is a multiple of 100. Discard the tail to avoid modulo bias.
      loop
        sample := get_byte(extensions.gen_random_bytes(1),0);
        exit when sample<200;
      end loop;
      prize := private.lixi_prize(sample%100);
      update private.lixi_wallets set balance=balance-cost+prize,draws=draws+1,revision=revision+1
        where user_id=actor returning * into w;
    else
      if w.balance>=cost or w.bonus_day=today then raise exception 'bonus_unavailable'; end if;
      prize := bonus;
      update private.lixi_wallets set balance=balance+bonus,bonus_day=today,revision=revision+1
        where user_id=actor returning * into w;
    end if;
    insert into private.lixi_receipts(user_id,revision,request_id,packet,fee,reward,balance)
      values(actor,w.revision,request_id,packet,case when op='draw' then cost else 0 end,prize,w.balance)
      returning * into receipt;
  end if;

  select jsonb_agg(to_jsonb(item) order by item.revision desc) into history from (
    select r.revision,r.created_at,r.packet,r.fee,r.reward,r.balance
    from private.lixi_receipts r where r.user_id=actor order by r.revision desc limit 10
  ) item;
  select jsonb_agg(to_jsonb(p) order by p.reward desc) into prizes from private.lixi_prizes() p;
  return jsonb_build_object(
    'revision',w.revision,'balance',w.balance,'draws',w.draws,'fee',cost,'bonus',bonus,
    'can_bonus',w.balance<cost and w.bonus_day is distinct from today,
    'reset_ms',extract(epoch from ((today+1)::timestamp at time zone 'Asia/Ho_Chi_Minh') - clock_timestamp())*1000,
    'prizes',prizes,'history',coalesce(history,'[]'::jsonb),
    'receipt',case when receipt.request_id is not null then to_jsonb(receipt)-'user_id'-'request_id' end);
end $$;

create function public.lixi_play(op text default 'read',expected bigint default null,
  request_id uuid default null,packet int default null)
returns jsonb language sql security invoker set search_path='' as $$
  select private.lixi_play(op,expected,request_id,packet);
$$;
revoke all on function private.lixi_play,public.lixi_play from public,anon;
grant execute on function private.lixi_play,public.lixi_play to authenticated;
