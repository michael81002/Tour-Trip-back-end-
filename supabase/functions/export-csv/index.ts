import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function escapeCsv(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+@\-]/.test(text) || /^\t/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

Deno.serve(async (request) => {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return new Response("Authentication required", { status: 401 });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return new Response("Invalid session", { status: 401 });
  }
  const { data: role } = await supabase.rpc("get_my_role");
  if (role !== "admin") return new Response("Admin access required", { status: 403 });

  const { data, error } = await supabase
    .from("bookings")
    .select("booking_reference,name,email,phone,country,preferred_travel_date,adults,children,status,currency,estimated_total_price,created_at")
    .order("created_at", { ascending: false })
    .limit(5000);
  if (error) return new Response("Unable to export", { status: 500 });

  const columns = [
    "booking_reference",
    "name",
    "email",
    "phone",
    "country",
    "preferred_travel_date",
    "adults",
    "children",
    "status",
    "currency",
    "estimated_total_price",
    "created_at",
  ];
  const lines = [
    columns.join(","),
    ...(data ?? []).map((row) => columns.map((column) => escapeCsv(row[column])).join(",")),
  ];

  return new Response("\ufeff" + lines.join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="bookings.csv"',
    },
  });
});
