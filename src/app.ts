import { randomBytes, createHash } from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Response } from "express";
import helmet from "helmet";
import multer from "multer";
import { auth, firebaseReady } from "./firebase.js";
import { authenticate, optionalAuthenticate, requireAdmin } from "./auth.js";
import { sendEmail, safeHtml } from "./email.js";
import { submissionRateLimit } from "./rateLimit.js";
import {
  backendReady,
  createDocument,
  createBookingIdempotent,
  deleteDocument,
  deleteUpload,
  getDocument,
  listDocuments,
  queryBookingsForCustomer,
  requireBackend,
  storeUpload,
  transitionBooking,
  updateDocument,
  upsertDocument,
} from "./store.js";
import type { AuthenticatedRequest, ContentCollection } from "./types.js";
import { contentCollections } from "./types.js";
import {
  allowedTransitions,
  bookingSchema,
  bookingStatus,
  customRequestSchema,
  inquirySchema,
  newsletterSchema,
  parseDateInTanzania,
} from "./validation.js";

const app = express();
const allowedOrigin = process.env.ALLOWED_ORIGIN || "http://localhost:3000";
const mockEnabled = process.env.MOCK_BACKEND === "true" && process.env.NODE_ENV !== "production";

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || origin === allowedOrigin) return callback(null, true);
    callback(new Error("Origin not allowed"));
  },
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));

app.use((error: unknown, _request: express.Request, response: Response, next: NextFunction) => {
  if (error instanceof SyntaxError && "body" in error) {
    response.status(400).json({ error: "Invalid JSON request body" });
    return;
  }
  next(error);
});

function asyncRoute(
  handler: (request: AuthenticatedRequest, response: Response) => Promise<unknown>,
) {
  return (request: AuthenticatedRequest, response: Response, next: NextFunction) => {
    Promise.resolve(handler(request, response)).catch(next);
  };
}

function publicError(error: unknown, response: Response) {
  if (error instanceof Error && error.message === "BACKEND_NOT_CONFIGURED") {
    response.status(503).json({ error: "Firebase backend is not configured" });
    return;
  }
  console.error(error);
  response.status(500).json({ error: "Internal server error" });
}

function safePage(value: unknown, fallback: number, max: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, 1), max) : fallback;
}

function pageResult<T>(rows: T[], page: number, limit: number) {
  const start = (page - 1) * limit;
  return {
    data: rows.slice(start, start + limit),
    pagination: {
      page,
      limit,
      total: rows.length,
      totalPages: Math.ceil(rows.length / limit),
    },
  };
}

async function checkSpam(request: express.Request): Promise<boolean> {
  if (process.env.MOCK_TURNSTILE !== "false") return true;
  const token = request.header("turnstile-token");
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!token || !secret) return false;
  const result = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response: token, remoteip: request.ip }),
  });
  return (await result.json()).success === true;
}

function reference(): string {
  const year = new Intl.DateTimeFormat("en", {
    timeZone: "Africa/Dar_es_Salaam",
    year: "numeric",
  }).format(new Date());
  return `TT-${year}-${randomBytes(6).toString("hex").toUpperCase()}`;
}

async function writeAudit(
  actorId: string,
  action: string,
  recordType: string,
  recordId: string,
  details: Record<string, unknown> = {},
) {
  await createDocument("auditLog", {
    actorId,
    action,
    recordType,
    recordId,
    details,
    occurredAt: new Date().toISOString(),
  });
}

app.get("/api/health", (_request, response) => {
  response.json({
    status: "ok",
    backend: firebaseReady ? "firebase" : mockEnabled ? "mock" : "unconfigured",
    paymentsEnabled: false,
  });
});

