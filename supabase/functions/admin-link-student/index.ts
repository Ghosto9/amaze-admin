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
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return respond(500, { error: "Student linking service is not configured." });

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return respond(401, { error: "A valid Admin session is required." });
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return respond(401, { error: "Your session is invalid or expired." });
  if (authData.user.app_metadata?.role !== "admin") return respond(403, { error: "Only Admin can link Student accounts." });

  let payload: { action?: unknown; user_id?: unknown };
  try { payload = await req.json(); } catch { return respond(400, { error: "Request body must be valid JSON." }); }
  const adminClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  if (payload.action === "list") {
    const { data: userData, error: usersError } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (usersError) return respond(500, { error: "Could not read Student login accounts." });
    const authUsers = Array.isArray(userData?.users) ? userData.users : [];
    const { data: profiles, error: profilesError } = await adminClient.from("students").select("id,email,auth_user_id,student_code,full_name,phone");
    if (profilesError) return respond(500, { error: "Could not read Student profiles." });
    const linkedIds = new Set((profiles ?? []).map((p: { auth_user_id: string | null }) => p.auth_user_id).filter(Boolean));
    const students = authUsers.filter((u) => u.app_metadata?.role === "student" && !linkedIds.has(u.id)).map((u) => {
      const email = (u.email ?? "").toLowerCase();
      const profile = (profiles ?? []).find((p: { email: string | null }) => (p.email ?? "").toLowerCase() === email);
      return {
        user_id: u.id,
        email: u.email ?? "",
        full_name: String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? "Student"),
        profile_exists: Boolean(profile),
      };
    });
    return respond(200, { students });
  }

  if (payload.action !== "link") return respond(400, { error: "Unsupported action." });
  const userId = typeof payload.user_id === "string" ? payload.user_id.trim() : "";
  if (!userId) return respond(400, { error: "Choose an existing Student login." });
  const { data: target, error: targetError } = await adminClient.auth.admin.getUserById(userId);
  if (targetError || !target.user) return respond(404, { error: "The selected Auth account was not found." });
  if (target.user.app_metadata?.role !== "student") return respond(400, { error: "The selected account does not have the Student role." });
  const email = (target.user.email ?? "").toLowerCase();
  if (!email) return respond(400, { error: "The selected Student account has no email address." });

  const { data: alreadyLinked, error: linkedError } = await adminClient.from("students").select("id,student_code").eq("auth_user_id", userId).maybeSingle();
  if (linkedError) return respond(500, { error: "Could not verify the existing Student profile link." });
  if (alreadyLinked) return respond(409, { error: "This Student login is already linked to a profile." });

  const { data: matchingProfile, error: profileError } = await adminClient.from("students").select("id,auth_user_id,student_code").eq("email", email).maybeSingle();
  if (profileError) return respond(500, { error: "Could not check for an existing profile with this email." });
  if (matchingProfile?.auth_user_id) return respond(409, { error: "A profile with this email is already linked to another login." });

  let studentCode = matchingProfile?.student_code ?? "";
  if (matchingProfile) {
    const { error: updateError } = await adminClient.from("students").update({ auth_user_id: userId }).eq("id", matchingProfile.id).is("auth_user_id", null);
    if (updateError) return respond(400, { error: "Could not attach the existing Student profile." });
  } else {
    const fullName = String(target.user.user_metadata?.full_name ?? target.user.user_metadata?.name ?? "Student").trim() || "Student";
    let created = false;
    for (let attempt = 0; attempt < 10 && !created; attempt += 1) {
      const { data: existingCodes, error: codesError } = await adminClient.from("students").select("student_code").like("student_code", "AMAZE%");
      if (codesError) return respond(500, { error: "Could not generate a Student code." });
      const usedCodes = new Set((existingCodes ?? []).map((row: { student_code: string }) => row.student_code));
      let suffix = 1;
      while (usedCodes.has(`AMAZE${String(suffix).padStart(3, "0")}`)) suffix += 1;
      studentCode = `AMAZE${String(suffix).padStart(3, "0")}`;
      const { error: insertError } = await adminClient.from("students").insert({
        auth_user_id: userId,
        student_code: studentCode,
        full_name: fullName,
        email,
        phone: null,
      });
      if (!insertError) {
        created = true;
      } else if (insertError.code !== "23505") {
        return respond(400, { error: "Could not create the Student Management profile." });
      }
    }
    if (!created) return respond(409, { error: "Could not allocate a unique Student code. Please retry." });
  }

  return respond(200, {
    ok: true,
    user_id: userId,
    email,
    student_code: studentCode,
    message: `Existing Student login linked successfully. Student code: ${studentCode}. No new Auth account was created.`,
  });
});
