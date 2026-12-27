const WORKFLOWS = {
  sale: "download-molit-apartment-trades.yml",
  rent: "download-molit-apartment-rent.yml",
  reb: "collect-reb-price-indices.yml"
};

function json(res, status, body) { return res.status(status).json(body); }

function setHeaders(res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
}

function getAction(req) {
  if (typeof req.query?.action === "string") return req.query.action;
  try { return new URL(req.url, "https://krei-subscription-insight.vercel.app").searchParams.get("action"); }
  catch { return null; }
}

async function verifyAdmin(req, res, { requireGithubToken = false } = {}) {
  const supabaseUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const anonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  const adminEmail = String(process.env.KREI_ADMIN_EMAIL || "").trim().toLowerCase();
  const githubToken = String(process.env.KREI_GITHUB_ACTIONS_TOKEN || "").trim();
  if (!supabaseUrl || !anonKey || !adminEmail || (requireGithubToken && !githubToken)) {
    json(res, 503, { error: requireGithubToken ? "ADMIN_DISPATCH_NOT_CONFIGURED" : "ADMIN_AUTH_NOT_CONFIGURED" });
    return null;
  }

  const match = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  if (!match) {
    json(res, 401, { error: "UNAUTHORIZED" });
    return null;
  }

  try {
    const response = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + match[1] }
    });
    if (!response.ok) {
      json(res, 401, { error: "UNAUTHORIZED" });
      return null;
    }
    const user = await response.json();
    const email = String(user?.email || "").trim().toLowerCase();
    if (!user?.id || email !== adminEmail || !user.email_confirmed_at) {
      json(res, 403, { error: "ADMIN_FORBIDDEN" });
      return null;
    }
    return { email, githubToken };
  } catch (error) {
    console.error("KREI admin auth check failed:", error?.message || "unknown error");
    json(res, 502, { error: "AUTH_CHECK_FAILED" });
    return null;
  }
}

async function status(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }
  const admin = await verifyAdmin(req, res);
  if (!admin) return;
  return json(res, 200, { authorized: true, email: admin.email });
}

function sameOrigin(req) {
  try { return Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host; }
  catch { return false; }
}

async function dispatch(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }
  if (!sameOrigin(req)) return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });

  const admin = await verifyAdmin(req, res, { requireGithubToken: true });
  if (!admin) return;

  const kind = String(req.body?.dataset || "");
  const history = kind === "sale-history" || kind === "rent-history";
  const workflow = history ? "backfill-molit-apartment-history.yml" : WORKFLOWS[kind];
  if (!workflow) return json(res, 400, { error: "INVALID_DATASET" });

  let inputs;
  if (history) {
    const dataset = kind === "sale-history" ? "sale" : "rent";
    const startMonth = String(req.body?.startMonth || "").trim().replace("-", "");
    const endMonth = String(req.body?.endMonth || "").trim().replace("-", "");
    const latestCompletedOrdinal = new Date().getUTCFullYear() * 12 + new Date().getUTCMonth() - 1;
    const validMonth = value => /^\d{4}(0[1-9]|1[0-2])$/.test(value)
      && Number(value.slice(0, 4)) >= 2006
      && Number(value.slice(0, 4)) * 12 + Number(value.slice(4, 6)) - 1 <= latestCompletedOrdinal;
    if (!validMonth(startMonth) || !validMonth(endMonth)) {
      return json(res, 400, { error: "INVALID_MONTH_RANGE" });
    }
    const ordinal = value => Number(value.slice(0, 4)) * 12 + Number(value.slice(4, 6));
    const months = ordinal(endMonth) - ordinal(startMonth) + 1;
    if (months < 1 || months > 252) {
      return json(res, 400, { error: "BACKFILL_RANGE_LIMIT_252_MONTHS" });
    }
    inputs = {
      dataset,
      start_month: startMonth,
      end_month: endMonth,
      auto_continue: req.body?.autoContinue !== false
    };
  } else {
    const month = String(req.body?.month || "").trim();
    if (kind !== "reb" && month && !/^\d{4}(0[1-9]|1[0-2])$/.test(month)) {
      return json(res, 400, { error: "INVALID_MONTH" });
    }
    inputs = kind === "reb" ? {} : { month };
  }

  try {
    const response = await fetch(
      "https://api.github.com/repos/kreinstitute/kreinstitute.github.io/actions/workflows/" + workflow + "/dispatches",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + admin.githubToken,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ ref: "main", inputs })
      }
    );
    if (!response.ok) {
      const detail = await response.text();
      console.error("KREI workflow dispatch failed:", response.status, detail.slice(0, 500));
      return json(res, 502, { error: "WORKFLOW_DISPATCH_FAILED", status: response.status });
    }
    return json(res, 200, { accepted: true, dataset: kind, workflow });
  } catch (error) {
    console.error("KREI admin dispatch failed:", error?.message || "unknown error");
    return json(res, 502, { error: "DISPATCH_FAILED" });
  }
}

