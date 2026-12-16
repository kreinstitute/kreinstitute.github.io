export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ message: "GET 요청만 지원합니다." });
  }
  const key = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!key) return res.status(503).json({ message: "서버 인증키가 설정되지 않았습니다." });
  const houseManageNo = String(req.query.houseManageNo || "").trim();
  const pblancNo = String(req.query.pblancNo || "").trim();
  if (!houseManageNo && !pblancNo) return res.status(400).json({ message: "공고 식별값이 없습니다." });
  const base = "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/";
  async function call(endpoint) {
    const p = new URLSearchParams({ serviceKey: key, page: "1", perPage: "100", returnType: "JSON" });
    if (houseManageNo) p.set("cond[HOUSE_MANAGE_NO::EQ]", houseManageNo);
    if (pblancNo) p.set("cond[PBLANC_NO::EQ]", pblancNo);
    const r = await fetch(base + endpoint + "?" + p.toString(), { headers: { Accept: "application/json" } });
    const raw = await r.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error("청약홈 API가 JSON이 아닌 응답을 반환했습니다."); }
    if (!r.ok || (data?.code && !["0", "00"].includes(String(data.code)))) {
      throw new Error(data?.message || data?.msg || data?.response?.header?.resultMsg || "청약홈 상세정보 조회에 실패했습니다.");
    }
    return Array.isArray(data?.data) ? data.data : [];
  }
  try {
    const [details, models] = await Promise.all([
      call("getAPTLttotPblancDetail"),
      call("getAPTLttotPblancMdl")
    ]);
    const detail = details[0] || null;
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).json({ detail, models, modelCount: models.length });
  } catch (e) {
    return res.status(502).json({ message: e.message || "상세정보를 불러오지 못했습니다." });
  }
}