app.get("/api/content/:collection", asyncRoute(async (request, response) => {
  const collection = request.params.collection as ContentCollection;
  if (!contentCollections.includes(collection)) {
    response.status(404).json({ error: "Content collection not found" });
    return;
  }
  requireBackend();
  const filters: Record<string, unknown> = {};
  const filterable = ["category", "featured", "currency", "packageId"];
  if (collection !== "tourPackages") filterable.push("destinationId");
  for (const field of filterable) {
    const value = request.query[field];
    if (value !== undefined) filters[field] = field === "featured" ? value === "true" : String(value);
  }
  const requiresPublished = [
    "destinations",
    "tourPackages",
    "accommodations",
    "blogPosts",
    "gallery",
    "faqs",
  ].includes(collection);
  const rows = await listDocuments(collection, {
    filters: { ...filters, ...(requiresPublished ? { published: true } : {}) },
    search: typeof request.query.search === "string" ? request.query.search : undefined,
    searchFields: ["name", "title", "slug", "shortDescription", "description"],
    orderBy: "createdAt",
    limit: 5000,
  });
  let visibleRows = collection === "testimonials" ? rows.filter((row) => row.approved === true) : rows;
  if (["packageDestinations", "packageItineraries"].includes(collection)) {
    const packages = await listDocuments("tourPackages", { filters: { published: true }, limit: 5000 });
    const publishedIds = new Set(packages.map((item) => item.id));
    visibleRows = visibleRows.filter((row) => publishedIds.has(row.packageId));
  }
  if (collection === "blogPostDestinations") {
    const posts = await listDocuments("blogPosts", { filters: { published: true }, limit: 5000 });
    const publishedIds = new Set(posts.map((item) => item.id));
    visibleRows = visibleRows.filter((row) => publishedIds.has(row.postId));
  }
  if (collection === "tourPackages") {
    const duration = Number.parseInt(String(request.query.duration ?? ""), 10);
    if (Number.isInteger(duration) && duration > 0) {
      visibleRows = visibleRows.filter((row) => row.durationDays === duration);
    }
    const minimum = Number(request.query.minPrice);
    if (Number.isFinite(minimum)) visibleRows = visibleRows.filter((row) =>
      typeof row.price === "number" && row.price >= minimum
    );
    const maximum = Number(request.query.maxPrice);
    if (Number.isFinite(maximum)) visibleRows = visibleRows.filter((row) =>
      typeof row.price === "number" && row.price <= maximum
    );
    const interests = typeof request.query.interests === "string"
      ? request.query.interests.split(",").map((value) => value.trim()).filter(Boolean)
      : [];
    if (interests.length) {
      visibleRows = visibleRows.filter((row) =>
        interests.every((interest) => Array.isArray(row.travelInterests) && row.travelInterests.includes(interest))
      );
    }
    if (typeof request.query.destinationId === "string") {
      const links = await listDocuments("packageDestinations", {
        filters: { destinationId: request.query.destinationId },
        limit: 5000,
      });
      const ids = new Set(links.map((link) => link.packageId));
      visibleRows = visibleRows.filter((row) => ids.has(row.id));
    }
  }
  const page = safePage(request.query.page, 1, 100000);
  const limit = safePage(request.query.limit, 12, 100);
  response.json(pageResult(visibleRows, page, limit));
}));

app.get("/api/content/:collection/:slug", asyncRoute(async (request, response) => {
  const collection = request.params.collection as ContentCollection;
  if (!contentCollections.includes(collection)) {
    response.status(404).json({ error: "Content collection not found" });
    return;
  }
  const rows = await listDocuments(collection, { filters: { slug: request.params.slug, published: true }, limit: 10 });
  if (!rows[0]) {
    response.status(404).json({ error: "Content not found" });
    return;
  }
  response.json({ data: rows[0] });
}));

