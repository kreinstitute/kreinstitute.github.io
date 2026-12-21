const WORKFLOWS = {
  sale: "download-molit-apartment-trades.yml",
  rent: "download-molit-apartment-rent.yml",
  reb: "collect-reb-price-indices.yml"
};
function json(res, status, body) { res.status(status).json(body); }

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return json(res, 405, { error: "METHOD_NOT_ALLOWED" }); }
  try {
    const origin = req.headers.origin;
    if (!origin || new URL(origin).host !== req.headers.host) return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  } catch { return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" }); }
  const supabaseUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const anonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  const adminEmail = String(process.env.KREI_ADMIN_EMAIL || "").trim().toLowerCase();
  const githubToken = String(process.env.KREI_GITHUB_ACTIONS_TOKEN || "").trim();
  if (!supabaseUrl || !anonKey || !adminEmail || !githubToken) return json(res, 503, { error: "ADMIN_DISPATCH_NOT_CONFIGURED" });
  const match = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return json(res, 401, { error: "UNAUTHORIZED" });
  try {
    const userResponse = await fetch(supabaseUrl + "/auth/v1/user", { headers: { apikey: anonKey, Authorization: "Bearer " + match[1] } });
    if (!userResponse.ok) return json(res, 401, { error: "UNAUTHORIZED" });
    const user = await userResponse.json();
    if (!user?.id || String(user.email || "").trim().toLowerCase() !== adminEmail || !user.email_confirmed_at) return json(res, 403, { error: "ADMIN_FORBIDDEN" });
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
      const validMonth = value => /^\d{4}(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 2006 && Number(value.slice(0, 4)) * 12 + Number(value.slice(4, 6)) - 1 <= latestCompletedOrdinal;
      if (!validMonth(startMonth) || !validMonth(endMonth)) return json(res, 400, { error: "INVALID_MONTH_RANGE" });
      const ordinal = value => Number(value.slice(0, 4)) * 12 + Number(value.slice(4, 6));
      const months = ordinal(endMonth) - ordinal(startMonth) + 1;
      if (months < 1 || months > 252) return json(res, 400, { error: "BACKFILL_RANGE_LIMIT_252_MONTHS" });
      inputs = { dataset, start_month: startMonth, end_month: endMonth, auto_continue: req.body?.autoContinue !== false };
    } else {
      const month = String(req.body?.month || "").trim();
      if (kind !== "reb" && month && !/^\d{4}(0[1-9]|1[0-2])$/.test(month)) return json(res, 400, { error: "INVALID_MONTH" });
      inputs = kind === "reb" ? {} : { month };
    }
    const response = await fetch("https://api.github.com/repos/kreinstitute/kreinstitute.github.io/actions/workflows/" + workflow + "/dispatches", {
      method: "POST",
      headers: { Authorization: "Bearer " + githubToken, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs })
    });
    if (response.status !== 204) {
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