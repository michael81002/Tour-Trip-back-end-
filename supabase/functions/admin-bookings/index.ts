import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { sendEmail } from "../_shared/email.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }

  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return jsonResponse(request, { error: "Authentication required" }, 401);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return jsonResponse(request, { error: "Invalid session" }, 401);
  }

  const { data: role, error: roleError } = await supabase.rpc("get_my_role");
  if (roleError || role !== "admin") {
    return jsonResponse(request, { error: "Admin access required" }, 403);
  }

  if (request.method === "GET") {
    const url = new URL(request.url);
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "25", 10) || 25));
    const search = url.searchParams.get("search")?.trim();
    const status = url.searchParams.get("status");
    const travelDate = url.searchParams.get("travel_date");

    let query = supabase
      .from("bookings")
      .select("*", { count: "exact" });

    if (search) {
      const escaped = search.replaceAll(",", " ");
      query = query.or(
        `booking_reference.ilike.%${escaped}%,name.ilike.%${escaped}%,email.ilike.%${escaped}%`,
      );
    }
    if (status) query = query.eq("status", status);
    if (travelDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
        return jsonResponse(request, { error: "Invalid travel date" }, 400);
      }
      query = query.eq("preferred_travel_date", travelDate);
    }

    const from = (page - 1) * limit;
    const { data, error, count } = await query
      .order("created_at", { ascending: false })
      .range(from, from + limit - 1);
    if (error) return jsonResponse(request, { error: "Unable to load bookings" }, 500);

    return jsonResponse(request, {
      data: data ?? [],
      pagination: {
        page,
        limit,
        total: count ?? 0,
        total_pages: Math.ceil((count ?? 0) / limit),
      },
    });
  }

  if (request.method === "POST") {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(request, { error: "Invalid JSON" }, 400);
    }

    const bookingId = typeof body.booking_id === "string" ? body.booking_id : "";
    const status = typeof body.status === "string" ? body.status : "";
    const note = typeof body.note === "string" ? body.note.slice(0, 5000) : null;
    if (!bookingId || !status) {
      return jsonResponse(request, { error: "booking_id and status are required" }, 400);
    }

    const { data, error } = await supabase.rpc(
      "update_booking_status_by_admin",
      { p_booking_id: bookingId, p_new_status: status, p_note: note },
    );
    if (error) {
      if (error.message.includes("Invalid booking status")) {
        return jsonResponse(request, { error: "Invalid booking status transition" }, 409);
      }
      return jsonResponse(request, { error: "Unable to update booking" }, 500);
    }

    if (data?.email) {
      await sendEmail(supabase, {
        recipient: data.email,
        subject: `Booking ${data.booking_reference} updated`,
        html: `<p>Your booking <strong>${data.booking_reference}</strong> is now <strong>${data.status}</strong>.</p><p>This status update does not create a reservation unless the booking is confirmed by an administrator.</p>`,
        template: `booking_${String(data.status).toLowerCase().replaceAll(" ", "_")}`,
      });
    }

    return jsonResponse(request, { data });
  }

  return jsonResponse(request, { error: "Method not allowed" }, 405);
});
