export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
  }
  const clientId = String(process.env.NAVER_MAPS_CLIENT_ID || "").trim();
  return res.status(200).json({
    enabled: Boolean(clientId),
    clientId: clientId || null,
    message: clientId ? "NAVER Maps configured" : "Map provider configuration required"
  });
}
