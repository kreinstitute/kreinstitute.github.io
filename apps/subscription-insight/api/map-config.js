export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
  }
  // 카카오맵 JavaScript 키는 브라우저에서 쓰는 공개 키이며, 등록한 도메인에서만 동작한다.
  const appKey = String(process.env.KAKAO_MAP_JS_KEY || "").trim();
  return res.status(200).json({
    enabled: Boolean(appKey),
    provider: "kakao",
    appKey: appKey || null
  });
}
