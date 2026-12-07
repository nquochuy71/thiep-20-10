alter table public.loto_sessions
  add column background_music_volume smallint not null default 30
  check (background_music_volume between 0 and 100);

create function public.admin_set_loto_background_volume(p_session_id bigint,p_volume smallint)
returns smallint language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_volume is null or p_volume not between 0 and 100 then
    raise exception 'invalid_music_volume' using errcode = '22023';
  end if;
  update public.loto_sessions set background_music_volume = p_volume
  where id = p_session_id and status in ('waiting','playing','paused');
  if not found then raise exception 'loto_session_not_open'; end if;
  return p_volume;
end;
$$;

revoke execute on function public.admin_set_loto_background_volume(bigint,smallint) from public, anon;
grant execute on function public.admin_set_loto_background_volume(bigint,smallint) to authenticated;
