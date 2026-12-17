function json(res, status, body) {
  res.status(status).json(body);
}

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }

  const url = String(process.env.SUPABASE_URL || "").trim();
  const anonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  const enabled = process.env.KREI_MEMBER_AUTH_ENABLED === "true"
    && /^https:\/\//i.test(url)
    && Boolean(anonKey);

  if (!enabled) {
    return json(res, 200, {
      enabled: false,
      message: "회원 기능은 운영자 설정 후 이용할 수 있습니다."
    });
  }

  return json(res, 200, {
    enabled: true,
    url,
    anonKey
  });
}
