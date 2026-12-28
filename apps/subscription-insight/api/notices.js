import { gzipSync } from "node:zlib";

const ENDPOINT = "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancDetail";
const SEARCH_FETCH_SIZE = 1000;
const SEARCH_MAX_REQUESTS = 120;
const SEARCH_CONCURRENCY = 5;
const SNAPSHOT_MEMORY_MS = 5 * 60 * 1000;
const SNAPSHOT_STALE_MS = 24 * 60 * 60 * 1000;
const SNAPSHOT_TIMEOUT_MS = 20 * 1000;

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

// The public data service sometimes answers 200 with no rows at all (seen on 2026-12-29 just
// after midnight). That is an outage, not "no notices", so it must never be cached or shown as a result.
function emptyUpstream() {
  return new NoticeApiError({ error: "UPSTREAM_EMPTY", message: "청약홈이 지금 공고 자료를 보내지 않고 있습니다. 잠시 뒤 다시 조회해 주세요." });
}
async function confirmUpstreamHasRows(serviceKey) {
  const probe = await fetchNoticePage({ serviceKey, returnType: "JSON" }, 1, 1);
  if (!Array.isArray(probe?.data) || !probe.data.length) throw emptyUpstream();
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

let snapshotMemory = null;
let snapshotRequest = null;

// The production site serves the complete list at /api/notices?snapshot=1, which the
// Vercel CDN keeps, so searches on a new server instance skip the slow upstream reads.
// The host comes from Vercel's own setting, never from the request.
async function loadSnapshot() {
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : "";
  if (!host) return null;
  const response = await fetch("https://" + host + "/api/notices?snapshot=1", {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(SNAPSHOT_TIMEOUT_MS)
  });
  if (!response.ok) return null;
  const body = await response.json();
  return Array.isArray(body?.data) && body.data.length > 0 && body.data.length === body.count ? body.data : null;
}

// Returns the complete list, or null when the caller should read upstream itself.
async function getSnapshot() {
  if (snapshotMemory && Date.now() - snapshotMemory.savedAt < SNAPSHOT_MEMORY_MS) return snapshotMemory.rows;
  snapshotRequest ||= loadSnapshot().catch(() => null).finally(() => { snapshotRequest = null; });
  const rows = await snapshotRequest;
  if (rows) snapshotMemory = { rows, savedAt: Date.now() };
  // An older copy is better than nothing while the source is down.
  else if (snapshotMemory && Date.now() - snapshotMemory.savedAt < SNAPSHOT_STALE_MS) return snapshotMemory.rows;
  return rows;
}

function filterNotices(rows, { startDate, endDate, region }) {
  return rows.filter(item => {
    const date = String(item?.RCRIT_PBLANC_DE ?? "");
    return (!startDate || date >= startDate) && (!endDate || (date && date <= endDate)) && (!region || item?.SUBSCRPT_AREA_CODE_NM === region);
  });
}

// Notices whose application period has not ended yet (Korean time), earliest opening first.
const OPEN_LOOKBACK_DAYS = 180;
const koreanDate = offsetDays => new Date(Date.now() + 9 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);
function openNotices(rows) {
  const today = koreanDate(0);
  return rows
    .filter(item => String(item?.RCEPT_ENDDE ?? "") >= today)
    .sort((a, b) => String(a.RCEPT_ENDDE).localeCompare(String(b.RCEPT_ENDDE)) || String(a.RCEPT_BGNDE).localeCompare(String(b.RCEPT_BGNDE)));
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
  const openOnly = !name && req.query.status === "open";
  const page = Math.max(1, Math.min(1000, Number.parseInt(req.query.page || "1", 10) || 1));
  const perPage = Math.max(1, Math.min(name || openOnly ? 100 : 30, Number.parseInt(req.query.perPage || "20", 10) || 20));
  const conditions = { serviceKey, returnType: "JSON" };
  const filters = {};
  if (req.query.startDate && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)) {
    conditions["cond[RCRIT_PBLANC_DE::GTE]"] = filters.startDate = req.query.startDate;
  }
  if (req.query.endDate && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)) {
    conditions["cond[RCRIT_PBLANC_DE::LTE]"] = filters.endDate = req.query.endDate;
  }
  if (req.query.region && String(req.query.region).length <= 20) {
    conditions["cond[SUBSCRPT_AREA_CODE_NM::EQ]"] = filters.region = String(req.query.region);
  }
  try {
    if (req.query.snapshot === "1") {
      const rows = await fetchAllNotices({ serviceKey, returnType: "JSON" });
      if (!rows.length) throw emptyUpstream();
      // Compressed here because the uncompressed list exceeds the function response limit.
      const body = gzipSync(JSON.stringify({ count: rows.length, data: rows }));
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=21600, stale-if-error=86400");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(body);
    }
    let data;
    if (name) {
      const snapshot = await getSnapshot();
      const rows = snapshot ? filterNotices(snapshot, filters) : await fetchAllNotices(conditions);
      if (!rows.length) await confirmUpstreamHasRows(serviceKey);
      const matches = rows.filter(item => normalizeName(item?.HOUSE_NM).includes(name));
      const visible = matches.slice((page - 1) * perPage, page * perPage);
      data = { page, perPage, currentCount: visible.length, matchCount: matches.length, totalCount: matches.length, searchedCount: rows.length, data: visible };
    } else if (openOnly) {
      const since = koreanDate(-OPEN_LOOKBACK_DAYS);
      const recent = { ...filters, startDate: filters.startDate > since ? filters.startDate : since };
      const snapshot = await getSnapshot();
      const rows = openNotices(snapshot ? filterNotices(snapshot, recent) : await fetchAllNotices({ ...conditions, "cond[RCRIT_PBLANC_DE::GTE]": recent.startDate }));
      if (!snapshot && !rows.length) await confirmUpstreamHasRows(serviceKey);
      const visible = rows.slice((page - 1) * perPage, page * perPage);
      data = { page, perPage, currentCount: visible.length, matchCount: rows.length, totalCount: rows.length, data: visible };
    } else {
      data = await fetchNoticePage(conditions, page, perPage);
      if (!Array.isArray(data?.data) || !data.data.length) {
        const snapshot = await getSnapshot();
        if (snapshot) {
          const rows = filterNotices(snapshot, filters), visible = rows.slice((page - 1) * perPage, page * perPage);
          data = { page, perPage, currentCount: visible.length, matchCount: rows.length, totalCount: snapshot.length, data: visible };
        } else await confirmUpstreamHasRows(serviceKey);
      }
    }
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600, stale-if-error=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).json(data);
  } catch (error) {
    if (error instanceof NoticeApiError) return res.status(502).json(error.body);
    return res.status(502).json({ error: "FETCH_FAILED", message: "청약홈 데이터 서버에 연결하지 못했습니다." });
  }
}
