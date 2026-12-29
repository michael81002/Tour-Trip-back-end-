create extension if not exists pgcrypto;

create type public.app_role as enum ('customer', 'admin');
create type public.package_category as enum (
  'Wildlife Safaris',
  'Kilimanjaro Climbing',
  'Zanzibar Holidays',
  'Day Trips',
  'Cultural Tours',
  'Private Tours',
  'Honeymoon'
);
create type public.destination_category as enum (
  'National Park',
  'Game Reserve',
  'Beach',
  'City',
  'Mountain',
  'Island',
  'Cultural',
  'Other'
);
create type public.price_type as enum ('per person', 'per group', 'on request');
create type public.accommodation_type as enum (
  'Hotel',
  'Lodge',
  'Camp',
  'Guesthouse',
  'Resort',
  'Other'
);
create type public.booking_status as enum (
  'Pending',
  'Under Review',
  'Confirmed',
  'Rejected',
  'Cancelled',
  'Completed'
);
create type public.inquiry_status as enum ('New', 'In Progress', 'Responded', 'Closed');
create type public.custom_request_status as enum ('New', 'In Progress', 'Responded', 'Approved', 'Rejected', 'Closed');
create type public.payment_status as enum (
  'Pending',
  'Processing',
  'Successful',
  'Failed',
  'Refunded'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  phone_number text,
  country text,
  profile_image text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.app_role not null default 'customer',
  created_at timestamptz not null default now()
);

create table public.destinations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  category public.destination_category not null default 'Other',
  short_description text,
  full_description text,
  location text,
  region text,
  country text not null default 'Tanzania',
  latitude double precision,
  longitude double precision,
  best_time_to_visit text,
  recommended_duration text,
  main_image text,
  activities text[] not null default '{}',
  estimated_cost numeric(12,2),
  currency text not null default 'TZS',
  featured boolean not null default false,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.tour_packages (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  category public.package_category not null,
  short_description text,
  full_description text,
  duration_days integer,
  duration_nights integer,
  price numeric(12,2),
  currency text not null default 'TZS',
  price_type public.price_type not null default 'on request',
  min_travellers integer,
  max_travellers integer,
  main_image text,
  included_services text[] not null default '{}',
  excluded_services text[] not null default '{}',
  accommodation_details text,
  transport_details text,
  travel_interests text[] not null default '{}',
  featured boolean not null default false,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tour_packages_duration_check check (duration_days is null or duration_days > 0),
  constraint tour_packages_nights_check check (duration_nights is null or duration_nights >= 0),
  constraint tour_packages_price_check check (price is null or price >= 0),
  constraint tour_packages_travellers_check check (
    (min_travellers is null or min_travellers > 0)
    and (max_travellers is null or max_travellers > 0)
    and (min_travellers is null or max_travellers is null or min_travellers <= max_travellers)
  )
);

create table public.package_destinations (
  package_id uuid not null references public.tour_packages(id) on delete restrict,
  destination_id uuid not null references public.destinations(id) on delete restrict,
  sort_order integer not null default 0,
  primary key (package_id, destination_id)
);

create table public.package_itineraries (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.tour_packages(id) on delete cascade,
  day_number integer not null,
  title text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (package_id, day_number),
  constraint package_itineraries_day_check check (day_number > 0)
);

create table public.accommodations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  type public.accommodation_type not null default 'Other',
  location text,
  facilities text[] not null default '{}',
  description text,
  estimated_price numeric(12,2),
  currency text not null default 'TZS',
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accommodations_price_check check (estimated_price is null or estimated_price >= 0)
);

create table public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  excerpt text,
  content text,
  featured_image text,
  category text,
  author_id uuid references public.profiles(id) on delete set null,
  published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.blog_post_destinations (
  post_id uuid not null references public.blog_posts(id) on delete cascade,
  destination_id uuid not null references public.destinations(id) on delete restrict,
  primary key (post_id, destination_id)
);

