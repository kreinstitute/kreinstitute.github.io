const BASE_URL = "https://www.reb.or.kr/r-one/openapi/";
const SERVICES = {
  tables: "SttsApiTbl.do",
  items: "SttsApiTblItm.do",
  data: "SttsApiTblData.do"
};
const ALLOWED_PARAMS = new Set([
  "STATBL_ID", "DTACYCLE_CD", "WRTTIME_IDTFR_ID", "GRP_ID", "CLS_ID",
  "ITM_ID", "START_WRTTIME", "END_WRTTIME", "ITM_TAG", "GRP_TAG",
  "CLS_TAG", "GRP_NM", "CLS_NM", "ITM_NM"
]);
const ORIGINS = new Set([
  "https://kreinstitute.github.io",
  "https://krei-subscription-insight.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:5500",
  "http://localhost:5500"
]);

function reply(res, status, body) {
  return res.status(status).json(body);
}

function getRows(payload, service) {
  const block = payload && payload[service];
  if (!Array.isArray(block)) return [];
  const rows = [];
  for (const part of block) {
    if (part && Array.isArray(part.row)) rows.push(...part.row);
  }
  return rows;
}

export default async function handler(req, res) {
  const origin = req.headers.origin || "";
  if (ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return reply(res, 405, { error: "METHOD_NOT_ALLOWED", message: "GET 요청만 지원합니다." });
  }

  const key = process.env.REB_API_KEY;
  if (!key) {
    return reply(res, 503, {
      error: "REB_NOT_CONFIGURED",
      message: "Vercel Production 환경변수 REB_API_KEY가 설정되지 않았습니다."
    });
  }

  const service = String(req.query.service || "data").toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(SERVICES, service)) {
    return reply(res, 400, { error: "INVALID_SERVICE", message: "service는 tables, items, data 중 하나여야 합니다." });
  }

  const params = new URLSearchParams();
  params.set("KEY", key);
  params.set("Type", "json");
  params.set("pIndex", String(Math.max(1, Math.min(1000, Number(req.query.pIndex) || 1))));
  params.set("pSize", String(Math.max(1, Math.min(1000, Number(req.query.pSize) || 100))));

  for (const [name, raw] of Object.entries(req.query)) {
    if (name === "service" || name === "pIndex" || name === "pSize") continue;
    // Ignore common analytics/tracking query parameters added by link previews.
    if (/^(utm_[a-z0-9_]+|gclid|fbclid|msclkid|_ga)$/i.test(name)) continue;
    if (!ALLOWED_PARAMS.has(name)) {
      return reply(res, 400, { error: "INVALID_PARAMETER", message: "허용되지 않은 조회 인자입니다: " + name });
    }
    const value = String(raw || "").trim();
    if (!value || value.length > 100 || /[<>\u0000-\u001f]/.test(value)) {
      return reply(res, 400, { error: "INVALID_PARAMETER", message: "조회 인자 형식이 올바르지 않습니다: " + name });
    }
    params.set(name, value);
  }

  if (service === "data" && !params.has("STATBL_ID")) {
    return reply(res, 400, { error: "STATBL_ID_REQUIRED", message: "data 조회에는 STATBL_ID가 필요합니다." });
  }

  try {
    const url = BASE_URL + SERVICES[service] + "?" + params.toString();
    const upstream = await fetch(url, { headers: { Accept: "application/json" } });
    const text = await upstream.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return reply(res, 502, {
        error: "REB_INVALID_RESPONSE",
        message: "한국부동산원 API가 JSON이 아닌 응답을 반환했습니다.",
        upstreamStatus: upstream.status
      });
    }

    if (!upstream.ok) {
      return reply(res, 502, {
        error: "REB_UPSTREAM_HTTP_ERROR",
        message: "한국부동산원 API HTTP 오류가 발생했습니다.",
        upstreamStatus: upstream.status
      });
    }

    if (payload && payload.RESULT) {
      return reply(res, 502, {
        error: "REB_UPSTREAM_ERROR",
        message: String(payload.RESULT.MESSAGE || "한국부동산원 API에서 오류를 반환했습니다.").slice(0, 300),
        resultCode: payload.RESULT.CODE || null
      });
    }

    const block = payload && payload[service === "tables" ? "SttsApiTbl" : service === "items" ? "SttsApiTblItm" : "SttsApiTblData"];
    const rows = getRows(payload, service === "tables" ? "SttsApiTbl" : service === "items" ? "SttsApiTblItm" : "SttsApiTblData");
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
    return reply(res, 200, {
      source: "한국부동산원 R-ONE Open API",
      service,
      fetchedAt: new Date().toISOString(),
      count: rows.length,
      rows,
      raw: block || payload
    });
  } catch (error) {
    return reply(res, 502, {
      error: "REB_FETCH_FAILED",
      message: "한국부동산원 R-ONE API 호출에 실패했습니다."
    });
  }
}
