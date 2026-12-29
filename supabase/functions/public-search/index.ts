import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }

  if (request.method !== "GET") {
    return jsonResponse(request, { error: "Method not allowed" }, 405);
  }

  const origin = request.headers.get("Origin");
  const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN");
  if (origin && (!allowedOrigin || origin !== allowedOrigin)) {
    return jsonResponse(request, { error: "Origin not allowed" }, 403);
  }

  const url = new URL(request.url);
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "12", 10) || 12));
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
  );

  let query = supabase
    .from("tour_packages")
    .select("*", { count: "exact" })
    .eq("published", true);

  const category = url.searchParams.get("category");
  const destinationId = url.searchParams.get("destination");
  const durationDays = url.searchParams.get("duration");
  const minPrice = url.searchParams.get("min_price");
  const maxPrice = url.searchParams.get("max_price");
  const currency = url.searchParams.get("currency");
  const featured = url.searchParams.get("featured");
  const interests = url.searchParams
    .get("interests")
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (category) query = query.eq("category", category);
  if (durationDays) {
    const duration = Number.parseInt(durationDays, 10);
    if (Number.isInteger(duration) && duration > 0) {
      query = query.eq("duration_days", duration);
    }
  }
  if (minPrice) {
    const value = Number(minPrice);
    if (Number.isFinite(value) && value >= 0) query = query.gte("price", value);
  }
  if (maxPrice) {
    const value = Number(maxPrice);
    if (Number.isFinite(value) && value >= 0) query = query.lte("price", value);
  }
  if (currency) query = query.eq("currency", currency);
  if (featured === "true") query = query.eq("featured", true);
  if (featured === "false") query = query.eq("featured", false);
  if (interests?.length) query = query.contains("travel_interests", interests);

  if (destinationId) {
    const { data: packageLinks, error: linkError } = await supabase
      .from("package_destinations")
      .select("package_id")
      .eq("destination_id", destinationId);

    if (linkError) {
      return jsonResponse(request, { error: "Search failed" }, 500);
    }

    const packageIds = [...new Set((packageLinks ?? []).map((row) => row.package_id))];
    if (!packageIds.length) {
      return jsonResponse(request, {
        data: [],
        pagination: { page, limit, total: 0, total_pages: 0 },
      });
    }
    query = query.in("id", packageIds);
  }

  const { data, error, count } = await query
    .order("featured", { ascending: false })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    return jsonResponse(request, { error: "Search failed" }, 500);
  }

  const total = count ?? 0;
  return jsonResponse(request, {
    data: data ?? [],
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.ceil(total / limit),
    },
  });
});