create table public.testimonials (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  country text,
  image text,
  review_text text not null,
  rating integer not null,
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint testimonials_rating_check check (rating between 1 and 5)
);

create table public.gallery (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  image_path text not null,
  category text,
  destination_id uuid references public.destinations(id) on delete set null,
  package_id uuid references public.tour_packages(id) on delete set null,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null,
  category text,
  sort_order integer not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  consent boolean not null default false,
  consent_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletter_consent_check check (consent = true)
);

create table public.website_settings (
  id boolean primary key default true check (id),
  company_name text not null,
  email text,
  phone text,
  whatsapp text,
  office_address text,
  logo text,
  facebook text,
  instagram text,
  youtube text,
  currency text not null default 'TZS',
  default_language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_reference text not null unique,
  customer_id uuid references auth.users(id) on delete set null,
  name text not null,
  email text not null,
  phone text,
  country text,
  tour_package_id uuid references public.tour_packages(id) on delete restrict,
  destination_id uuid references public.destinations(id) on delete restrict,
  preferred_travel_date date,
  adults integer not null default 1,
  children integer not null default 0,
  accommodation_preference text,
  budget numeric(12,2),
  special_requests text,
  estimated_total_price numeric(12,2),
  currency text not null default 'TZS',
  status public.booking_status not null default 'Pending',
  consent_at timestamptz not null,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key),
  constraint bookings_travellers_check check (
    adults > 0
    and children >= 0
  ),
  constraint bookings_package_or_destination_check check (
    tour_package_id is not null or destination_id is not null
  )
);

create table public.booking_notes (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  note text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.booking_status_history (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  old_status public.booking_status,
  new_status public.booking_status not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);

create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text,
  country text,
  subject text,
  message text not null,
  status public.inquiry_status not null default 'New',
  admin_response text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.custom_tour_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text,
  country text,
  preferred_destination_ids uuid[] not null default '{}',
  start_date date,
  end_date date,
  travellers integer not null default 1,
  budget numeric(12,2),
  currency text not null default 'TZS',
  accommodation text,
  activities text[] not null default '{}',
  requirements text,
  status public.custom_request_status not null default 'New',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint custom_tour_requests_travellers_check check (travellers > 0),
  constraint custom_tour_requests_dates_check check (
    start_date is null or end_date is null or start_date <= end_date
  )
);

create table public.request_notes (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid references public.inquiries(id) on delete cascade,
  custom_request_id uuid references public.custom_tour_requests(id) on delete cascade,
  note text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint request_notes_one_target_check check (
    (inquiry_id is not null and custom_request_id is null)
    or (inquiry_id is null and custom_request_id is not null)
  )
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  payment_reference text not null unique,
  provider text,
  transaction_id text,
  amount numeric(12,2) not null,
  currency text not null,
  status public.payment_status not null default 'Pending',
  method text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_amount_check check (amount >= 0),
  unique (provider, transaction_id)
);

