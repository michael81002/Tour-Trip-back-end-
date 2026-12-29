import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== "GET") {
    return jsonResponse(request, { error: "Method not allowed" }, 405);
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

  const { data, error } = await supabase.rpc("get_admin_statistics");
  if (error) {
    if (error.message.includes("Admin access required")) {
      return jsonResponse(request, { error: "Admin access required" }, 403);
    }
    return jsonResponse(request, { error: "Unable to load statistics" }, 500);
  }
  return jsonResponse(request, { data });
});
