export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED", message: "GET 요청만 지원합니다." });
  }
  const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!serviceKey) {
    return res.status(503).json({ error: "API_KEY_NOT_CONFIGURED", message: "서버에 공공데이터포털 인증키가 등록되지 않았습니다." });
  }
  const page = Math.max(1, Math.min(1000, Number.parseInt(req.query.page || "1", 10) || 1));
  const perPage = Math.max(1, Math.min(30, Number.parseInt(req.query.perPage || "20", 10) || 20));
  const params = new URLSearchParams({
    serviceKey,
    page: String(page),
    perPage: String(perPage),
    returnType: "JSON"
  });
  if (req.query.startDate && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)) {
    params.set("cond[RCRIT_PBLANC_DE::GTE]", req.query.startDate);
  }
  if (req.query.endDate && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)) {
    params.set("cond[RCRIT_PBLANC_DE::LTE]", req.query.endDate);
  }
  if (req.query.region && String(req.query.region).length <= 20) {
    params.set("cond[SUBSCRPT_AREA_CODE_NM::EQ]", String(req.query.region));
  }
  const endpoint = "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancDetail";
  try {
    const upstream = await fetch(endpoint + "?" + params.toString(), {
      headers: { Accept: "application/json" }
    });
    const raw = await upstream.text();
    let data;
    try { data = JSON.parse(raw); } catch {
      return res.status(502).json({ error: "UPSTREAM_INVALID_RESPONSE", message: "청약홈 API가 JSON이 아닌 응답을 반환했습니다." });
    }
    if (!upstream.ok) {
      return res.status(502).json({ error: "UPSTREAM_ERROR", message: data?.message || data?.response?.header?.resultMsg || "청약홈 API 요청에 실패했습니다.", upstreamStatus: upstream.status });
    }
    if (data?.code && data.code !== "0" && data.code !== "00") {
      return res.status(502).json({ error: "PUBLIC_API_ERROR", message: data?.msg || data?.message || "공공데이터포털 API 오류가 발생했습니다.", upstreamCode: data.code });
    }
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).json(data);
  } catch (error) {
    return res.status(502).json({ error: "FETCH_FAILED", message: "청약홈 데이터 서버에 연결하지 못했습니다." });
  }
}