create table public.email_log (
  id uuid primary key default gen_random_uuid(),
  recipient text not null,
  template text not null,
  status text not null,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_log_attempts_check check (attempts >= 0)
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  record_type text not null,
  record_id uuid,
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

create index destinations_published_idx on public.destinations(published);
create index destinations_featured_idx on public.destinations(featured);
create index destinations_slug_idx on public.destinations(slug);
create index tour_packages_published_idx on public.tour_packages(published);
create index tour_packages_featured_idx on public.tour_packages(featured);
create index tour_packages_category_idx on public.tour_packages(category);
create index tour_packages_slug_idx on public.tour_packages(slug);
create index package_destinations_destination_id_idx on public.package_destinations(destination_id);
create index package_itineraries_package_id_idx on public.package_itineraries(package_id);
create index accommodations_published_idx on public.accommodations(published);
create index accommodations_slug_idx on public.accommodations(slug);
create index blog_posts_published_idx on public.blog_posts(published);
create index blog_posts_slug_idx on public.blog_posts(slug);
create index blog_post_destinations_destination_id_idx on public.blog_post_destinations(destination_id);
create index gallery_destination_id_idx on public.gallery(destination_id);
create index gallery_package_id_idx on public.gallery(package_id);
create index faqs_published_idx on public.faqs(published);
create index bookings_customer_id_idx on public.bookings(customer_id);
create index bookings_tour_package_id_idx on public.bookings(tour_package_id);
create index bookings_destination_id_idx on public.bookings(destination_id);
create index bookings_reference_idx on public.bookings(booking_reference);
create index bookings_customer_email_idx on public.bookings(email);
create index bookings_status_idx on public.bookings(status);
create index bookings_travel_date_idx on public.bookings(preferred_travel_date);
create index bookings_idempotency_key_idx on public.bookings(idempotency_key);
create index booking_notes_booking_id_idx on public.booking_notes(booking_id);
create index booking_status_history_booking_id_idx on public.booking_status_history(booking_id);
create index inquiries_status_idx on public.inquiries(status);
create index inquiries_email_idx on public.inquiries(email);
create index custom_requests_status_idx on public.custom_tour_requests(status);
create index custom_requests_email_idx on public.custom_tour_requests(email);
create index request_notes_inquiry_id_idx on public.request_notes(inquiry_id);
create index request_notes_custom_request_id_idx on public.request_notes(custom_request_id);
create index payments_booking_id_idx on public.payments(booking_id);
create index payments_status_idx on public.payments(status);
create index email_log_recipient_idx on public.email_log(recipient);
create index audit_log_actor_id_idx on public.audit_log(actor_id);
create index audit_log_occurred_at_idx on public.audit_log(occurred_at);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.email, '')
  )
  on conflict (id) do update
    set full_name = coalesce(excluded.full_name, public.profiles.full_name),
        email = coalesce(excluded.email, public.profiles.email);

  insert into public.user_roles (user_id, role)
  values (new.id, 'customer')
  on conflict (user_id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = auth.uid()
      and role = 'admin'
  );
$$;

