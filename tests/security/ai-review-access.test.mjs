// node tests/security/ai-review-access.test.mjs 로 실행한다. 비용이 드는 AI 호출을 관리자만 할 수 있는지 외부 연결 없이 확인한다.
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../../apps/subscription-insight/api/notice-ai-review.js", import.meta.url), "utf8");
const { default: handler } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
Object.assign(process.env, { OPENAI_API_KEY: "test", KREI_AI_REVIEW_ENABLED: "true", SUPABASE_URL: "https://db.example", SUPABASE_ANON_KEY: "test", KREI_ADMIN_EMAIL: "admin@example.com" });
let paid = 0;
const reply = (status, body) => new Response(JSON.stringify(body), { status });
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes("api.openai.com")) { paid += 1; return reply(200, { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "{}" }] }] }); }
  const email = { "Bearer admin": "admin@example.com", "Bearer member": "member@example.com", "Bearer unconfirmed": "admin@example.com" }[init.headers.Authorization];
  return email ? reply(200, { id: "1", email, email_confirmed_at: init.headers.Authorization === "Bearer unconfirmed" ? null : "x" }) : reply(401, {});
};
async function call(token, origin = "https://site.example") {
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ method: "POST", headers: { host: "site.example", origin, authorization: token && "Bearer " + token }, body: { pages: ["모집공고 ".repeat(50)] } }, res);
  return res.code;
}
const cases = [[undefined, 401], ["stranger", 401], ["member", 403], ["unconfirmed", 403], ["admin", 403, "https://evil.example"], ["admin", 403, null]];
for (const [token, expected, origin] of cases) {
  const code = await call(token, origin);
  if (code !== expected || paid) { console.error("실패", token, origin, code, paid); process.exit(1); }
}
if (await call("admin") !== 200 || paid !== 1) { console.error("실패: 관리자 실행"); process.exit(1); }
delete process.env.KREI_ADMIN_EMAIL;
if (await call("admin") !== 503 || paid !== 1) { console.error("실패: 관리자 설정 없음"); process.exit(1); }
console.log("ok: AI 검토는 관리자만 실행");
