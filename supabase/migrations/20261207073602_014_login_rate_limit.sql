create table private.thiep_login_windows (
  bucket text primary key check (bucket ~ '^[a-f0-9]{64}$'),
  attempts jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null
);
create index thiep_login_windows_expires on private.thiep_login_windows (expires_at);
alter table private.thiep_login_windows enable row level security;
revoke all on private.thiep_login_windows from public, anon, authenticated;

-- Reserve before contacting Auth so parallel requests cannot all pass the check.
-- A successful credential check releases only its own reservation.
create function public.thiep_reserve_login(p_bucket text,p_attempt uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz;
  v_slots jsonb;
  v_oldest timestamptz;
begin
  loop
    insert into private.thiep_login_windows(bucket,expires_at)
      values(p_bucket,clock_timestamp()+interval '1 minute') on conflict (bucket) do nothing;
    select attempts into v_slots from private.thiep_login_windows where bucket=p_bucket for update;
    exit when found;
  end loop;
  v_now := clock_timestamp();

  select coalesce(jsonb_object_agg(key,value),'{}'::jsonb),min(value::timestamptz)
  into v_slots,v_oldest from jsonb_each_text(v_slots) where value::timestamptz > v_now-interval '1 minute';
  if (select count(*) from jsonb_object_keys(v_slots)) >= 5 then
    return greatest(1,ceil(extract(epoch from v_oldest+interval '1 minute'-v_now)))::integer;
  end if;
  update private.thiep_login_windows set attempts=v_slots||jsonb_build_object(p_attempt::text,v_now),
    expires_at=v_now+interval '1 minute' where bucket=p_bucket;
  return 0;
end;
$$;

create function public.thiep_release_login(p_bucket text,p_attempt uuid)
returns void language sql security definer set search_path = ''
as $$
  update private.thiep_login_windows set attempts=attempts-p_attempt::text where bucket=p_bucket;
$$;
revoke execute on function public.thiep_reserve_login(text,uuid), public.thiep_release_login(text,uuid)
  from public, anon, authenticated;
grant execute on function public.thiep_reserve_login(text,uuid), public.thiep_release_login(text,uuid) to service_role;

select cron.schedule('thiep-prune-login-windows','* * * * *',$cron$
  delete from private.thiep_login_windows where expires_at < clock_timestamp()-interval '1 minute';
  delete from cron.job_run_details where end_time < now()-interval '1 day'
    and jobid=(select jobid from cron.job where jobname='thiep-prune-login-windows');
$cron$);
