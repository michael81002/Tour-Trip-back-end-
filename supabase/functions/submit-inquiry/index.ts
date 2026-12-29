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
  try { body = await request.json(); } catch { return jsonResponse(request, { error: "Invalid JSON" }, 400); }
  if (body.website || body.honeypot) return jsonResponse(request, { error: "Request rejected" }, 400);

  const name = cleanText(body.name, 150);
  const email = cleanText(body.email, 254);
  const phone = cleanText(body.phone, 50);
  const country = cleanText(body.country, 100);
  const subject = cleanText(body.subject, 200);
  const message = cleanText(body.message, 5000);
  if (!name || !isEmail(email) || !message) {
    return jsonResponse(request, { error: "Name, valid email and message are required" }, 400);
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const keyHash = await sha256(`${ip}:${email}`);
  const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: quotaAllowed, error: quotaError } = await service.rpc(
    "consume_submission_quota",
    { p_key_hash: keyHash, p_endpoint: "submit-inquiry", p_limit: 5, p_window_seconds: 3600 },
  );
  if (quotaError || quotaAllowed !== true) return jsonResponse(request, { error: "Too many requests" }, 429);

  const { error } = await service.from("inquiries").insert({
    name, email, phone, country, subject, message, status: "New",
  });
  if (error) return jsonResponse(request, { error: "Unable to submit inquiry" }, 500);

  await sendEmail(service, {
    recipient: email,
    subject: "We received your inquiry",
    html: `<p>Dear ${escapeHtml(name)},</p><p>Thank you for your inquiry. Our team will review it and respond.</p>`,
    template: "inquiry_received",
  });
  const settings = await service.from("website_settings").select("email").limit(1).maybeSingle();
  if (settings.data?.email) {
    await sendEmail(service, {
      recipient: settings.data.email,
      subject: `New inquiry: ${subject ?? "General inquiry"}`,
      html: `<p>From ${escapeHtml(name)} (${escapeHtml(email)})</p><p>${escapeHtml(message)}</p>`,
      template: "admin_new_inquiry",
    });
  }
  return jsonResponse(request, { data: { submitted: true } }, 201);
});
