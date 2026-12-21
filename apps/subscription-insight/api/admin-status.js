function json(res, status, body) { res.status(status).json(body); }

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return json(res, 405, { error: "METHOD_NOT_ALLOWED" }); }
  const supabaseUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const anonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  const adminEmail = String(process.env.KREI_ADMIN_EMAIL || "").trim().toLowerCase();
  if (!supabaseUrl || !anonKey || !adminEmail) return json(res, 503, { error: "ADMIN_AUTH_NOT_CONFIGURED" });
  const match = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return json(res, 401, { error: "UNAUTHORIZED" });
  try {
    const response = await fetch(supabaseUrl + "/auth/v1/user", { headers: { apikey: anonKey, Authorization: "Bearer " + match[1] } });
    if (!response.ok) return json(res, 401, { error: "UNAUTHORIZED" });
    const user = await response.json();
    const email = String(user?.email || "").trim().toLowerCase();
    if (!user?.id || email !== adminEmail || !user.email_confirmed_at) return json(res, 403, { error: "ADMIN_FORBIDDEN" });
    return json(res, 200, { authorized: true, email });
  } catch (error) {
    console.error("KREI admin auth check failed:", error?.message || "unknown error");
    return json(res, 502, { error: "AUTH_CHECK_FAILED" });
  }
}