<<<<<<< HEAD
# Tanzania Tourism Backend

This repository is the backend foundation for the Tanzania Tourism application.

## Phase 1: Database and RLS

The first migration creates the PostgreSQL schema, enums, foreign keys, indexes,
updated-at and status-history triggers, and Row Level Security policies.

Run it in the Supabase SQL editor or with the Supabase CLI:

```powershell
supabase db push
```

Do not apply migrations to a production project until the project reference and
environment have been confirmed.

## Missing configuration

- Supabase project reference and environment
- Supabase publishable and service-role credentials
- Frontend repository or existing frontend source
- Email provider credentials
- Payment provider credentials
- Configured WhatsApp number
- First-admin creation decision

## Phase 2: Auth and roles

Supabase Auth should be configured with email verification and password recovery
enabled. The public registration flow must remain a customer registration and
must never write to `user_roles`.

Database protection now includes:

- Automatic customer profile and role creation for verified/new auth users
- Separate `profiles` and `user_roles` tables
- A database trigger preventing non-admin role changes
- Security-definer RPCs for reading/updating only permitted profile fields
- A database trigger preventing profile email and identity changes
- An admin role lookup helper

Run no SQL role changes until the target auth user exists and its email has been
verified. The first admin must be created through the trusted Supabase SQL Editor
by an environment owner:

```sql
update public.user_roles
set role = 'admin'
where user_id = '<verified-auth-user-uuid>';
```

Admin login protection must also enforce MFA in the frontend and dashboard
session configuration. MFA provider configuration is not possible until the real
Supabase project and credentials are available.

## Phase 3: Public content, search, and storage

The public search Edge Function is available at `public-search` and supports:

- `category`
- `destination`
- `duration`
- `min_price`
- `max_price`
- `currency`
- `interests`
- `featured`
- `page`
- `limit`

Responses use `{ data, pagination }` with server-side pagination. CORS is restricted
by the `ALLOWED_ORIGIN` Edge Function environment variable.

Public image buckets allow anonymous reads and admin writes. Customer avatars are
private and restricted to the authenticated owner. The `upload-image` Edge Function
validates authentication, role, MIME type, file size, bucket, and safe paths.

## Phase 4: Submissions and email

Public submissions use dedicated Edge Functions:

- `submit-booking`
- `submit-inquiry`
- `submit-custom-request`
- `newsletter-subscribe`

These functions use server-only credentials, durable IP/email rate limits,
honeypot and optional Cloudflare Turnstile spam checks, input validation,
published-record checks, Dar es Salaam future-date checks, server-side package
estimates, idempotency keys, and email audit logging. Failed email delivery does
not remove a saved booking or request.

## First-admin bootstrap

Public registration always creates a `customer` role. To create the first admin,
after the target user has registered, set the role manually by a privileged
Supabase SQL Editor identity:

```sql
update public.user_roles
set role = 'admin'
where user_id = '<verified-auth-user-uuid>';
```

## Local development defaults

- `PUBLIC_APP_URL=http://localhost:3000`
- `ALLOWED_ORIGIN=http://localhost:3000`
- `MOCK_RESEND=true`
- `MOCK_TURNSTILE=true`
- Resend, Turnstile, and payments remain disabled until explicitly configured

Mock email delivery writes `Mock Sent` entries to `email_log` and never calls
the provider.

## Phase 5: Dashboard and customer history

The scaffold includes:

- `customer-bookings`: authenticated customer booking history
- `admin-bookings`: admin search and status updates
- `admin-statistics`: admin summary counts and status distribution
- `export-csv`: formula-injection-safe admin booking export
- `update_booking_status_by_admin`: database-enforced admin and transition check

Customer RPC output excludes booking ownership fields and internal notes.

## Payment status

Payments are intentionally disabled. `payment-webhook` always returns `503`.
No payment provider, secret, or merchant credential is required for local
development.

## Backup and restore

Before launch, document the Supabase plan's Database, PITR, and Storage backup
coverage. Test one restore in a non-production project, including at least one
database row and one Storage object. Keep a restore runbook for database
migrations and bucket objects.

## Local validation

Run helper tests with Deno when available:

```powershell
deno test supabase/functions/_shared/submission_test.ts
```

Apply migrations only after a target project is supplied:

```powershell
supabase db push
```
=======
# Tour-Trip-B
>>>>>>> 8314f724aee2ed21b816cc56a6aeaf2e48187a14