/* ── 내 집 마련 설계의 계산 기준 ──
 * 기준은 고칠 때마다 새 행으로 쌓아 이력을 남긴다. 비밀키는 서버에서만 쓴다. */
const POLICY_TABLE = "home_planner_policies";

function tableStore(table) {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const secret = String(process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!/^https:\/\//i.test(url) || !secret) return null;
  const headers = { apikey: secret, "Content-Type": "application/json" };
  if (secret.startsWith("eyJ")) headers.Authorization = "Bearer " + secret;
  return (query, init = {}) => fetch(url + "/rest/v1/" + table + query, {
    ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(10000)
  });
}

const policyStore = () => tableStore(POLICY_TABLE);

const isDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
const isText = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;

function policyProblem(policy) {
  if (!policy || typeof policy !== "object" || policy.schema !== "krei.home-planner-policy.v1") return "schema";
  if (!/^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$/.test(policy.version || "")) return "version";
  if (!Array.isArray(policy.metroPrefixes) || !policy.metroPrefixes.every(code => /^\d{2}$/.test(code))) return "metroPrefixes";
  if (!Array.isArray(policy.rules) || policy.rules.length < 1 || policy.rules.length > 300) return "rules";
  for (const rule of policy.rules) {
    const where = String(rule?.id || "rule").slice(0, 40);
    if (!/^[a-zA-Z0-9.]{3,40}$/.test(rule?.id || "")) return where + ": id";
    if (!isText(rule.name, 100) || rule.value === undefined || rule.value === null) return where + ": value";
    if (!["confirmed", "needs_check"].includes(rule.status)) return where + ": status";
    if (!isDate(rule.effectiveFrom) || (rule.effectiveTo && (!isDate(rule.effectiveTo) || rule.effectiveTo < rule.effectiveFrom))) return where + ": period";
    if (!isText(rule.sourceName, 200) || !/^https:\/\/\S+$/.test(rule.sourceUrl || "") || !isDate(rule.checkedAt)) return where + ": source";
  }
  return null;
}

// 계산 화면이 읽는 최신 기준. 회원 자료는 들어 있지 않다. 저장된 기준이 없으면 사이트의 policy.json을 쓴다.
async function plannerPolicy(req, res) {
  if (req.method === "POST") return savePlannerPolicy(req, res);
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }
  const store = policyStore();
  if (!store) return json(res, 200, { policy: null });
  try {
    const response = await store("?select=policy&order=id.desc&limit=1");
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const missing = response.status === 404 || detail.code === "PGRST205" || detail.code === "42P01";
      return json(res, missing ? 200 : 502, missing ? { policy: null } : { error: "POLICY_READ_FAILED" });
    }
    const rows = await response.json();
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60");
    return json(res, 200, { policy: rows[0]?.policy || null });
  } catch (error) {
    console.error("KREI planner policy read failed:", error?.message || "unknown error");
    return json(res, 502, { error: "POLICY_READ_FAILED" });
  }
}

