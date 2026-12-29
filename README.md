# Tanzania Tourism API

Node.js/Express backend for the privately owned Tanzania tour operator. Firebase
provides Authentication, Cloud Firestore, and Cloud Storage. Render hosts the
API.

## Architecture

- **Authentication:** Firebase Authentication issues ID tokens. Send each token
  to the API as `Authorization: Bearer <Firebase-ID-token>`.
- **Authorization:** Express verifies tokens with Firebase Admin. Admin access
  requires the server-managed `admin: true` custom claim and a Firebase MFA
  second-factor claim. Public users cannot change claims.
- **Database:** Firestore collections use camelCase names. The API uses Firebase
  Admin and Firestore security rules deny direct client reads/writes; use the API
  for app data.
- **Storage:** Firebase Storage holds public content images and private customer
  avatars. The API validates image MIME type, size, and ownership/admin scope.
- **Local mode:** `MOCK_BACKEND=true` enables an in-memory data store and
  `Bearer mock:<uid>:customer` / `Bearer mock:<uid>:admin` tokens only when
  `NODE_ENV` is not `production`. Mock data is discarded at process restart.
- **Email, spam checks, payments:** Resend and Turnstile default to mocked/disabled.
  Payments always return `503` until an approved provider workflow is implemented.

## Firestore data model

| Collection | Purpose |
| --- | --- |
| `profiles`, Firebase Auth custom claims | Customer profile fields and customer/admin roles |
| `destinations`, `tourPackages`, `packageDestinations`, `packageItineraries` | Published tourism content and package destinations/itineraries |
| `accommodations`, `blogPosts`, `blogPostDestinations`, `testimonials`, `gallery`, `faqs`, `websiteSettings` | Public site content/settings |
| `bookings`, `bookingReferences`, `bookingNotes`, `bookingStatusHistory` | Booking requests, unique references, internal notes, status audit |
| `inquiries`, `customTourRequests`, `requestNotes` | Public contact/custom itinerary submissions and internal notes |
| `newsletterSubscribers`, `newsletterUnsubscribeTokens` | Consent and one-time unsubscribe state |
| `payments` | Reserved for future verified transactions; disabled now |
| `emailLog`, `auditLog`, `submissionRateLimits` | Email attempts, admin audit, and rate limits |

Documents have generated IDs and `createdAt`/`updatedAt` timestamps where
applicable. The backend never accepts a price or booking status from a public
booking request. A booking starts `Pending`; it is not confirmed until an admin
confirms it. Revenue is derived only from successful payment documents linked to
confirmed/completed bookings; with payments disabled, no payment revenue is
reported.

## API outline

All responses use JSON except the admin CSV download.

### Public

- `GET /api/health`
- `GET /api/content/:collection?page=&limit=&category=&featured=&currency=&search=`
- `GET /api/content/:collection/:slug`
- Package search additionally supports `destinationId`, `duration`, `minPrice`,
  `maxPrice`, and comma-separated `interests`.
- `POST /api/bookings` (requires `Idempotency-Key`, consent, future date, and one
  published package or destination)
- `POST /api/inquiries`
- `POST /api/custom-tour-requests`
- `POST /api/newsletter` (requires consent)
- `POST /api/newsletter/unsubscribe` (one-time email token)
- `POST /api/payments/webhook` (disabled; returns 503)

### Authenticated customer

- `GET /api/profile`, `PATCH /api/profile`
- `POST /api/profile/avatar`, `DELETE /api/profile/avatar`
- `GET /api/my/bookings` (only bookings linked to the verified matching email)

Firebase Auth registration, email verification, sign-in, sign-out, and password
reset use Firebase's client Auth SDK. Admins must enroll in Firebase MFA.

### Admin (verified Firebase ID token + admin claim + MFA)

- `GET /api/admin/bookings?search=&status=&travelDate=&page=&limit=`
- `GET /api/admin/bookings/:id` (details, internal notes, status history)
- `PATCH /api/admin/bookings/:id/status`
- `POST /api/admin/bookings/:id/notes`
- `GET /api/admin/records/:collection`
- `PATCH /api/admin/records/:collection/:id`
- `POST /api/admin/records/:collection/:id/notes`
- `POST/PATCH/DELETE /api/admin/content/:collection[/:id]`
- `GET /api/admin/stats`
- `GET /api/admin/bookings.csv`
- `POST/DELETE /api/admin/uploads/:bucket`

