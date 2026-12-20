function json(res, status, body) {
  res.status(status).json(body);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  try {
    if (!origin || new URL(origin).host !== host) {
      return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
    }
  } catch {
    return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  }

  const supabaseUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\\/$/, "");
  const anonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!/^https:\\/\\//i.test(supabaseUrl) || !anonKey || !serviceRoleKey) {
    return json(res, 503, { error: "ACCOUNT_DELETION_NOT_CONFIGURED" });
  }

  const authorization = String(req.headers.authorization || "");
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  if (!match) return json(res, 401, { error: "UNAUTHORIZED" });

  try {
    const accessToken = match[1];
    const userResponse = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + accessToken }
    });
    if (!userResponse.ok) return json(res, 401, { error: "UNAUTHORIZED" });
    const user = await userResponse.json();
    if (!user?.id) return json(res, 401, { error: "UNAUTHORIZED" });

    const deleteResponse = await fetch(supabaseUrl + "/auth/v1/admin/users/" + encodeURIComponent(user.id), {
      method: "DELETE",
      headers: { apikey: serviceRoleKey, Authorization: "Bearer " + serviceRoleKey }
    });
    if (!deleteResponse.ok) {
      return json(res, 502, { error: "ACCOUNT_DELETION_FAILED" });
    }

    // member_profiles and member_entitlements are removed by their auth.users
    // foreign keys with ON DELETE CASCADE.
    return json(res, 200, { success: true });
  } catch (error) {
    console.error("KREI account deletion endpoint failed:", error?.message || "unknown error");
    return json(res, 502, { error: "ACCOUNT_DELETION_FAILED" });
  }
}
