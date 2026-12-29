create or replace function public.get_my_bookings()
returns table (
  id uuid,
  booking_reference text,
  preferred_travel_date date,
  tour_package_id uuid,
  tour_title text,
  destination_id uuid,
  destination_name text,
  status public.booking_status,
  payment_status public.payment_status,
  currency text,
  estimated_total_price numeric,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    b.id,
    b.booking_reference,
    b.preferred_travel_date,
    b.tour_package_id,
    p.title as tour_title,
    b.destination_id,
    d.name as destination_name,
    b.status,
    (
      select pay.status
      from public.payments pay
      where pay.booking_id = b.id
      order by pay.created_at desc
      limit 1
    ) as payment_status,
    b.currency,
    b.estimated_total_price,
    b.created_at
  from public.bookings b
  left join public.tour_packages p on p.id = b.tour_package_id
  left join public.destinations d on d.id = b.destination_id
  where b.customer_id = auth.uid();
$$;

create or replace function public.update_booking_status_by_admin(
  p_booking_id uuid,
  p_new_status public.booking_status,
  p_note text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_old_status public.booking_status;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if v_booking.id is null then
    raise exception 'Booking not found';
  end if;

  v_old_status := v_booking.status;

  if (v_old_status, p_new_status) not in (
    ('Pending', 'Under Review'),
    ('Pending', 'Confirmed'),
    ('Pending', 'Rejected'),
    ('Pending', 'Cancelled'),
    ('Under Review', 'Confirmed'),
    ('Under Review', 'Rejected'),
    ('Under Review', 'Cancelled'),
    ('Confirmed', 'Completed'),
    ('Confirmed', 'Cancelled')
  ) then
    raise exception 'Invalid booking status transition';
  end if;

  update public.bookings
  set status = p_new_status,
      updated_at = now()
  where id = p_booking_id
  returning * into v_booking;

  if p_note is not null and btrim(p_note) <> '' then
    insert into public.booking_notes (booking_id, note, created_by)
    values (p_booking_id, left(btrim(p_note), 5000), auth.uid());
  end if;

  insert into public.audit_log (
    actor_id,
    action,
    record_type,
    record_id,
    details
  )
  values (
    auth.uid(),
    'booking.status_changed',
    'booking',
    p_booking_id,
    jsonb_build_object('old_status', v_old_status, 'new_status', p_new_status)
  );

  return v_booking;
end;
$$;

revoke execute on function public.get_my_bookings() from public, anon;
grant execute on function public.get_my_bookings() to authenticated;

revoke execute on function public.update_booking_status_by_admin(uuid, public.booking_status, text) from public, anon;
grant execute on function public.update_booking_status_by_admin(uuid, public.booking_status, text) to authenticated;

create or replace function public.get_admin_statistics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select jsonb_build_object(
    'total_bookings', (select count(*) from public.bookings),
    'pending_bookings', (select count(*) from public.bookings where status = 'Pending'),
    'confirmed_bookings', (select count(*) from public.bookings where status = 'Confirmed'),
    'cancelled_bookings', (select count(*) from public.bookings where status = 'Cancelled'),
    'completed_bookings', (select count(*) from public.bookings where status = 'Completed'),
    'customer_count', (
      select count(*)
      from public.user_roles
      where role = 'customer'
    ),
    'published_package_count', (select count(*) from public.tour_packages where published),
    'published_destination_count', (select count(*) from public.destinations where published),
    'status_distribution', (
      select coalesce(jsonb_object_agg(status, count), '{}'::jsonb)
      from (
        select status, count(*) as count
        from public.bookings
        group by status
      ) s
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke execute on function public.get_admin_statistics() from public, anon;
grant execute on function public.get_admin_statistics() to authenticated;
