import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

const PUBLIC_BUCKETS = new Set([
  "destination-images",
  "tour-package-images",
  "gallery-images",
  "blog-images",
  "company-assets",
]);
const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }

  const origin = request.headers.get("Origin");
  const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN");
  if (origin && (!allowedOrigin || origin !== allowedOrigin)) {
    return jsonResponse(request, { error: "Origin not allowed" }, 403);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = request.headers.get("Authorization");

  if (!authHeader) {
    return jsonResponse(request, { error: "Authentication required" }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) {
    return jsonResponse(request, { error: "Invalid session" }, 401);
  }
  const user = authData.user;

  const adminClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: role } = await adminClient.rpc("get_my_role");
  const isAdmin = role === "admin";

  const serviceClient = createClient(supabaseUrl, serviceRoleKey);

  if (request.method === "DELETE") {
    const body = await request.json();
    const bucket = String(body.bucket ?? "");
    const path = String(body.path ?? "");

    if (!bucket || !path || path.includes("..")) {
      return jsonResponse(request, { error: "Invalid bucket or path" }, 400);
    }
    if (PUBLIC_BUCKETS.has(bucket) && !isAdmin) {
      return jsonResponse(request, { error: "Forbidden" }, 403);
    }
    if (bucket === "customer-avatars") {
      if (!path.startsWith(`${user.id}/`)) {
        return jsonResponse(request, { error: "Forbidden" }, 403);
      }
    } else if (!PUBLIC_BUCKETS.has(bucket)) {
      return jsonResponse(request, { error: "Bucket not allowed" }, 400);
    }

    const { error } = await serviceClient.storage.from(bucket).remove([path]);
    if (error) return jsonResponse(request, { error: "Delete failed" }, 500);
    return jsonResponse(request, { data: { deleted: true } });
  }

  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Method not allowed" }, 405);
  }

  const form = await request.formData();
  const bucket = String(form.get("bucket") ?? "");
  const replacePath = String(form.get("replace_path") ?? "");
  const file = form.get("file");

  if (!(file instanceof File)) {
    return jsonResponse(request, { error: "File is required" }, 400);
  }
  if (!PUBLIC_BUCKETS.has(bucket) && bucket !== "customer-avatars") {
    return jsonResponse(request, { error: "Bucket not allowed" }, 400);
  }

  if (PUBLIC_BUCKETS.has(bucket) && !isAdmin) {
    return jsonResponse(request, { error: "Forbidden" }, 403);
  }

  const bytes = await file.arrayBuffer();
  const maxBytes = bucket === "customer-avatars" ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
    return jsonResponse(request, { error: "Invalid file size" }, 400);
  }

  const extension = MIME_EXTENSIONS[file.type];
  if (!extension) {
    return jsonResponse(request, { error: "Unsupported file type" }, 415);
  }

  let path: string;
  if (bucket === "customer-avatars") {
    if (replacePath) {
      if (!replacePath.startsWith(`${user.id}/`) || replacePath.includes("..")) {
        return jsonResponse(request, { error: "Invalid replace path" }, 400);
      }
      path = replacePath;
    } else {
      path = `${user.id}/${crypto.randomUUID()}.${extension}`;
    }
  } else {
    path = replacePath
      ? replacePath
      : `${crypto.randomUUID()}.${extension}`;
    if (path.includes("..")) {
      return jsonResponse(request, { error: "Invalid replace path" }, 400);
    }
  }

  if (replacePath) {
    await serviceClient.storage.from(bucket).remove([path]);
  }

  const { data, error } = await serviceClient.storage.from(bucket).upload(path, bytes, {
    contentType: file.type,
    upsert: false,
  });
  if (error) return jsonResponse(request, { error: "Upload failed" }, 500);

  const publicUrl =
    PUBLIC_BUCKETS.has(bucket)
      ? serviceClient.storage.from(bucket).getPublicUrl(data.path).data.publicUrl
      : null;

  return jsonResponse(request, {
    data: {
      bucket,
      path: data.path,
      public_url: publicUrl,
    },
  }, 201);
});