async function savePlannerPolicy(req, res) {
  if (!sameOrigin(req)) return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  const admin = await verifyAdmin(req, res);
  if (!admin) return;
  const store = policyStore();
  if (!store) return json(res, 503, { error: "POLICY_STORE_NOT_CONFIGURED" });
  const { policy, note, baseVersion } = req.body || {};
  const problem = policyProblem(policy);
  if (problem) return json(res, 400, { error: "INVALID_POLICY", detail: problem });
  if (!isText(note, 500)) return json(res, 400, { error: "NOTE_REQUIRED" });
  if (JSON.stringify(policy).length > 200000) return json(res, 400, { error: "POLICY_TOO_LARGE" });
  try {
    const latest = await store("?select=version&order=id.desc&limit=1");
    if (!latest.ok) return json(res, 503, { error: "POLICY_TABLE_MISSING" });
    const current = (await latest.json())[0]?.version;
    // 다른 창에서 먼저 저장한 기준을 모르고 덮어쓰지 않게 한다.
    if (current && current !== baseVersion && current > String(baseVersion || "")) return json(res, 409, { error: "POLICY_CHANGED", version: current });
    const saved = await store("", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ version: policy.version, policy, note: note.trim() }) });
    if (saved.status === 409) return json(res, 409, { error: "POLICY_CHANGED" });
    if (!saved.ok) {
      console.error("KREI planner policy save failed:", saved.status);
      return json(res, 502, { error: "POLICY_SAVE_FAILED" });
    }
    return json(res, 200, { saved: true, version: policy.version });
  } catch (error) {
    console.error("KREI planner policy save failed:", error?.message || "unknown error");
    return json(res, 502, { error: "POLICY_SAVE_FAILED" });
  }
}

async function plannerPolicyHistory(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }
  const admin = await verifyAdmin(req, res);
  if (!admin) return;
  const store = policyStore();
  if (!store) return json(res, 503, { error: "POLICY_STORE_NOT_CONFIGURED" });
  try {
    const response = await store("?select=version,note,created_at&order=id.desc&limit=50");
    if (!response.ok) return json(res, 503, { error: "POLICY_TABLE_MISSING" });
    return json(res, 200, { history: await response.json() });
  } catch (error) {
    console.error("KREI planner policy history failed:", error?.message || "unknown error");
    return json(res, 502, { error: "POLICY_READ_FAILED" });
  }
}

/* ── KREI 저널 원고 ──
 * 저장소가 공개되어 있어 초안은 DB에만 둔다. 저장할 때마다 새 판이 쌓인다.
 * 승인한 판만 GitHub Actions로 보내며, 사이트 게시는 그곳에서 만든 PR을 병합해야 이루어진다. */
const JOURNAL_SECTIONS = ["publisher", "national", "regional", "news", "policy", "history", "life", "reference"];
const JOURNAL_STAGES = ["DRAFT", "REVIEW", "APPROVED"];
const isIssue = value => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// 저장할 수 있는 형식인지 본다. 초안도 이 조건은 지켜야 한다.
function journalShapeProblem(content) {
  if (!isObject(content) || !isObject(content.issue) || !isObject(content.metrics) || !Array.isArray(content.sources)) return "원고 형식이 다릅니다.";
  const { issue, sources } = content;
  if (!isIssue(issue.issue)) return "발행월은 YYYY-MM 형식이어야 합니다.";
  if (!Array.isArray(issue.articles) || issue.articles.length > 60 || !isObject(issue.charts)) return "글 목록 형식이 다릅니다.";
  if (sources.length > 200 || !sources.every(isObject)) return "출처 목록 형식이 다릅니다.";
  const seen = new Set();
  for (const article of issue.articles) {
    const slug = article?.slug;
    if (typeof slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug === "index") return "글 주소는 영문 소문자, 숫자, 붙임표만 쓸 수 있습니다: " + String(slug || "(비어 있음)").slice(0, 60);
    if (seen.has(slug)) return "글 주소가 겹칩니다: " + slug;
    seen.add(slug);
    if (!JOURNAL_SECTIONS.includes(article.section) || typeof article.body !== "string" || !Array.isArray(article.sources) || !Array.isArray(article.regions) || !Array.isArray(article.keywords)) return slug + ": 글 형식이 다릅니다.";
  }
  return null;
}

