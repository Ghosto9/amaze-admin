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
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return respond(500, { error: "Password reset service is not configured." });

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return respond(401, { error: "A valid Admin session is required." });
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: caller, error: callerError } = await userClient.auth.getUser();
  if (callerError || !caller.user) return respond(401, { error: "Your session is invalid or expired." });
  if (caller.user.app_metadata?.role !== "admin") return respond(403, { error: "Only Admin can reset another user's password." });

  let payload: { user_id?: unknown; new_password?: unknown };
  try { payload = await req.json(); } catch { return respond(400, { error: "Request body must be valid JSON." }); }
  const userId = typeof payload.user_id === "string" ? payload.user_id.trim() : "";
  const password = typeof payload.new_password === "string" ? payload.new_password : "";
  if (!userId) return respond(400, { error: "Select a user account." });
  if (password.length < 12 || password.length > 128) return respond(400, { error: "Password must be 12–128 characters." });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: target, error: targetError } = await admin.auth.admin.getUserById(userId);
  if (targetError || !target.user) return respond(404, { error: "The selected account was not found." });
  const targetRole = target.user.app_metadata?.role;
  if (!["staff", "accounts", "student"].includes(targetRole)) return respond(403, { error: "Admin password reset is limited to Staff, Accounts and Student accounts." });
  const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password });
  if (updateError) return respond(400, { error: updateError.message });
  return respond(200, { ok: true, user_id: userId, role: targetRole, message: "Password reset successfully. Share the new temporary password securely." });
});
