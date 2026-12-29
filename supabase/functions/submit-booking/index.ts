import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { escapeHtml, sendEmail } from "../_shared/email.ts";
import {
  cleanText,
  darEsSalaamToday,
  isEmail,
  jsonResponse,
  randomReference,
  sha256,
  verifyTurnstile,
} from "../_shared/submission.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Allow-Headers": "content-type, idempotency-key, turnstile-token" },
    });
  }
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Method not allowed" }, 405);
  }

  const origin = request.headers.get("Origin");
  const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN");
  if (origin && (!allowedOrigin || origin !== allowedOrigin)) {
    return jsonResponse(request, { error: "Origin not allowed" }, 403);
  }
  if (!await verifyTurnstile(request)) {
    return jsonResponse(request, { error: "Spam check failed" }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(request, { error: "Invalid JSON" }, 400);
  }

  if (body.website || body.honeypot) {
    return jsonResponse(request, { error: "Request rejected" }, 400);
  }

  const name = cleanText(body.name, 150);
  const email = cleanText(body.email, 254);
  const phone = cleanText(body.phone, 50);
  const country = cleanText(body.country, 100);
  const tourPackageId = cleanText(body.tour_package_id, 36);
  const destinationId = cleanText(body.destination_id, 36);
  const travelDate = cleanText(body.preferred_travel_date, 10);
  const accommodation = cleanText(body.accommodation_preference, 200);
  const specialRequests = cleanText(body.special_requests, 3000);
  const adults = Number(body.adults);
  const children = Number(body.children ?? 0);
  const consent = body.consent === true;

  if (!name || !isEmail(email) || !consent) {
    return jsonResponse(request, { error: "Name, valid email and consent are required" }, 400);
  }
  if ((!tourPackageId && !destinationId) || (tourPackageId && destinationId)) {
    return jsonResponse(request, { error: "Choose one tour package or destination" }, 400);
  }
  if (!Number.isInteger(adults) || adults < 1 || !Number.isInteger(children) || children < 0) {
    return jsonResponse(request, { error: "Invalid traveller count" }, 400);
  }
  if (!travelDate || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate) || travelDate <= darEsSalaamToday()) {
    return jsonResponse(request, { error: "Preferred travel date must be in the future" }, 400);
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? request.headers.get("cf-connecting-ip")
    ?? "unknown";
  const payloadKey = await sha256(JSON.stringify(body));
  const rateKey = await sha256(`${ip}:${email}`);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const service = createClient(supabaseUrl, serviceRoleKey);

  const { data: quotaAllowed, error: quotaError } = await service.rpc(
    "consume_submission_quota",
    { p_key_hash: rateKey, p_endpoint: "submit-booking", p_limit: 5, p_window_seconds: 3600 },
  );
  if (quotaError || quotaAllowed !== true) {
    return jsonResponse(request, { error: "Too many requests" }, 429);
  }

  let item: Record<string, unknown> | null = null;
  if (tourPackageId) {
    const { data, error } = await service
      .from("tour_packages")
      .select("id,title,slug,price,currency,price_type,min_travellers,max_travellers")
      .eq("id", tourPackageId)
      .eq("published", true)
      .maybeSingle();
    if (error) return jsonResponse(request, { error: "Unable to validate booking" }, 500);
    item = data;
  } else {
    const { data, error } = await service
      .from("destinations")
      .select("id,name,slug,estimated_cost,currency")
      .eq("id", destinationId)
      .eq("published", true)
      .maybeSingle();
    if (error) return jsonResponse(request, { error: "Unable to validate booking" }, 500);
    item = data;
  }
  if (!item) {
    return jsonResponse(request, { error: "Tour package or destination not found" }, 404);
  }

  if (tourPackageId) {
    const min = item.min_travellers as number | null;
    const max = item.max_travellers as number | null;
    const travellerCount = adults + children;
    if ((min !== null && travellerCount < min) || (max !== null && travellerCount > max)) {
      return jsonResponse(request, { error: "Traveller count is outside package limits" }, 400);
    }
  }

  let estimate: number | null = null;
  let currency = "TZS";
  if (tourPackageId) {
    currency = String(item.currency ?? "TZS");
    const price = item.price as number | null;
    if (item.price_type === "per person" && price !== null) {
      estimate = price * (adults + children);
    } else if (item.price_type === "per group" && price !== null) {
      estimate = price;
    }
  } else {
    currency = String(item.currency ?? "TZS");
    estimate = item.estimated_cost as number | null;
  }

  const idempotencyKey = request.headers.get("idempotency-key") ?? payloadKey;
  const { data: existing } = await service
    .from("bookings")
    .select("booking_reference")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) {
    return jsonResponse(request, { data: { booking_reference: existing.booking_reference } });
  }

  let bookingReference: string | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    bookingReference = randomReference(new Date().getUTCFullYear());
    const { data, error } = await service
      .from("bookings")
      .insert({
        booking_reference: bookingReference,
        name,
        email,
        phone,
        country,
        tour_package_id: tourPackageId,
        destination_id: destinationId,
        preferred_travel_date: travelDate,
        adults,
        children,
        accommodation_preference: accommodation,
        special_requests: specialRequests,
        estimated_total_price: estimate,
        currency,
        status: "Pending",
        consent_at: new Date().toISOString(),
        idempotency_key: idempotencyKey,
      })
      .select("booking_reference")
      .single();
    if (!error) {
      bookingReference = data.booking_reference;
      break;
    }
  }
  if (!bookingReference) {
    return jsonResponse(request, { error: "Unable to create booking" }, 500);
  }

  const tourName = escapeHtml(String(tourPackageId ? item.title : item.name));
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeRef = escapeHtml(bookingReference);
  const customerHtml = `<h1>Booking received</h1><p>Dear ${safeName},</p><p>Your booking reference is <strong>${safeRef}</strong>.</p><p>Tour: ${tourName}</p><p>Travel date: ${escapeHtml(travelDate)}</p><p>This is a request, not a confirmed reservation.</p>`;

  await sendEmail(service, {
    recipient: email,
    subject: `Booking received - ${bookingReference}`,
    html: customerHtml,
    template: "booking_received",
  });

  const settings = await service
    .from("website_settings")
    .select("email,company_name")
    .limit(1)
    .maybeSingle();
  if (settings.data?.email) {
    await sendEmail(service, {
      recipient: settings.data.email,
      subject: `New booking ${bookingReference}`,
      html: `<p>New booking <strong>${safeRef}</strong></p><p>${safeName} (${safeEmail})</p><p>Tour: ${tourName}</p><p>Date: ${escapeHtml(travelDate)}</p>`,
      template: "admin_new_booking",
    });
  }

  return jsonResponse(request, {
    data: { booking_reference: bookingReference },
  }, 201);
});
