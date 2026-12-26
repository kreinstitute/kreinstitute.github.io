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

function policyStore() {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const secret = String(process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!/^https:\/\//i.test(url) || !secret) return null;
  const headers = { apikey: secret, "Content-Type": "application/json" };
  if (secret.startsWith("eyJ")) headers.Authorization = "Bearer " + secret;
  return (query, init = {}) => fetch(url + "/rest/v1/" + POLICY_TABLE + query, {
    ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(10000)
  });
}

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

export default async function handler(req, res) {
  setHeaders(res);
  const action = getAction(req);
  if (action === "status") return status(req, res);
  if (action === "dispatch") return dispatch(req, res);
  if (action === "planner-policy") return plannerPolicy(req, res);
  if (action === "planner-policy-history") return plannerPolicyHistory(req, res);
  return json(res, 404, { error: "NOT_FOUND" });
}