create or replace function public.record_booking_status_history()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if old.status is distinct from new.status then
    if (old.status, new.status) not in (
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

    insert into public.booking_status_history (
      booking_id,
      old_status,
      new_status,
      changed_by
    )
    values (new.id, old.status, new.status, auth.uid());
  end if;

  return new;
end;
$$;

create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.id = old.id;
  new.email = old.email;
  new.created_at = old.created_at;
  return new;
end;
$$;

create trigger protect_profiles_before_update
before update on public.profiles
for each row execute function public.protect_profile_fields();

create trigger bookings_status_history
after update of status on public.bookings
for each row execute function public.record_booking_status_history();

create trigger set_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger set_destinations_updated_at
before update on public.destinations
for each row execute function public.set_updated_at();

create trigger set_tour_packages_updated_at
before update on public.tour_packages
for each row execute function public.set_updated_at();

create trigger set_package_itineraries_updated_at
before update on public.package_itineraries
for each row execute function public.set_updated_at();

create trigger set_accommodations_updated_at
before update on public.accommodations
for each row execute function public.set_updated_at();

create trigger set_blog_posts_updated_at
before update on public.blog_posts
for each row execute function public.set_updated_at();

create trigger set_testimonials_updated_at
before update on public.testimonials
for each row execute function public.set_updated_at();

create trigger set_gallery_updated_at
before update on public.gallery
for each row execute function public.set_updated_at();

create trigger set_faqs_updated_at
before update on public.faqs
for each row execute function public.set_updated_at();

create trigger set_newsletter_updated_at
before update on public.newsletter_subscribers
for each row execute function public.set_updated_at();

create trigger set_settings_updated_at
before update on public.website_settings
for each row execute function public.set_updated_at();

create trigger set_bookings_updated_at
before update on public.bookings
for each row execute function public.set_updated_at();

create trigger set_inquiries_updated_at
before update on public.inquiries
for each row execute function public.set_updated_at();

create trigger set_custom_requests_updated_at
before update on public.custom_tour_requests
for each row execute function public.set_updated_at();

create trigger set_payments_updated_at
before update on public.payments
for each row execute function public.set_updated_at();

create trigger set_email_log_updated_at
before update on public.email_log
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.destinations enable row level security;
alter table public.tour_packages enable row level security;
alter table public.package_destinations enable row level security;
alter table public.package_itineraries enable row level security;
alter table public.accommodations enable row level security;
alter table public.blog_posts enable row level security;
alter table public.blog_post_destinations enable row level security;
alter table public.testimonials enable row level security;
alter table public.gallery enable row level security;
alter table public.faqs enable row level security;
alter table public.newsletter_subscribers enable row level security;
alter table public.website_settings enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_notes enable row level security;
alter table public.booking_status_history enable row level security;
alter table public.inquiries enable row level security;
alter table public.custom_tour_requests enable row level security;
alter table public.request_notes enable row level security;
alter table public.payments enable row level security;
alter table public.email_log enable row level security;
alter table public.audit_log enable row level security;

-- Public read-only content
create policy "Published destinations are public"
on public.destinations for select using (published);
create policy "Published packages are public"
on public.tour_packages for select using (published);
create policy "Published package destinations are public"
on public.package_destinations for select using (
  exists (
    select 1 from public.tour_packages p
    where p.id = package_id and p.published
  )
);
create policy "Published package itineraries are public"
on public.package_itineraries for select using (
  exists (
    select 1 from public.tour_packages p
    where p.id = package_id and p.published
  )
);
create policy "Published accommodations are public"
on public.accommodations for select using (published);
create policy "Published blog posts are public"
on public.blog_posts for select using (published);
create policy "Published blog post destinations are public"
on public.blog_post_destinations for select using (
  exists (
    select 1 from public.blog_posts p
    where p.id = post_id and p.published
  )
);
create policy "Approved testimonials are public"
on public.testimonials for select using (approved);
create policy "Published gallery is public"
on public.gallery for select using (published);
create policy "Published FAQs are public"
on public.faqs for select using (published);
create policy "Public website settings"
on public.website_settings for select using (true);

-- Profiles and roles
create policy "Users can read own profile"
on public.profiles for select using (auth.uid() = id);
create policy "Users can update permitted profile fields"
on public.profiles for update using (auth.uid() = id)
with check (auth.uid() = id);

create policy "Users can read own role"
on public.user_roles for select using (auth.uid() = user_id);

-- Customer-owned records
create policy "Customers can read own bookings"
on public.bookings for select using (auth.uid() = customer_id);

create policy "Customers can read own payments"
on public.payments for select using (
  exists (
    select 1
    from public.bookings b
    where b.id = payments.booking_id
      and b.customer_id = auth.uid()
  )
);

-- Admin management policies
create policy "Admins manage profiles"
on public.profiles for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage roles"
on public.user_roles for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage destinations"
on public.destinations for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage packages"
on public.tour_packages for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage package destinations"
on public.package_destinations for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage itineraries"
on public.package_itineraries for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage accommodations"
on public.accommodations for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage blog posts"
on public.blog_posts for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage blog destinations"
on public.blog_post_destinations for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage testimonials"
on public.testimonials for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage gallery"
on public.gallery for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage FAQs"
on public.faqs for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage newsletter"
on public.newsletter_subscribers for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage settings"
on public.website_settings for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage bookings"
on public.bookings for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage booking notes"
on public.booking_notes for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins read booking history"
on public.booking_status_history for select using (public.is_admin());
create policy "Admins manage inquiries"
on public.inquiries for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage custom requests"
on public.custom_tour_requests for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage request notes"
on public.request_notes for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage payments"
on public.payments for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage email log"
on public.email_log for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins read audit log"
on public.audit_log for select using (public.is_admin());