app.post("/api/bookings", optionalAuthenticate, submissionRateLimit(), asyncRoute(async (request, response) => {
  if (request.body?.website || request.body?.honeypot) {
    response.status(400).json({ error: "Request rejected" });
    return;
  }
  if (!(await checkSpam(request))) {
    response.status(403).json({ error: "Spam verification failed" });
    return;
  }
  const parsed = bookingSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Invalid booking data", details: parsed.error.flatten() });
    return;
  }
  const input = parsed.data;
  if (!parseDateInTanzania(input.preferredTravelDate)) {
    response.status(400).json({ error: "Preferred travel date must be in the future" });
    return;
  }

  let product: Record<string, unknown> | null = null;
  let collection = "destinations";
  if (input.tourPackageId) {
    collection = "tourPackages";
    product = await getDocument(collection, input.tourPackageId);
  } else if (input.destinationId) {
    product = await getDocument(collection, input.destinationId);
  }
  if (!product || product.published !== true) {
    response.status(404).json({ error: "Published tour package or destination not found" });
    return;
  }
  const travellerCount = input.adults + input.children;
  if (
    (typeof product.minTravellers === "number" && travellerCount < product.minTravellers) ||
    (typeof product.maxTravellers === "number" && travellerCount > product.maxTravellers)
  ) {
    response.status(400).json({ error: "Traveller count is outside the product limits" });
    return;
  }
  const price = typeof product.price === "number"
    ? product.price
    : typeof product.estimatedCost === "number" ? product.estimatedCost : null;
  const priceType = product.priceType;
  const estimate = price === null
    ? null
    : priceType === "per person" ? price * travellerCount
    : priceType === "per group" || collection === "destinations" ? price
    : null;

  const rawIdempotencyKey = request.header("idempotency-key") ??
    "";
  if (rawIdempotencyKey.length < 8 || rawIdempotencyKey.length > 128) {
    response.status(400).json({ error: "Idempotency-Key header (8-128 characters) is required" });
    return;
  }
  const idempotencyId = createHash("sha256").update(rawIdempotencyKey).digest("hex");
  const requestFingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const authUser = (request as AuthenticatedRequest).user;
  const customerId = authUser?.emailVerified && authUser.email?.toLowerCase() === input.email ? authUser.uid : null;
  let bookingResult: Awaited<ReturnType<typeof createBookingIdempotent>> | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const bookingReference = reference();
    try {
      bookingResult = await createBookingIdempotent(
        idempotencyId,
        bookingReference,
        requestFingerprint,
        {
          bookingReference,
          customerId,
          name: input.name,
          email: input.email,
          phone: input.phone ?? null,
          country: input.country ?? null,
          tourPackageId: input.tourPackageId ?? null,
          destinationId: input.destinationId ?? null,
          preferredTravelDate: input.preferredTravelDate,
          adults: input.adults,
          children: input.children,
          accommodationPreference: input.accommodationPreference ?? null,
          budget: input.budget ?? null,
          specialRequests: input.specialRequests ?? null,
          estimatedTotalPrice: estimate,
          currency: String(product.currency ?? "TZS"),
          status: "Pending",
          consentAt: new Date().toISOString(),
          idempotencyKey: idempotencyId,
        },
      );
      break;
    } catch (error) {
      if (error instanceof Error && error.message === "BOOKING_REFERENCE_COLLISION") continue;
      if (error instanceof Error && error.message === "IDEMPOTENCY_KEY_REUSED") {
        response.status(409).json({ error: "Idempotency-Key was already used for a different request" });
        return;
      }
      throw error;
    }
  }
  if (!bookingResult) {
    response.status(500).json({ error: "Could not allocate a unique booking reference" });
    return;
  }
  const { document, created } = bookingResult;

  if (created) {
    const packageName = String(product.title ?? product.name ?? "Tour");
    try {
      await sendEmail({
        recipient: input.email,
        subject: `Booking received - ${document.bookingReference}`,
        html: `<p>Dear ${safeHtml(input.name)},</p><p>Your request ${safeHtml(String(document.bookingReference))} for ${safeHtml(packageName)} on ${safeHtml(input.preferredTravelDate)} was received. It is not confirmed until an administrator confirms it.</p>`,
        template: "booking_received",
      });
      const settings = await listDocuments("websiteSettings", { limit: 1 });
      const adminEmail = settings[0]?.email;
      if (typeof adminEmail === "string") {
        await sendEmail({
          recipient: adminEmail,
          subject: `New booking ${document.bookingReference}`,
          html: `<p>${safeHtml(input.name)} (${safeHtml(input.email)}) requested ${safeHtml(packageName)} for ${safeHtml(input.preferredTravelDate)}.</p>`,
          template: "admin_new_booking",
        });
      }
    } catch (error) {
      console.error("Email log failed after booking persisted", error);
    }
  }
  response.status(created ? 201 : 200).json({
    data: { bookingReference: document.bookingReference },
  });
}));

app.post("/api/inquiries", submissionRateLimit(), asyncRoute(async (request, response) => {
  if (request.body?.website || request.body?.honeypot) {
    response.status(400).json({ error: "Request rejected" });
    return;
  }
  if (!(await checkSpam(request))) {
    response.status(403).json({ error: "Spam verification failed" });
    return;
  }
  const parsed = inquirySchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Invalid inquiry data", details: parsed.error.flatten() });
    return;
  }
  const input = parsed.data;
  await createDocument("inquiries", { ...input, status: "New", adminResponse: null });
  try {
    await sendEmail({
      recipient: input.email,
      subject: "We received your inquiry",
      html: `<p>Dear ${safeHtml(input.name)}, thank you for contacting our team. We will respond soon.</p>`,
      template: "inquiry_received",
    });
    const settings = await listDocuments("websiteSettings", { limit: 1 });
    if (typeof settings[0]?.email === "string") {
      await sendEmail({
        recipient: String(settings[0].email),
        subject: `New inquiry: ${input.subject ?? "General inquiry"}`,
        html: `<p>${safeHtml(input.name)} (${safeHtml(input.email)})</p><p>${safeHtml(input.message)}</p>`,
        template: "admin_new_inquiry",
      });
    }
  } catch (error) {
    console.error("Email log failed after inquiry persisted", error);
  }
  response.status(201).json({ data: { submitted: true } });
}));

