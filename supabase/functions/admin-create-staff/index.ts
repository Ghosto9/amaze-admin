import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, { error: "Staff account service is not configured." });
  }

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    return respond(401, { error: "A valid Admin session is required." });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return respond(401, { error: "Your session is invalid or expired." });
  if (authData.user.app_metadata?.role !== "admin") {
    return respond(403, { error: "Only Admin can create Staff accounts." });
  }

  let payload: { full_name?: unknown; email?: unknown; temporary_password?: unknown };
  try {
    payload = await req.json();
  } catch {
    return respond(400, { error: "Request body must be valid JSON." });
  }

  const fullName = typeof payload.full_name === "string" ? payload.full_name.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.temporary_password === "string" ? payload.temporary_password : "";
  if (!fullName || fullName.length > 120) return respond(400, { error: "Enter a staff name (maximum 120 characters)." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return respond(400, { error: "Enter a valid staff email address." });
  }
  if (password.length < 12 || password.length > 128) {
    return respond(400, { error: "Temporary password must be 12–128 characters." });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: "staff" },
    user_metadata: { full_name: fullName },
  });

  if (createError) {
    const status = /already|registered|exists/i.test(createError.message) ? 409 : 400;
    return respond(status, { error: createError.message });
  }

  return respond(201, {
    ok: true,
    user_id: created.user.id,
    email: created.user.email,
    full_name: created.user.user_metadata?.full_name ?? fullName,
    role: created.user.app_metadata?.role ?? "staff",
  });
});
