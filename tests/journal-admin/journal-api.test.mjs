// node tests/journal-admin/journal-api.test.mjs 로 실행한다. 외부 연결 없이 저널 원고 API의 권한, 검사, 전송 내용을 확인한다.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const root = new URL("../../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const { default: handler } = await import("data:text/javascript;base64," + Buffer.from(read("apps/subscription-insight/api/admin.js")).toString("base64"));
const folder = "journal/issues/2027-01/";
const original = { issue: JSON.parse(read(folder + "issue.json")), sources: JSON.parse(read(folder + "sources.json")).sources, metrics: JSON.parse(read(folder + "data/metrics.json")) };
Object.assign(process.env, { SUPABASE_URL: "https://db.example", SUPABASE_ANON_KEY: "anon-test", SUPABASE_SECRET_KEY: "secret-test", KREI_ADMIN_EMAIL: "admin@example.com", KREI_GITHUB_ACTIONS_TOKEN: "github-test" });
let rows = [], missing = false, sent = [], calls = [];
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });
globalThis.fetch = async (url, init = {}) => {
  url = String(url); calls.push({ url, init });
  if (url.endsWith("/auth/v1/user")) { const t = init.headers.Authorization; return t === "Bearer admin" ? reply(200, { id: "1", email: "admin@example.com", email_confirmed_at: "x" }) : t === "Bearer member" ? reply(200, { id: "2", email: "member@example.com", email_confirmed_at: "x" }) : reply(401, {}); }
  if (url.startsWith("https://api.github.com/")) { sent.push({ url, body: JSON.parse(init.body) }); return reply(204); }
  if (missing) return reply(404, { code: "PGRST205" });
  if (init.method === "POST") { const row = JSON.parse(init.body); if (rows.some(r => r.issue === row.issue && r.version === row.version)) return reply(409, {}); rows.unshift(row); return reply(201); }
  const q = new URL(url).searchParams, issue = q.get("issue"), version = q.get("version");
  const found = rows.filter(r => (!issue || "eq." + r.issue === issue) && (!version || "eq." + r.version === version));
  return reply(200, q.get("limit") === "1" ? found.slice(0, 1) : found);
};
async function call(method, action, { token = "admin", origin = "https://site.example", body, query = {} } = {}) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method, query: { action, ...query }, headers: { host: "site.example", origin, authorization: token ? "Bearer " + token : undefined }, body }, res);
  return res;
}
let passed = 0; const check = (ok, name) => { if (!ok) { console.error("실패 " + name); process.exitCode = 1; } else passed += 1; };
const copy = change => { const c = structuredClone(original); if (change) change(c); return c; };
const save = (content, stage = "DRAFT", baseVersion = 0, options = {}) => call("POST", "journal-save", { body: { content, stage, baseVersion, note: "시험" }, ...options });
const news = original.issue.articles.findIndex(a => a.section === "news"), policy = original.issue.articles.findIndex(a => a.section === "policy");

