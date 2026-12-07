-- AlignMD — 0020 self-serve roles
-- Run after 0019. Idempotent — safe to re-run.
--
-- Public signup must not become staff. The previous handle_new_user() made
-- the first account admin and every later account a recruiter, which is
-- full CRM access. Staff roles now come only from auth.users.raw_app_meta_data
-- ->> 'invited_role' (set by an admin invite). User-editable metadata can
-- choose a portal (clinician or facility) and nothing else.
--
-- Apply this file to the live database by hand. Do not run it from CI.
--
-- Find existing self-serve recruiter accounts (invites did not exist before
-- this migration, so a recruiter with no invited_role signed up on their own
-- or was later assigned that role on /team):
--
--   select au.id, au.email, au.full_name, au.role, au.created_at
--   from public.app_users au
--   join auth.users u on u.id = au.id
--   where au.role = 'recruiter'
--     and coalesce(u.raw_app_meta_data ->> 'invited_role', '') = ''
--   order by au.created_at;

alter table public.app_users
  alter column role set default 'provider';

create or replace function handle_new_user() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invited text;
  audience text;
  assigned_role user_role;
  display_name text;
  facility_label text;
  new_facility uuid;
begin
  -- app_metadata only. raw_user_meta_data is writable by the signing-up user.
  invited := lower(btrim(coalesce(new.raw_app_meta_data ->> 'invited_role', '')));
  audience := lower(btrim(coalesce(new.raw_user_meta_data ->> 'audience', '')));

  if invited in (
    'admin',
    'recruiter',
    'credentialing_coordinator',
    'provider',
    'facility_contact'
  ) then
    assigned_role := invited::user_role;
  elsif audience = 'facility' then
    assigned_role := 'facility_contact';
  else
    -- Clinician, missing audience, and the first account. Never staff.
    assigned_role := 'provider';
  end if;

  display_name := nullif(btrim(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    ''
  )), '');
  facility_label := nullif(btrim(coalesce(
    new.raw_user_meta_data ->> 'facility_name',
    ''
  )), '');

  if display_name is null then
    display_name := coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'New user');
  end if;
  if facility_label is null then
    facility_label := display_name;
  end if;

  if assigned_role = 'facility_contact' then
    insert into public.facilities (name)
    values (facility_label)
    returning id into new_facility;
  end if;

  insert into public.app_users (id, email, full_name, role, facility_id)
  values (
    new.id,
    coalesce(new.email, ''),
    display_name,
    assigned_role,
    new_facility
  )
  on conflict (id) do nothing;

  if assigned_role = 'provider' then
    insert into public.providers (user_id, full_name, created_by)
    select new.id, display_name, new.id
    where not exists (
      select 1 from public.providers p where p.user_id = new.id
    );
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();