// 검수와 승인 전에 채워야 할 항목. journal/scripts/build_journal_site.py의 검사와 같은 기준이다.
function journalTodo({ issue, sources, metrics }) {
  const todo = [], filled = value => typeof value === "string" && value.trim() !== "";
  const metric = path => String(path).split(".").reduce((value, key) => (isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined), metrics);
  for (const [key, name] of [["edition", "권호"], ["edition_label", "호 구분"], ["edition_label_en", "호 구분(영문)"], ["title", "호 제목"], ["title_en", "호 제목(영문)"], ["summary", "호 요약"], ["summary_en", "호 요약(영문)"], ["preface", "일러두기"], ["disclaimer", "면책 안내"]]) if (!filled(issue[key])) todo.push(name + "이(가) 비어 있습니다.");
  if (!isDate(issue.as_of)) todo.push("자료 기준일을 입력해 주세요.");
  if (!Array.isArray(issue.title_lines) || !issue.title_lines.length || !issue.title_lines.every(filled)) todo.push("표지 제목을 입력해 주세요.");
  if (!Array.isArray(issue.key_figures) || !issue.key_figures.every(f => filled(f?.value) && filled(f?.label) && filled(f?.basis))) todo.push("주요 수치마다 값, 이름, 기준을 모두 적어 주세요.");
  if (!issue.articles.length) todo.push("글이 없습니다.");
  else if (!issue.articles.some(a => a.slug === issue.cover_story)) todo.push("표지 글을 골라 주세요.");
  sources.forEach((s, n) => {
    const name = "출처 " + (n + 1) + "번";
    if (!filled(s.publisher) || !filled(s.title) || !filled(s.reference_period)) todo.push(name + ": 기관, 자료명, 기준 기간을 적어 주세요.");
    if (!/^https:\/\/[^\s/]+\S*$/.test(s.url || "")) todo.push(name + ": https 주소가 필요합니다.");
    if (!isDate(s.collected_at) || (s.published_at && !isDate(s.published_at)) || typeof s.published_at !== "string") todo.push(name + ": 발표일과 확인일을 확인해 주세요.");
  });
  for (const a of issue.articles) {
    const name = "「" + (a.title || a.slug) + "」";
    if (![a.title, a.dek, a.title_en, a.summary, a.body].every(filled)) todo.push(name + ": 제목, 부제, 영문 제목, 요약, 본문을 모두 적어 주세요.");
    if (!a.sources.every(n => Number.isInteger(n) && n >= 1 && n <= sources.length)) todo.push(name + ": 없는 출처 번호가 있습니다.");
    if (["news", "policy"].includes(a.section) && !a.sources.length) todo.push(name + ": 뉴스와 정책 글에는 출처가 필요합니다.");
    if (a.section === "news" && !(filled(a.news?.publisher) && isDate(a.news?.reported_at) && filled(a.news?.comment))) todo.push(name + ": 보도 매체, 보도일, 연구회 논평이 필요합니다.");
    if (a.section === "policy" && !["announced", "effective", "status", "scope"].every(key => filled(a.policy?.[key]))) todo.push(name + ": 발표일, 시행일, 확정 여부, 적용 범위가 필요합니다.");
    if (a.quote && !a.body.includes(a.quote)) todo.push(name + ": 인용문이 본문에 없습니다.");
    for (const [, tag] of a.body.matchAll(/\[\[CHART:([^\]]*)\]\]/g)) {
      const chart = Object.hasOwn(issue.charts, tag) ? issue.charts[tag] : null;
      const paths = !chart ? [] : chart.line_from ? [chart.line_from] : chart.rows_from ? [chart.rows_from] : (chart.groups || []).flatMap(g => (g.rows || []).map(row => row[1]));
      if (!chart || !paths.length) todo.push(name + ": 그래프 " + tag + "이(가) 정의되어 있지 않습니다.");
      else for (const path of paths) if (metric(path) === undefined) todo.push(name + ": 그래프 " + tag + "의 수치 " + path + "이(가) 없습니다.");
    }
  }
  return todo;
}

