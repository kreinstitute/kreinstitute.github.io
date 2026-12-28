// The public notice service sometimes answers 200 with no rows. That must never look like "no notices".
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const load = async (name) => {
  const source = await readFile(new URL("../../apps/subscription-insight/api/" + name, import.meta.url), "utf8");
  return (await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"))).default;
};
const rows = Array.from({ length: 30 }, (_, i) => ({ HOUSE_MANAGE_NO: String(i), HOUSE_NM: "단지" + i, SUBSCRPT_AREA_CODE_NM: "서울", RCRIT_PBLANC_DE: "2099-01-01", RCEPT_BGNDE: "2099-01-02", RCEPT_ENDDE: "2099-01-05" }));
let down = false, copy = false;
globalThis.fetch = async (url) => {
  const query = new URL(url).searchParams;
  if (query.get("snapshot")) return copy ? { ok: true, json: async () => ({ count: rows.length, data: rows }) } : { ok: false };
  const list = down ? [] : rows.filter((x) => !query.get("cond[SUBSCRPT_AREA_CODE_NM::EQ]") || x.SUBSCRPT_AREA_CODE_NM === query.get("cond[SUBSCRPT_AREA_CODE_NM::EQ]"));
  const page = Number(query.get("page")), size = Math.min(Number(query.get("perPage")), 100);
  return { ok: true, text: async () => JSON.stringify({ matchCount: list.length, data: list.slice((page - 1) * size, page * size) }) };
};
process.env.DATA_GO_KR_SERVICE_KEY = "test";
const call = async (handler, query) => {
  const out = { headers: {} };
  const res = { setHeader: (k, v) => { out.headers[k] = v; }, status: (c) => { out.code = c; return res; }, json: (b) => { out.body = b; return res; }, send: (b) => { out.body = b; return res; } };
  await handler({ method: "GET", query }, res);
  return out;
};

const notices = await load("notices.js"), detail = await load("notice-detail.js");
const modes = [{}, { region: "서울" }, { status: "open" }, { name: "단지" }, { snapshot: "1" }];
for (const query of modes) assert.equal((await call(notices, query)).code, 200, "정상: " + JSON.stringify(query));
const none = await call(notices, { region: "제주" });
assert.deepEqual([none.code, none.body.data.length], [200, 0], "자료가 있을 때 조건에 맞는 공고가 없으면 0건");
assert.equal((await call(detail, { houseManageNo: "1", pblancNo: "1" })).code, 200);

down = true;
for (const query of modes) {
  const out = await call(notices, query);
  assert.deepEqual([out.code, out.body.error], [502, "UPSTREAM_EMPTY"], "빈 응답: " + JSON.stringify(query));
  assert.equal(out.headers["Cache-Control"], undefined, "빈 응답은 저장하지 않는다");
}
assert.equal((await call(detail, { houseManageNo: "1", pblancNo: "1" })).code, 502);

// With a stored copy of the complete list, the screen keeps working during the outage.
Object.assign(process.env, { VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "example.test" });
copy = true;
for (const query of modes.slice(0, 4)) {
  const out = await call(notices, query);
  assert.equal(out.code, 200, "저장본: " + JSON.stringify(query));
  assert.equal(out.body.matchCount, 30);
}
console.log("notices outage: ok");
