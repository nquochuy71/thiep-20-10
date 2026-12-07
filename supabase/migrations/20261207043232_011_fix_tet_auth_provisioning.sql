-- Auth inserts the account and then writes trusted app metadata in the same
-- transaction. At commit, read the saved row instead of the INSERT snapshot.
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_app_metadata jsonb;
  v_user_metadata jsonb;
  v_username text;
  v_role text;
  v_creator uuid;
begin
  select u.email, u.raw_app_meta_data, u.raw_user_meta_data
  into v_email, v_app_metadata, v_user_metadata
  from auth.users u
  where u.id = new.id;

  if not found then return null; end if;

  v_username := v_app_metadata ->> 'username';
  if v_app_metadata ->> 'role' = 'admin' then
    v_role := 'admin';
  elsif v_app_metadata ->> 'tet_provisioned' = 'true' then
    v_role := 'player';
    v_creator := (v_app_metadata ->> 'created_by')::uuid;
    if not exists (
      select 1 from public.profiles where id = v_creator and role = 'admin' and is_active
    ) then
      raise exception 'Only an active administrator can provision a player';
    end if;
  else
    raise exception 'An administrator must provision this account';
  end if;

  if v_username is null or v_username !~ '^[a-z0-9_.-]{3,32}$'
     or v_email is distinct from v_username || '@tet.local' then
    raise exception 'Invalid Tet account username';
  end if;

  insert into public.profiles (id, username, display_name, role, created_by)
  values (new.id, v_username,
    coalesce(nullif(trim(v_user_metadata ->> 'display_name'), ''), v_username),
    v_role, v_creator);

  return null;
end;
$$;

drop trigger on_auth_user_created on auth.users;
create constraint trigger on_auth_user_created
after insert on auth.users
deferrable initially deferred
for each row execute function private.handle_new_auth_user();
