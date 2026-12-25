const ENDPOINT = "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancDetail";
const SEARCH_FETCH_SIZE = 1000;
const SEARCH_MAX_REQUESTS = 120;
const SEARCH_CONCURRENCY = 5;

class NoticeApiError extends Error {
  constructor(body) { super(body.message); this.body = body; }
}

async function fetchNoticePage(conditions, page, perPage) {
  const params = new URLSearchParams(conditions);
  params.set("page", String(page));
  params.set("perPage", String(perPage));
  const upstream = await fetch(ENDPOINT + "?" + params.toString(), {
    headers: { Accept: "application/json" }
  });
  const raw = await upstream.text();
  let data;
  try { data = JSON.parse(raw); } catch {
    throw new NoticeApiError({ error: "UPSTREAM_INVALID_RESPONSE", message: "청약홈 API가 JSON이 아닌 응답을 반환했습니다." });
  }
  if (!upstream.ok) {
    throw new NoticeApiError({ error: "UPSTREAM_ERROR", message: data?.message || data?.response?.header?.resultMsg || "청약홈 API 요청에 실패했습니다.", upstreamStatus: upstream.status });
  }
  if (data?.code && data.code !== "0" && data.code !== "00") {
    throw new NoticeApiError({ error: "PUBLIC_API_ERROR", message: data?.msg || data?.message || "공공데이터포털 API 오류가 발생했습니다.", upstreamCode: data.code });
  }
  return data;
}

function incompleteSearch() {
  return new NoticeApiError({ error: "SEARCH_INCOMPLETE", message: "전체 공고를 모두 확인하지 못했습니다. 잠시 후 다시 검색해 주세요." });
}

// Reads every notice matching the conditions. The upstream page size may be capped,
// so the number of requests follows the rows actually returned by the first one.
async function fetchAllNotices(conditions) {
  const first = await fetchNoticePage(conditions, 1, SEARCH_FETCH_SIZE);
  if (!Array.isArray(first?.data)) throw incompleteSearch();
  const total = Number(first.matchCount ?? first.totalCount ?? first.data.length);
  const size = first.data.length;
  const pageCount = size ? Math.ceil(total / size) : 1;
  if ((!size && total) || pageCount > SEARCH_MAX_REQUESTS) throw incompleteSearch();
  const pages = [first.data];
  for (let next = 2; next <= pageCount; next += SEARCH_CONCURRENCY) {
    const numbers = [];
    for (let page = next; page < next + SEARCH_CONCURRENCY && page <= pageCount; page++) numbers.push(page);
    const batch = await Promise.all(numbers.map(page => fetchNoticePage(conditions, page, size)));
    pages.push(...batch.map(data => Array.isArray(data?.data) ? data.data : []));
  }
  const rows = pages.flat();
  if (rows.length < total) throw incompleteSearch();
  return rows;
}

const normalizeName = value => String(value ?? "").normalize("NFC").replace(/\s+/g, "").toLocaleLowerCase("ko-KR");

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED", message: "GET 요청만 지원합니다." });
  }
  const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!serviceKey) {
    return res.status(503).json({ error: "API_KEY_NOT_CONFIGURED", message: "서버에 공공데이터포털 인증키가 등록되지 않았습니다." });
  }
  const name = normalizeName(String(req.query.name || "").slice(0, 50));
  const page = Math.max(1, Math.min(1000, Number.parseInt(req.query.page || "1", 10) || 1));
  const perPage = Math.max(1, Math.min(name ? 100 : 30, Number.parseInt(req.query.perPage || "20", 10) || 20));
  const conditions = { serviceKey, returnType: "JSON" };
  if (req.query.startDate && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)) {
    conditions["cond[RCRIT_PBLANC_DE::GTE]"] = req.query.startDate;
  }
  if (req.query.endDate && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)) {
    conditions["cond[RCRIT_PBLANC_DE::LTE]"] = req.query.endDate;
  }
  if (req.query.region && String(req.query.region).length <= 20) {
    conditions["cond[SUBSCRPT_AREA_CODE_NM::EQ]"] = String(req.query.region);
  }
  try {
    let data;
    if (name) {
      const rows = await fetchAllNotices(conditions);
      const matches = rows.filter(item => normalizeName(item?.HOUSE_NM).includes(name));
      const visible = matches.slice((page - 1) * perPage, page * perPage);
      data = { page, perPage, currentCount: visible.length, matchCount: matches.length, totalCount: matches.length, searchedCount: rows.length, data: visible };
    } else {
      data = await fetchNoticePage(conditions, page, perPage);
    }
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).json(data);
  } catch (error) {
    if (error instanceof NoticeApiError) return res.status(502).json(error.body);
    return res.status(502).json({ error: "FETCH_FAILED", message: "청약홈 데이터 서버에 연결하지 못했습니다." });
  }
}
