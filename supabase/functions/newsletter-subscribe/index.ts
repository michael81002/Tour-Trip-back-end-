import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isEmail, jsonResponse, sha256, verifyTurnstile } from "../_shared/submission.ts";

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
  if (body.consent !== true || !isEmail(body.email)) {
    return jsonResponse(request, { error: "Consent and valid email are required" }, 400);
  }

  const email = body.email.trim().toLowerCase();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const keyHash = await sha256(`${ip}:${email}`);
  const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: quotaAllowed, error: quotaError } = await service.rpc(
    "consume_submission_quota",
    { p_key_hash: keyHash, p_endpoint: "newsletter-subscribe", p_limit: 5, p_window_seconds: 3600 },
  );
  if (quotaError || quotaAllowed !== true) return jsonResponse(request, { error: "Too many requests" }, 429);

  const now = new Date().toISOString();
  const { error } = await service
    .from("newsletter_subscribers")
    .upsert({ email, consent: true, consent_at: now, unsubscribed_at: null }, { onConflict: "email" });
  if (error) return jsonResponse(request, { error: "Unable to subscribe" }, 500);
  return jsonResponse(request, { data: { subscribed: true } }, 201);
});