async function journalAdmin(req, res, method) {
  if (req.method !== method) {
    res.setHeader("Allow", method);
    json(res, 405, { error: "METHOD_NOT_ALLOWED" });
    return null;
  }
  if (method === "POST" && !sameOrigin(req)) { json(res, 403, { error: "ORIGIN_NOT_ALLOWED" }); return null; }
  const admin = await verifyAdmin(req, res);
  if (!admin) return null;
  const store = tableStore("journal_drafts");
  if (!store) { json(res, 503, { error: "JOURNAL_STORE_NOT_CONFIGURED" }); return null; }
  return { ...admin, store };
}

async function journalRows(store, query) {
  const response = await store(query);
  if (response.ok) return response.json();
  const detail = await response.json().catch(() => ({}));
  throw new Error(response.status === 404 || ["PGRST205", "42P01"].includes(detail.code) ? "JOURNAL_TABLE_MISSING" : "JOURNAL_READ_FAILED");
}

function journalFailed(res, error) {
  const known = ["JOURNAL_TABLE_MISSING", "JOURNAL_READ_FAILED"].includes(error?.message);
  console.error("KREI journal request failed:", error?.message || "unknown error");
  return json(res, error?.message === "JOURNAL_TABLE_MISSING" ? 503 : 502, { error: known ? error.message : "JOURNAL_REQUEST_FAILED" });
}

const latestDraft = async (store, issue) => (await journalRows(store, "?select=version,stage,note,created_at,content&issue=eq." + issue + "&order=version.desc&limit=1"))[0] || null;

async function journalList(req, res) {
  const admin = await journalAdmin(req, res, "GET");
  if (!admin) return;
  try {
    return json(res, 200, { drafts: await journalRows(admin.store, "?select=issue,version,stage,note,created_at,title:content->issue->>title&order=id.desc&limit=300") });
  } catch (error) { return journalFailed(res, error); }
}

async function journalRead(req, res) {
  const admin = await journalAdmin(req, res, "GET");
  if (!admin) return;
  const issue = req.query?.issue, version = req.query?.version;
  if (!isIssue(issue) || (version !== undefined && !/^[1-9]\d{0,5}$/.test(version))) return json(res, 400, { error: "INVALID_ISSUE" });
  try {
    const draft = version === undefined ? await latestDraft(admin.store, issue)
      : (await journalRows(admin.store, "?select=version,stage,note,created_at,content&issue=eq." + issue + "&version=eq." + version))[0];
    return draft ? json(res, 200, { draft, todo: journalTodo(draft.content) }) : json(res, 404, { error: "DRAFT_NOT_FOUND" });
  } catch (error) { return journalFailed(res, error); }
}