app.post("/api/custom-tour-requests", submissionRateLimit(), asyncRoute(async (request, response) => {
  if (request.body?.website || request.body?.honeypot) {
    response.status(400).json({ error: "Request rejected" });
    return;
  }
  if (!(await checkSpam(request))) {
    response.status(403).json({ error: "Spam verification failed" });
    return;
  }
  const parsed = customRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Invalid custom tour request", details: parsed.error.flatten() });
    return;
  }
  const input = parsed.data;
  for (const destinationId of input.preferredDestinationIds) {
    const destination = await getDocument("destinations", destinationId);
    if (!destination || destination.published !== true) {
      response.status(400).json({ error: "Every preferred destination must be published" });
      return;
    }
  }
  await createDocument("customTourRequests", { ...input, status: "New" });
  try {
    await sendEmail({
      recipient: input.email,
      subject: "We received your custom tour request",
      html: `<p>Dear ${safeHtml(input.name)}, our team will review your itinerary request.</p>`,
      template: "custom_request_received",
    });
    const settings = await listDocuments("websiteSettings", { limit: 1 });
    if (typeof settings[0]?.email === "string") {
      await sendEmail({
        recipient: String(settings[0].email),
        subject: "New custom tour request",
        html: `<p>${safeHtml(input.name)} (${safeHtml(input.email)}) submitted a custom tour request.</p>`,
        template: "admin_new_custom_request",
      });
    }
  } catch (error) {
    console.error("Email log failed after custom request persisted", error);
  }
  response.status(201).json({ data: { submitted: true } });
}));

