import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { escapeHtml, sendEmail } from "../_shared/email.ts";
import {
  cleanText,
  isEmail,
  jsonResponse,
  sha256,
  verifyTurnstile,
} from "../_shared/submission.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Access-Control-Allow-Headers": "content-type,turnstile-token" } });
  }
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);

  const origin = request.headers.get("Origin");
  const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN");
  if (origin && (!allowedOrigin || origin !== allowedOrigin)) return jsonResponse(request, { error: "Origin not allowed" }, 403);
  if (!await verifyTurnstile(request)) return jsonResponse(request, { error: "Spam check failed" }, 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonResponse(request, { error: "Invalid JSON" }, 400); }
  if (body.website || body.honeypot) return jsonResponse(request, { error: "Request rejected" }, 400);

  const name = cleanText(body.name, 150);
  const email = cleanText(body.email, 254);
  const phone = cleanText(body.phone, 50);
  const country = cleanText(body.country, 100);
  const accommodation = cleanText(body.accommodation, 300);
  const requirements = cleanText(body.requirements, 5000);
  const startDate = cleanText(body.start_date, 10);
  const endDate = cleanText(body.end_date, 10);
  const currency = cleanText(body.currency, 10) ?? "TZS";
  const travellers = Number(body.travellers);
  const budget = body.budget === undefined || body.budget === null ? null : Number(body.budget);
  const preferredDestinationIds = Array.isArray(body.preferred_destination_ids)
    ? body.preferred_destination_ids.filter((value) => typeof value === "string").slice(0, 20)
    : [];
  const activities = Array.isArray(body.activities)
    ? body.activities.filter((value) => typeof value === "string").slice(0, 30).map((value) => String(value).slice(0, 100))
    : [];

  if (!name || !isEmail(email)) return jsonResponse(request, { error: "Name and valid email are required" }, 400);
  if (!Number.isInteger(travellers) || travellers < 1) return jsonResponse(request, { error: "Invalid traveller count" }, 400);
  if (budget !== null && (!Number.isFinite(budget) || budget < 0)) return jsonResponse(request, { error: "Invalid budget" }, 400);
  if (startDate && endDate && startDate > endDate) return jsonResponse(request, { error: "Invalid date range" }, 400);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const keyHash = await sha256(`${ip}:${email}`);
  const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: quotaAllowed, error: quotaError } = await service.rpc(
    "consume_submission_quota",
    { p_key_hash: keyHash, p_endpoint: "submit-custom-request", p_limit: 5, p_window_seconds: 3600 },
  );
  if (quotaError || quotaAllowed !== true) return jsonResponse(request, { error: "Too many requests" }, 429);

  const { error } = await service.from("custom_tour_requests").insert({
    name, email, phone, country,
    preferred_destination_ids: preferredDestinationIds,
    start_date: startDate, end_date: endDate,
    travellers, budget, currency, accommodation, activities,
    requirements, status: "New",
  });
  if (error) return jsonResponse(request, { error: "Unable to submit custom tour request" }, 500);

  await sendEmail(service, {
    recipient: email,
    subject: "We received your custom tour request",
    html: `<p>Dear ${escapeHtml(name)},</p><p>Thank you. Our team will review your custom itinerary request.</p>`,
    template: "custom_request_received",
  });
  const settings = await service.from("website_settings").select("email").limit(1).maybeSingle();
  if (settings.data?.email) {
    await sendEmail(service, {
      recipient: settings.data.email,
      subject: "New custom tour request",
      html: `<p>From ${escapeHtml(name)} (${escapeHtml(email)})</p><p>${escapeHtml(requirements ?? "")}</p>`,
      template: "admin_new_custom_request",
    });
  }
  return jsonResponse(request, { data: { submitted: true } }, 201);
});
