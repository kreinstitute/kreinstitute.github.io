// node tests/home-planner/admin-policy-api.test.mjs 로 실행한다. 외부 연결 없이 관리자 기준 API의 권한과 검사를 확인한다.
import { readFileSync } from "node:fs";
const root = new URL("../../apps/subscription-insight/", import.meta.url);
const source = readFileSync(new URL("api/admin.js", root), "utf8");
const { default: handler } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const policy = JSON.parse(readFileSync(new URL("planner/policy.json", root), "utf8"));
Object.assign(process.env, { SUPABASE_URL: "https://db.example", SUPABASE_ANON_KEY: "anon-test", SUPABASE_SECRET_KEY: "secret-test", KREI_ADMIN_EMAIL: "admin@example.com" });
let rows = [], missing = false, calls = [];
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url, init });
  if (url.endsWith("/auth/v1/user")) { const t = init.headers.Authorization; return t === "Bearer admin" ? reply(200, { id: "1", email: "admin@example.com", email_confirmed_at: "x" }) : t === "Bearer member" ? reply(200, { id: "2", email: "member@example.com", email_confirmed_at: "x" }) : reply(401, {}); }
  if (missing) return reply(404, { code: "PGRST205" });
  if (init.method === "POST") { const row = JSON.parse(init.body); if (rows.some((r) => r.version === row.version)) return reply(409, {}); rows.unshift(row); return reply(201); }
  return reply(200, url.includes("limit=1&") || url.endsWith("limit=1") ? rows.slice(0, 1) : rows);
};
async function call(method, action, { token, origin = "https://site.example", body } = {}) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method, query: { action }, headers: { host: "site.example", origin, authorization: token ? "Bearer " + token : undefined }, body }, res);
  return res;
}
let passed = 0; const check = (ok, name) => { if (!ok) { console.error("실패 " + name); process.exitCode = 1; } else passed += 1; };
const next = (version) => ({ ...structuredClone(policy), version }), note = "시험";
let r = await call("GET", "planner-policy"); check(r.code === 200 && r.body.policy === null, "저장본이 없으면 null");
r = await call("POST", "planner-policy", { body: { policy: next("2026-12-27.01"), note } }); check(r.code === 401 && !rows.length, "로그인 없이 저장 불가");
r = await call("POST", "planner-policy", { token: "member", body: { policy: next("2026-12-27.01"), note } }); check(r.code === 403 && !rows.length, "일반 회원 저장 불가");
r = await call("POST", "planner-policy", { token: "admin", origin: "https://evil.example", body: { policy: next("2026-12-27.01"), note } }); check(r.code === 403 && !rows.length, "다른 사이트에서 저장 불가");
r = await call("POST", "planner-policy", { token: "admin", body: { policy: next("2026-12-27.01"), note: " " } }); check(r.code === 400, "사유 필수");
for (const [name, change] of [["출처 없음", (p) => { p.rules[0].sourceUrl = "http://x"; }], ["날짜 오류", (p) => { p.rules[0].effectiveFrom = "2026-13-01"; }], ["상태 오류", (p) => { p.rules[0].status = "ok"; }], ["값 없음", (p) => { p.rules[0].value = null; }], ["버전 오류", (p) => { p.version = "x"; }]]) { const p = next("2026-12-27.01"); change(p); r = await call("POST", "planner-policy", { token: "admin", body: { policy: p, note } }); check(r.code === 400 && !rows.length, name); }
r = await call("POST", "planner-policy", { token: "admin", body: { policy: next("2026-12-27.01"), note, baseVersion: policy.version } }); check(r.code === 200 && rows.length === 1, "관리자 저장");
r = await call("GET", "planner-policy"); check(r.body.policy.version === "2026-12-27.01" && !JSON.stringify(r.body).includes("note\":\"시험"), "최신 기준 공개");
r = await call("POST", "planner-policy", { token: "admin", body: { policy: next("2026-12-27.02"), note, baseVersion: policy.version } }); check(r.code === 409 && rows.length === 1, "먼저 저장한 기준을 덮어쓰지 않음");
r = await call("GET", "planner-policy-history"); check(r.code === 401, "이력은 관리자만");
r = await call("GET", "planner-policy-history", { token: "admin" }); check(r.code === 200 && r.body.history.length === 1, "관리자 이력 조회");
r = await call("DELETE", "planner-policy", { token: "admin" }); check(r.code === 405, "삭제 불가");
missing = true; r = await call("GET", "planner-policy"); check(r.code === 200 && r.body.policy === null, "표가 없어도 계산 화면은 동작");
r = await call("POST", "planner-policy", { token: "admin", body: { policy: next("2026-12-28.01"), note } }); check(r.code === 503, "표가 없으면 저장 안내");
check(calls.filter((c) => c.url.includes("/rest/")).every((c) => c.init.headers.apikey === "secret-test"), "비밀키는 서버 요청에만 사용");
console.log(passed + "개 통과");