app.post("/api/newsletter", submissionRateLimit(), asyncRoute(async (request, response) => {
  if (request.body?.website || request.body?.honeypot) {
    response.status(400).json({ error: "Request rejected" });
    return;
  }
  if (!(await checkSpam(request))) {
    response.status(403).json({ error: "Spam verification failed" });
    return;
  }
  const parsed = newsletterSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Valid email and consent are required" });
    return;
  }
  const email = parsed.data.email;
  const id = createHash("sha256").update(email).digest("hex");
  const previousTokens = await listDocuments("newsletterUnsubscribeTokens", {
    filters: { subscriberId: id },
    limit: 500,
  });
  for (const previousToken of previousTokens) {
    await deleteDocument("newsletterUnsubscribeTokens", String(previousToken.id));
  }
  const unsubscribeToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(unsubscribeToken).digest("hex");
  await upsertDocument("newsletterSubscribers", id, {
    email,
    consent: true,
    consentAt: new Date().toISOString(),
    unsubscribedAt: null,
  });
  await createDocument("newsletterUnsubscribeTokens", {
    subscriberId: id,
    tokenHash,
    expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
  }, tokenHash);
  try {
    const unsubscribeUrl = `${process.env.PUBLIC_APP_URL ?? "http://localhost:3000"}/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
    await sendEmail({
      recipient: email,
      subject: "Newsletter subscription confirmed",
      html: `<p>You are subscribed to Tanzania Tourism updates.</p><p><a href="${safeHtml(unsubscribeUrl)}">Unsubscribe</a></p>`,
      template: "newsletter_subscribed",
    });
  } catch (error) {
    console.error("Email log failed after newsletter subscription", error);
  }
  response.status(201).json({ data: { subscribed: true } });
}));

app.post("/api/newsletter/unsubscribe", asyncRoute(async (request, response) => {
  const token = typeof request.body?.token === "string" ? request.body.token : "";
  if (token.length < 32 || token.length > 200) {
    response.status(400).json({ error: "Valid unsubscribe token is required" });
    return;
  }
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const tokenDoc = await getDocument("newsletterUnsubscribeTokens", tokenHash);
  if (!tokenDoc || new Date(String(tokenDoc.expiresAt)).getTime() <= Date.now()) {
    response.status(400).json({ error: "Unsubscribe token is invalid or expired" });
    return;
  }
  const subscriberId = String(tokenDoc.subscriberId);
  await updateDocument("newsletterSubscribers", subscriberId, {
    unsubscribedAt: new Date().toISOString(),
  });
  await deleteDocument("newsletterUnsubscribeTokens", tokenHash);
  response.json({ data: { unsubscribed: true } });
}));

app.get("/api/profile", authenticate, asyncRoute(async (request, response) => {
  const user = request.user!;
  let profile = await getDocument("profiles", user.uid);
  if (!profile) {
    profile = await createDocument("profiles", {
      fullName: "",
      email: user.email ?? null,
      phoneNumber: "",
      country: "",
      profileImage: null,
    }, user.uid);
  }
  response.json({ data: profile });
}));

app.patch("/api/profile", authenticate, asyncRoute(async (request, response) => {
  const allowed = ["fullName", "phoneNumber", "country"];
  const updates: Record<string, unknown> = {};
  for (const key of allowed) {
    if (typeof request.body?.[key] === "string") updates[key] = request.body[key].trim().slice(0, 200);
  }
  const profile = await updateDocument("profiles", request.user!.uid, updates);
  if (!profile) {
    response.status(404).json({ error: "Profile not found" });
    return;
  }
  response.json({ data: profile });
}));

app.get("/api/my/bookings", authenticate, asyncRoute(async (request, response) => {
  if (request.user!.emailVerified && request.user!.email) {
    const unlinked = await listDocuments("bookings", {
      filters: { email: request.user!.email.toLowerCase(), customerId: null },
      limit: 500,
    });
    for (const booking of unlinked) {
      if (booking.id) await updateDocument("bookings", String(booking.id), { customerId: request.user!.uid });
    }
  }
  const rows = await queryBookingsForCustomer(request.user!.uid);
  const data = await Promise.all(rows.map(async (booking) => {
    const payment = await listDocuments("payments", { filters: { bookingId: booking.id }, orderBy: "createdAt", limit: 1 });
    const tour = typeof booking.tourPackageId === "string"
      ? await getDocument("tourPackages", booking.tourPackageId)
      : null;
    const destination = typeof booking.destinationId === "string"
      ? await getDocument("destinations", booking.destinationId)
      : null;
    return {
      id: booking.id,
      bookingReference: booking.bookingReference,
      preferredTravelDate: booking.preferredTravelDate,
      tourPackageId: booking.tourPackageId,
      tourTitle: tour?.title ?? null,
      destinationId: booking.destinationId,
      destinationName: destination?.name ?? null,
      status: booking.status,
      paymentStatus: payment[0]?.status ?? null,
      currency: booking.currency,
      estimatedTotalPrice: booking.estimatedTotalPrice,
      createdAt: booking.createdAt,
    };
  }));
  response.json({ data });
}));

app.get("/api/admin/bookings", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const status = typeof request.query.status === "string" ? request.query.status : undefined;
  if (status && !bookingStatus.includes(status as typeof bookingStatus[number])) {
    response.status(400).json({ error: "Invalid booking status" });
    return;
  }
  const rows = await listDocuments("bookings", {
    filters: {
      ...(status ? { status } : {}),
      ...(typeof request.query.travelDate === "string" ? { preferredTravelDate: request.query.travelDate } : {}),
    },
    search: typeof request.query.search === "string" ? request.query.search : undefined,
    searchFields: ["bookingReference", "name", "email"],
    orderBy: "createdAt",
    limit: 5000,
  });
  response.json(pageResult(rows, safePage(request.query.page, 1, 10000), safePage(request.query.limit, 25, 100)));
}));

app.get("/api/admin/bookings/:id", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const booking = await getDocument("bookings", request.params.id);
  if (!booking) {
    response.status(404).json({ error: "Booking not found" });
    return;
  }
  const [notes, statusHistory] = await Promise.all([
    listDocuments("bookingNotes", { filters: { bookingId: request.params.id }, limit: 500 }),
    listDocuments("bookingStatusHistory", { filters: { bookingId: request.params.id }, limit: 500 }),
  ]);
  response.json({ data: { ...booking, notes, statusHistory } });
}));

app.patch("/api/admin/bookings/:id/status", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const status = request.body?.status;
  const note = typeof request.body?.note === "string" ? request.body.note : undefined;
  if (!bookingStatus.includes(status)) {
    response.status(400).json({ error: "Invalid booking status" });
    return;
  }
  const current = await getDocument("bookings", request.params.id);
  if (!current) {
    response.status(404).json({ error: "Booking not found" });
    return;
  }
  const transitions = allowedTransitions[String(current.status)] ?? [];
  if (!transitions.includes(status)) {
    response.status(409).json({ error: "Invalid booking status transition" });
    return;
  }
  const updated = await transitionBooking(
    request.params.id,
    String(current.status),
    status,
    request.user!.uid,
    note,
  );
  if (!updated) {
    response.status(409).json({ error: "Booking changed concurrently; reload and retry" });
    return;
  }
  try {
    await sendEmail({
      recipient: String(updated.email),
      subject: `Booking ${updated.bookingReference} updated`,
      html: `<p>Your booking ${safeHtml(String(updated.bookingReference))} is now ${safeHtml(status)}.</p>`,
      template: `booking_${status.toLowerCase().replaceAll(" ", "_")}`,
    });
  } catch (error) {
    console.error("Email log failed after status update", error);
  }
  response.json({ data: updated });
}));

const adminManagedCollections = [
  ...contentCollections,
  "inquiries",
  "customTourRequests",
  "newsletterSubscribers",
  "profiles",
] as const;

app.get("/api/admin/records/:collection", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const collection = request.params.collection;
  if (!adminManagedCollections.includes(collection as typeof adminManagedCollections[number])) {
    response.status(404).json({ error: "Collection not found" });
    return;
  }
  const rows = await listDocuments(collection, {
    search: typeof request.query.search === "string" ? request.query.search : undefined,
    searchFields: ["name", "title", "email", "subject", "status", "slug"],
    orderBy: "createdAt",
    limit: 5000,
  });
  response.json(pageResult(rows, safePage(request.query.page, 1, 10000), safePage(request.query.limit, 25, 100)));
}));

app.patch("/api/admin/records/:collection/:id", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const collection = request.params.collection;
  if (!adminManagedCollections.includes(collection as typeof adminManagedCollections[number])) {
    response.status(404).json({ error: "Collection not found" });
    return;
  }
  const protectedFields = new Set(["id", "createdAt", "updatedAt", "customerId", "actorId"]);
  const updates: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(request.body ?? {})) {
    if (!protectedFields.has(key)) updates[key] = value;
  }
  if (collection === "inquiries" && updates.status !== undefined &&
      !["New", "In Progress", "Responded", "Closed"].includes(String(updates.status))) {
    response.status(400).json({ error: "Invalid inquiry status" });
    return;
  }
  if (collection === "customTourRequests" && updates.status !== undefined &&
      !["New", "In Progress", "Responded", "Approved", "Rejected", "Closed"].includes(String(updates.status))) {
    response.status(400).json({ error: "Invalid custom request status" });
    return;
  }
  const updated = await updateDocument(collection, request.params.id, updates);
  if (!updated) {
    response.status(404).json({ error: "Record not found" });
    return;
  }
  await writeAudit(request.user!.uid, `${collection}.updated`, collection, request.params.id, {
    fields: Object.keys(updates),
  });
  if (collection === "inquiries" && typeof updates.adminResponse === "string" &&
      typeof updated.adminResponse === "string" && updated.adminResponse.trim()) {
    try {
      await sendEmail({
        recipient: String(updated.email),
        subject: "Response to your Tanzania Tourism inquiry",
        html: `<p>${safeHtml(updated.adminResponse)}</p>`,
        template: "inquiry_responded",
      });
    } catch (error) {
      console.error("Email log failed after inquiry response", error);
    }
  }
  if (collection === "customTourRequests" && typeof updates.adminResponse === "string" &&
      typeof updated.adminResponse === "string" && updated.adminResponse.trim()) {
    try {
      await sendEmail({
        recipient: String(updated.email),
        subject: "Response to your custom Tanzania tour request",
        html: `<p>${safeHtml(updated.adminResponse)}</p>`,
        template: "custom_request_responded",
      });
    } catch (error) {
      console.error("Email log failed after custom request response", error);
    }
  }
  response.json({ data: updated });
}));

app.post("/api/admin/records/:collection/:id/notes", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const collection = request.params.collection;
  const note = typeof request.body?.note === "string" ? request.body.note.trim().slice(0, 5000) : "";
  if (!note || !["inquiries", "customTourRequests"].includes(collection)) {
    response.status(400).json({ error: "A note and supported request collection are required" });
    return;
  }
  if (!await getDocument(collection, request.params.id)) {
    response.status(404).json({ error: "Request not found" });
    return;
  }
  const target = collection === "inquiries" ? { inquiryId: request.params.id } : { customRequestId: request.params.id };
  const created = await createDocument("requestNotes", {
    ...target,
    note,
    createdBy: request.user!.uid,
  });
  response.status(201).json({ data: created });
}));

app.post("/api/admin/bookings/:id/notes", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const note = typeof request.body?.note === "string" ? request.body.note.trim().slice(0, 5000) : "";
  if (!note) {
    response.status(400).json({ error: "Note is required" });
    return;
  }
  if (!await getDocument("bookings", request.params.id)) {
    response.status(404).json({ error: "Booking not found" });
    return;
  }
  const created = await createDocument("bookingNotes", {
    bookingId: request.params.id,
    note,
    createdBy: request.user!.uid,
  });
  response.status(201).json({ data: created });
}));

app.post("/api/admin/content/:collection", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const collection = request.params.collection as ContentCollection;
  if (!contentCollections.includes(collection)) {
    response.status(404).json({ error: "Content collection not found" });
    return;
  }
  const data = { ...request.body };
  delete data.id;
  delete data.createdAt;
  delete data.updatedAt;
  const created = await createDocument(collection, data);
  await writeAudit(request.user!.uid, `${collection}.created`, collection, String(created.id));
  response.status(201).json({ data: created });
}));

app.patch("/api/admin/content/:collection/:id", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const collection = request.params.collection as ContentCollection;
  if (!contentCollections.includes(collection)) {
    response.status(404).json({ error: "Content collection not found" });
    return;
  }
  const data = { ...request.body };
  delete data.id;
  delete data.createdAt;
  delete data.updatedAt;
  const updated = await updateDocument(collection, request.params.id, data);
  if (!updated) {
    response.status(404).json({ error: "Content record not found" });
    return;
  }
  await writeAudit(request.user!.uid, `${collection}.updated`, collection, request.params.id, {
    fields: Object.keys(data),
  });
  response.json({ data: updated });
}));

app.delete("/api/admin/content/:collection/:id", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const collection = request.params.collection as ContentCollection;
  if (!contentCollections.includes(collection)) {
    response.status(404).json({ error: "Content collection not found" });
    return;
  }
  if (collection === "tourPackages" || collection === "destinations") {
    const field = collection === "tourPackages" ? "tourPackageId" : "destinationId";
    const dependentBookings = await listDocuments("bookings", {
      filters: { [field]: request.params.id },
      limit: 1,
    });
    if (dependentBookings.length) {
      response.status(409).json({ error: "Cannot delete content referenced by a booking; unpublish it instead" });
      return;
    }
  }
  const deleted = await deleteDocument(collection, request.params.id);
  if (!deleted) {
    response.status(404).json({ error: "Content record not found" });
    return;
  }
  await writeAudit(request.user!.uid, `${collection}.deleted`, collection, request.params.id);
  response.status(204).end();
}));

app.get("/api/admin/stats", authenticate, requireAdmin, asyncRoute(async (_request, response) => {
  const [bookings, profiles, packages, destinations, payments] = await Promise.all([
    listDocuments("bookings", { limit: 5000 }),
    listDocuments("profiles", { limit: 5000 }),
    listDocuments("tourPackages", { filters: { published: true }, limit: 5000 }),
    listDocuments("destinations", { filters: { published: true }, limit: 5000 }),
    listDocuments("payments", { filters: { status: "Successful" }, limit: 5000 }),
  ]);
  const statuses: Record<string, number> = {};
  const bookingsByMonth: Record<string, number> = {};
  for (const booking of bookings) {
    statuses[String(booking.status)] = (statuses[String(booking.status)] ?? 0) + 1;
    const month = String(booking.createdAt ?? "").slice(0, 7);
    if (month) bookingsByMonth[month] = (bookingsByMonth[month] ?? 0) + 1;
  }
  const revenueByCurrency: Record<string, number> = {};
  for (const payment of payments) {
    if (!["Confirmed", "Completed"].includes(String(bookings.find((b) => b.id === payment.bookingId)?.status))) continue;
    const currency = String(payment.currency ?? "UNKNOWN");
    revenueByCurrency[currency] = (revenueByCurrency[currency] ?? 0) + Number(payment.amount ?? 0);
  }
  const packageCounts = new Map<string, number>();
  const bookingsByDestination = new Map<string, number>();
  for (const booking of bookings) {
    if (typeof booking.tourPackageId === "string") {
      packageCounts.set(booking.tourPackageId, (packageCounts.get(booking.tourPackageId) ?? 0) + 1);
    }
    if (typeof booking.destinationId === "string") {
      bookingsByDestination.set(booking.destinationId, (bookingsByDestination.get(booking.destinationId) ?? 0) + 1);
    }
  }
  const popularPackages = [...packageCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([packageId, count]) => ({ packageId, count }));
  const popularDestinations = [...bookingsByDestination.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([destinationId, count]) => ({ destinationId, count }));
  response.json({
    data: {
      totalBookings: bookings.length,
      pendingBookings: bookings.filter((b) => b.status === "Pending").length,
      confirmedBookings: bookings.filter((b) => b.status === "Confirmed").length,
      cancelledBookings: bookings.filter((b) => b.status === "Cancelled").length,
      completedBookings: bookings.filter((b) => b.status === "Completed").length,
      customers: profiles.length,
      publishedPackages: packages.length,
      publishedDestinations: destinations.length,
      bookingsByMonth,
      statusDistribution: statuses,
      revenueByCurrency,
      popularPackages,
      popularDestinations,
      registrations: profiles.length,
    },
  });
}));

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

app.get("/api/admin/bookings.csv", authenticate, requireAdmin, asyncRoute(async (_request, response) => {
  const rows = await listDocuments("bookings", { orderBy: "createdAt", limit: 5000 });
  const columns = [
    "bookingReference",
    "name",
    "email",
    "phone",
    "country",
    "preferredTravelDate",
    "adults",
    "children",
    "status",
    "currency",
    "estimatedTotalPrice",
    "createdAt",
  ];
  const content = [
    columns.join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(",")),
  ].join("\r\n");
  response
    .status(200)
    .type("text/csv")
    .attachment("bookings.csv")
    .send(`\ufeff${content}`);
}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    const supported = ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype);
    callback(supported ? null : new Error("Unsupported image type"), supported);
  },
});
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    const supported = ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype);
    callback(supported ? null : new Error("Unsupported image type"), supported);
  },
});
const publicBuckets = new Set(["destination-images", "tour-package-images", "gallery-images", "blog-images", "company-assets"]);

function validImageSignature(buffer: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (contentType === "image/png") {
    return buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (contentType === "image/webp") {
    return buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

app.post("/api/admin/uploads/:bucket", authenticate, requireAdmin, upload.single("file"), asyncRoute(async (request, response) => {
  const bucket = request.params.bucket;
  const file = request.file;
  if (!publicBuckets.has(bucket) || !file) {
    response.status(400).json({ error: "Allowed bucket and file are required" });
    return;
  }
  if (!validImageSignature(file.buffer, file.mimetype)) {
    response.status(415).json({ error: "Image content does not match the declared type" });
    return;
  }
  const extension = file.mimetype === "image/jpeg" ? "jpg" : file.mimetype.split("/")[1];
  const replacePath = typeof request.body?.replacePath === "string" ? request.body.replacePath : "";
  if (replacePath && (!replacePath.startsWith(`${bucket}/`) || replacePath.includes(".."))) {
    response.status(400).json({ error: "Invalid replace path" });
    return;
  }
  const path = `${bucket}/${randomBytes(16).toString("hex")}.${extension}`;
  const result = await storeUpload(path, file.mimetype, file.buffer);
  if (replacePath) await deleteUpload(replacePath);
  await writeAudit(request.user!.uid, "storage.uploaded", bucket, path);
  response.status(201).json({ data: result });
}));

app.delete("/api/admin/uploads/:bucket", authenticate, requireAdmin, asyncRoute(async (request, response) => {
  const bucket = request.params.bucket;
  const path = typeof request.body?.path === "string" ? request.body.path : "";
  if (!publicBuckets.has(bucket) || !path.startsWith(`${bucket}/`) || path.includes("..")) {
    response.status(400).json({ error: "Invalid bucket or path" });
    return;
  }
  await deleteUpload(path);
  await writeAudit(request.user!.uid, "storage.deleted", bucket, path);
  response.status(204).end();
}));

app.post("/api/profile/avatar", authenticate, avatarUpload.single("file"), asyncRoute(async (request, response) => {
  const file = request.file;
  if (!file) {
    response.status(400).json({ error: "File is required" });
    return;
  }
  if (!validImageSignature(file.buffer, file.mimetype)) {
    response.status(415).json({ error: "Image content does not match the declared type" });
    return;
  }
  const extension = file.mimetype === "image/jpeg" ? "jpg" : file.mimetype.split("/")[1];
  const path = `customer-avatars/${request.user!.uid}/${randomBytes(16).toString("hex")}.${extension}`;
  const result = await storeUpload(path, file.mimetype, file.buffer);
  await updateDocument("profiles", request.user!.uid, { profileImage: result.url ?? result.path });
  response.status(201).json({ data: result });
}));

app.delete("/api/profile/avatar", authenticate, asyncRoute(async (request, response) => {
  const path = typeof request.body?.path === "string" ? request.body.path : "";
  if (!path.startsWith(`customer-avatars/${request.user!.uid}/`) || path.includes("..")) {
    response.status(400).json({ error: "Invalid avatar path" });
    return;
  }
  await deleteUpload(path);
  await updateDocument("profiles", request.user!.uid, { profileImage: null });
  response.status(204).end();
}));

app.post("/api/payments/webhook", (_request, response) => {
  response.status(503).json({ error: "Payments are disabled" });
});

app.use((error: unknown, _request: express.Request, response: Response, _next: NextFunction) => {
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    response.status(413).json({ error: "File exceeds upload size limit" });
    return;
  }
  if (error instanceof Error && error.message === "Origin not allowed") {
    response.status(403).json({ error: "Origin not allowed" });
    return;
  }
  if (error instanceof Error && error.message === "Unsupported image type") {
    response.status(415).json({ error: error.message });
    return;
  }
  if (error instanceof Error && error.message === "BACKEND_NOT_CONFIGURED") {
    response.status(503).json({ error: "Firebase backend is not configured" });
    return;
  }
  publicError(error, response);
});

if (!backendReady()) {
  console.warn("Firebase is not configured; data routes will return 503 until credentials are set.");
}
if (mockEnabled) {
  console.warn("MOCK_BACKEND is enabled; never enable this mode in production.");
}

export { app };
