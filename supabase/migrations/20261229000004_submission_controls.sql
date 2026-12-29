create table public.submission_rate_limits (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null,
  endpoint text not null,
  window_started timestamptz not null,
  request_count integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (key_hash, endpoint, window_started)
);

create index submission_rate_limits_lookup_idx
on public.submission_rate_limits(key_hash, endpoint, window_started);

alter table public.submission_rate_limits enable row level security;

create or replace function public.consume_submission_quota(
  p_key_hash text,
  p_endpoint text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.submission_rate_limits (
    key_hash,
    endpoint,
    window_started,
    request_count,
    updated_at
  )
  values (p_key_hash, p_endpoint, v_window, 1, now())
  on conflict (key_hash, endpoint, window_started)
  do update set
    request_count = public.submission_rate_limits.request_count + 1,
    updated_at = now()
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke execute on function public.consume_submission_quota(text, text, integer, integer) from public, anon, authenticated;