Status transitions are enforced server-side. CSV output neutralizes formula
prefixes. Prefer unpublishing content rather than deleting records referenced by
bookings.

## Local development

Requirements: Node.js 20+ and npm.

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

The API listens on `http://localhost:10000`; the default allowed browser origin
and public app URL are `http://localhost:3000`. Health check:

```powershell
Invoke-RestMethod http://localhost:10000/api/health
```

In local mock mode, use a test header such as:

```text
Authorization: Bearer mock:local-customer:customer
```

For admin route testing use `Bearer mock:local-admin:admin`. This shortcut is
rejected whenever `NODE_ENV=production`.

## Firebase setup

1. Create a Firebase project and enable Firebase Authentication (email/password
   and email verification), Firestore, and Storage.
2. Provide Firebase Admin credentials locally using a service-account JSON file
   via `GOOGLE_APPLICATION_CREDENTIALS`, or set
   `FIREBASE_SERVICE_ACCOUNT_BASE64` to a base64-encoded service-account JSON.
   Never commit either credential.
3. Set `FIREBASE_PROJECT_ID` and `FIREBASE_STORAGE_BUCKET`.
4. Deploy rules from this repository with Firebase CLI:

   ```powershell
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```

5. Firestore rules deny direct client access to app data. Firebase Auth client
   operations are separate; the frontend calls this API for profile/content/
   booking data. Firebase Admin bypasses Firestore and Storage rules by design.

### First admin (one-time bootstrap)

Register the intended staff account through Firebase Auth, verify its email, and
enroll it in MFA. Then run the bootstrap from a trusted machine with Admin
credentials and the UID of that account:

```powershell
$env:FIRST_ADMIN_UID = "verified-firebase-auth-uid"
npm run set-first-admin
```

The script refuses to grant another account admin if an admin already exists.
The API derives admin authorization from the verified Firebase ID token claim;
the browser cannot assign its own claim.

## Email, Turnstile, and payments

- Default `MOCK_RESEND=true` records `Mock Sent` in `emailLog`, with no network
  request. To enable later, configure `RESEND_API_KEY`, `EMAIL_FROM`, then
  deliberately set `MOCK_RESEND=false`. Live delivery retries up to three times
  and records the final status/attempt count; submission records are persisted
  before email is attempted.
- Default `MOCK_TURNSTILE=true` skips external verification. To enable later,
  configure `TURNSTILE_SECRET_KEY` and set `MOCK_TURNSTILE=false`.
- `PAYMENTS_ENABLED=false`. Payment provider integration and webhook verification
  are intentionally not implemented or enabled.

## Render deployment

1. Push this repository to the Git provider and create a **Web Service** on
   Render from it.
2. Select the Node runtime, set **Build Command** to `npm install && npm run build`,
   and **Start Command** to `npm start`. Render injects `PORT`.
3. Set `NODE_ENV=production`, `MOCK_BACKEND=false`,
   `PUBLIC_APP_URL=https://<your-frontend-host>`,
   `ALLOWED_ORIGIN=https://<your-frontend-host>`, `FIREBASE_PROJECT_ID`, and
   `FIREBASE_STORAGE_BUCKET`.
4. Add `FIREBASE_SERVICE_ACCOUNT_BASE64` as a secret environment variable in
   Render. Use a least-privilege service account for Auth user lookup, Firestore,
   and Storage. Never put Admin credentials in frontend variables.
5. Keep `MOCK_RESEND=true`, `MOCK_TURNSTILE=true`, and
   `PAYMENTS_ENABLED=false` until those services are explicitly configured and
   approved.
6. Configure Render health check path `/api/health`, deploy, then verify the
   health response reports `backend: "firebase"`.
7. Configure Firebase Auth authorized domains and the frontend's Firebase web
   configuration. The frontend Firebase web config is public client configuration;
   the Admin service account remains server-side.

## Backup, restore, and privacy

Firebase backup, point-in-time recovery, export, and Storage object coverage
depend on the selected Google Cloud/Firebase plan and enabled services. Confirm
the current project's actual retention and billing configuration in Firebase /
Google Cloud before launch; this scaffold does not claim that backups are
configured. Test restoring a Firestore export and a Storage object into a
non-production project before launch. Apply applicable Tanzanian data protection
requirements, document retention/consent, and restrict service account access.

## Tests and current limitations

Run:

```powershell
npm test
npm run build
```

The local in-memory mock is for API wiring and validation only; it is not
persistent and is not suitable for deployment. Firebase emulator integration
tests and live Firebase/Render verification require project configuration.