for (const [method, action] of [["GET", "journal-list"], ["GET", "journal-draft"], ["POST", "journal-save"], ["POST", "journal-send"]]) {
  let r = await call(method, action, { token: null, query: { issue: "2027-01" }, body: {} }); check(r.code === 401, action + " 로그인 필요");
  r = await call(method, action, { token: "member", query: { issue: "2027-01" }, body: {} }); check(r.code === 403, action + " 일반 회원 불가");
  r = await call(method === "GET" ? "POST" : "GET", action); check(r.code === 405, action + " 다른 방식 불가");
}
let r = await save(copy(), "DRAFT", 0, { origin: "https://evil.example" }); check(r.code === 403 && !rows.length, "다른 사이트에서 저장 불가");
for (const [name, change] of [["발행월", c => { c.issue.issue = "2027-13"; }], ["글 주소", c => { c.issue.articles[0].slug = "../x"; }], ["겹친 주소", c => { c.issue.articles[1].slug = c.issue.articles[0].slug; }], ["섹션", c => { c.issue.articles[0].section = "ad"; }], ["출처 목록", c => { c.sources = {}; }]]) { r = await save(copy(change)); check(r.code === 400 && !rows.length, name + " 형식 오류 거절"); }
r = await save(copy(c => { c.issue.title = ""; })); check(r.code === 200 && r.body.version === 1 && r.body.todo.length > 0, "덜 쓴 초안도 저장하고 빠진 항목을 알림");
for (const [name, change] of [["뉴스 출처 없음", c => { c.issue.articles[news].sources = []; }], ["보도일 없음", c => { c.issue.articles[news].news.reported_at = ""; }], ["정책 시행일 없음", c => { c.issue.articles[policy].policy.effective = ""; }], ["없는 출처 번호", c => { c.issue.articles[0].sources = [999]; }], ["http 출처", c => { c.sources[0].url = "http://x.example"; }], ["그래프 수치 없음", c => { c.metrics = {}; }]]) { r = await save(copy(change), "REVIEW", 1); check(r.code === 400 && r.body.error === "DRAFT_INCOMPLETE" && rows.length === 1, name + " 검수 불가"); }
r = await save(copy(), "APPROVED", 0); check(r.code === 409 && rows.length === 1, "먼저 저장한 판을 덮어쓰지 않음");
r = await save(copy(), "REVIEW", 1); check(r.code === 200 && r.body.version === 2 && r.body.todo.length === 0, "창간호 원고는 빠진 항목 없이 검수로 저장");
r = await call("POST", "journal-send", { body: { issue: "2027-01", version: 2, mode: "REVIEW" } }); check(r.code === 409 && !sent.length, "승인 전 전송 불가");
r = await save(copy(), "APPROVED", 2); check(r.code === 200 && r.body.version === 3, "승인 저장");
r = await call("GET", "journal-draft", { query: { issue: "2027-01" } }); check(r.code === 200 && r.body.draft.version === 3, "최신 판 열기");
r = await call("GET", "journal-draft", { query: { issue: "2027-01", version: "1" } }); check(r.code === 200 && r.body.draft.version === 1, "이전 판 열기");
r = await call("GET", "journal-draft", { query: { issue: "2027-01&x=1" } }); check(r.code === 400, "잘못된 발행월 조회 거절");
r = await call("GET", "journal-list"); check(r.code === 200 && r.body.drafts.length === 3, "목록 조회");
r = await call("POST", "journal-send", { body: { issue: "2027-01", version: 2, mode: "REVIEW" } }); check(r.code === 409 && !sent.length, "옛 판 전송 불가");
r = await call("POST", "journal-send", { body: { issue: "2027-01", version: 3, mode: "LIVE" } }); check(r.code === 400 && !sent.length, "정해진 방식만 전송");
r = await call("POST", "journal-send", { body: { issue: "2027-01", version: 3, mode: "REVIEW" } }); check(r.code === 200 && sent.length === 1, "승인한 최신 판 전송");
const { url, body } = sent[0] || { url: "", body: { inputs: { payload: "" } } };
check(url.endsWith("/publish-journal-issue.yml/dispatches") && body.ref === "main" && JSON.stringify(body.inputs).length < 65535, "정해진 워크플로로 한도 안에서 전송");
const got = JSON.parse(gunzipSync(Buffer.from(body.inputs.payload, "base64")).toString("utf8"));
check(got.issue.status === "REVIEW" && got.issue.published_at === "" && got.issue.public_review === true, "편집 검토본 표시");
check(JSON.stringify(got.issue.articles) === JSON.stringify(original.issue.articles) && JSON.stringify(got.metrics) === JSON.stringify(original.metrics) && JSON.stringify(got.sources) === JSON.stringify(original.sources), "글, 출처, 수치가 그대로 전달됨");
r = await call("POST", "journal-send", { body: { issue: "2027-01", version: 3, mode: "PUBLISHED" } });
const live = JSON.parse(gunzipSync(Buffer.from(sent[1].body.inputs.payload, "base64")).toString("utf8")).issue; check(live.status === "PUBLISHED" && /^\d{4}-\d{2}-\d{2}$/.test(live.published_at) && live.public_review === false, "정식 발행일 표시");
delete process.env.KREI_GITHUB_ACTIONS_TOKEN;
r = await call("POST", "journal-send", { body: { issue: "2027-01", version: 3, mode: "REVIEW" } }); check(r.code === 503 && sent.length === 2, "GitHub 토큰이 없으면 안내");
missing = true; r = await call("GET", "journal-list"); check(r.code === 503 && r.body.error === "JOURNAL_TABLE_MISSING", "표가 없으면 안내");
check(calls.filter(c => c.url.includes("/rest/")).every(c => c.init.headers.apikey === "secret-test"), "비밀키는 서버 요청에만 사용");
console.log(passed + "개 통과");
