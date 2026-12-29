create or replace function public.update_my_profile(
  p_full_name text default null,
  p_phone_number text default null,
  p_country text default null,
  p_profile_image text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.profiles
  set
    full_name = case
      when p_full_name is not null then left(p_full_name, 200)
      else full_name
    end,
    phone_number = case
      when p_phone_number is not null then left(p_phone_number, 50)
      else phone_number
    end,
    country = case
      when p_country is not null then left(p_country, 100)
      else country
    end,
    profile_image = case
      when p_profile_image is not null then left(p_profile_image, 2048)
      else profile_image
    end,
    updated_at = now()
  where id = auth.uid()
  returning * into v_profile;

  if v_profile.id is null then
    raise exception 'Profile not found';
  end if;

  return v_profile;
end;
$$;

create or replace function public.get_my_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select p.*
  from public.profiles p
  where p.id = auth.uid();
$$;

create or replace function public.get_my_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select r.role
  from public.user_roles r
  where r.user_id = auth.uid();
$$;

create or replace function public.protect_user_role_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can change user roles';
  end if;

  return case
    when tg_op = 'DELETE' then old
    else new
  end;
end;
$$;

create trigger protect_user_roles_before_insert
before insert on public.user_roles
for each row execute function public.protect_user_role_mutation();

create trigger protect_user_roles_before_update
before update on public.user_roles
for each row execute function public.protect_user_role_mutation();

create trigger protect_user_roles_before_delete
before delete on public.user_roles
for each row execute function public.protect_user_role_mutation();

revoke execute on function public.update_my_profile(text, text, text, text) from public, anon;
grant execute on function public.update_my_profile(text, text, text, text) to authenticated;

revoke execute on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

revoke execute on function public.get_my_role() from public, anon;
grant execute on function public.get_my_role() to authenticated;