async function journalSave(req, res) {
  const admin = await journalAdmin(req, res, "POST");
  if (!admin) return;
  const { content, stage, note = "", baseVersion = 0 } = req.body || {};
  const problem = journalShapeProblem(content);
  if (problem) return json(res, 400, { error: "INVALID_DRAFT", detail: problem });
  if (!JOURNAL_STAGES.includes(stage) || typeof note !== "string" || note.length > 500 || !Number.isInteger(baseVersion) || baseVersion < 0) return json(res, 400, { error: "INVALID_REQUEST" });
  if (Buffer.byteLength(JSON.stringify(content)) > 500000) return json(res, 400, { error: "DRAFT_TOO_LARGE" });
  const todo = journalTodo(content);
  if (stage !== "DRAFT" && todo.length) return json(res, 400, { error: "DRAFT_INCOMPLETE", todo });
  try {
    const current = (await journalRows(admin.store, "?select=version&issue=eq." + content.issue.issue + "&order=version.desc&limit=1"))[0]?.version || 0;
    if (current !== baseVersion) return json(res, 409, { error: "DRAFT_CHANGED", version: current });
    const version = current + 1;
    const saved = await admin.store("", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ issue: content.issue.issue, version, stage, content: { issue: content.issue, sources: content.sources, metrics: content.metrics }, note: note.trim() }) });
    if (saved.status === 409) return json(res, 409, { error: "DRAFT_CHANGED" });
    if (!saved.ok) throw new Error("JOURNAL_SAVE_FAILED");
    return json(res, 200, { saved: true, version, todo });
  } catch (error) { return journalFailed(res, error); }
}

async function packed(value) {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("gzip"));
  return Buffer.from(await new Response(stream).arrayBuffer()).toString("base64");
}

// 승인한 최신 판을 GitHub로 보낸다. GitHub는 페이지와 PDF를 만들어 PR로 올릴 뿐, 사이트에 바로 싣지 않는다.
async function journalSend(req, res) {
  const admin = await journalAdmin(req, res, "POST");
  if (!admin) return;
  const { issue, version, mode } = req.body || {};
  if (!isIssue(issue) || !Number.isInteger(version) || !["REVIEW", "PUBLISHED"].includes(mode)) return json(res, 400, { error: "INVALID_REQUEST" });
  if (!admin.githubToken) return json(res, 503, { error: "ADMIN_DISPATCH_NOT_CONFIGURED" });
  try {
    const draft = await latestDraft(admin.store, issue);
    if (!draft || draft.version !== version) return json(res, 409, { error: "DRAFT_CHANGED" });
    if (draft.stage !== "APPROVED") return json(res, 409, { error: "DRAFT_NOT_APPROVED" });
    const todo = journalTodo(draft.content);
    if (todo.length) return json(res, 400, { error: "DRAFT_INCOMPLETE", todo });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const content = structuredClone(draft.content), meta = content.issue;
    const pdf = /^KREI-JOURNAL-[A-Z0-9-]+\.pdf$/.test(meta.pdf || "") ? meta.pdf : "KREI-JOURNAL-" + issue + ".pdf";
    Object.assign(meta, { schema: 1, status: mode, published_at: mode === "PUBLISHED" ? today : "", public_review: mode === "REVIEW", pdf, metrics: "data/metrics.json", sources: "sources.json" });
    const payload = await packed(content);
    // GitHub는 실행 입력값을 모두 합쳐 65,535자까지만 받는다.
    if (payload.length > 64000) return json(res, 400, { error: "ISSUE_TOO_LARGE_TO_SEND" });
    const response = await fetch("https://api.github.com/repos/kreinstitute/kreinstitute.github.io/actions/workflows/publish-journal-issue.yml/dispatches", {
      method: "POST",
      headers: { Authorization: "Bearer " + admin.githubToken, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs: { issue, payload } }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      console.error("KREI journal dispatch failed:", response.status);
      return json(res, 502, { error: "WORKFLOW_DISPATCH_FAILED", status: response.status });
    }
    return json(res, 200, { accepted: true, issue, version });
  } catch (error) { return journalFailed(res, error); }
}

export default async function handler(req, res) {
  setHeaders(res);
  const action = getAction(req);
  if (action === "status") return status(req, res);
  if (action === "dispatch") return dispatch(req, res);
  if (action === "planner-policy") return plannerPolicy(req, res);
  if (action === "planner-policy-history") return plannerPolicyHistory(req, res);
  if (action === "journal-list") return journalList(req, res);
  if (action === "journal-draft") return journalRead(req, res);
  if (action === "journal-save") return journalSave(req, res);
  if (action === "journal-send") return journalSend(req, res);
  return json(res, 404, { error: "NOT_FOUND" });
}
