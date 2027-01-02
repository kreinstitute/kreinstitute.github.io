// 지도의 가격 흐름: 반년 묶음 API와 단지별 계산
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (name) => readFile(new URL("../../apps/subscription-insight/" + name, import.meta.url), "utf8");
const tags = (o) => "<item>" + Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join("") + "</item>";
let calls = 0;
globalThis.fetch = async (input) => {
  calls++;
  const url = String(input), ym = /DEAL_YMD=(\d{6})/.exec(url)[1], base = { aptNm: "가나아파트", umdNm: "대흥동", jibun: "1", dealYear: ym.slice(0, 4), dealMonth: Number(ym.slice(4)), dealDay: 5, floor: 3, excluUseAr: 84.9, buildYear: 2000 };
  const items = /Rent/.test(url) ? tags({ ...base, deposit: "50,000", monthlyRent: "0", contractType: "갱신" }) + tags({ ...base, deposit: "10,000", monthlyRent: "120", contractType: "신규" })
    : tags({ ...base, dealAmount: "90,000", dealingGbn: "직거래" }) + tags({ ...base, dealAmount: "80,000", cdealType: "O" });
  return { ok: true, status: 200, headers: { get: () => null }, text: async () => `<response><header><resultCode>000</resultCode></header><body><items>${items}</items><totalCount>2</totalCount></body></response>` };
};
const source = await read("api/market-insight.js");
for (const [, name] of source.matchAll(/key:\s*"([A-Z_]+)"/g)) process.env[name] = "test";
const handler = (await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"))).default;
const call = async (query) => {
  const out = { headers: {} }, res = { setHeader: (k, v) => { out.headers[k] = v; }, status: (c) => { out.code = c; return res; }, json: (b) => { out.body = b; return res; }, send: (b) => { out.body = typeof b === "string" ? JSON.parse(b) : b; return res; }, end: () => res };
  await handler({ method: "GET", query: { market: "history", lawdCode: "11440", ...query }, headers: {} }, res);
  return out;
};
const sale = await call({ kind: "sale", half: "2024H2" }), rent = await call({ kind: "rent", half: "2024H1" });
assert.equal(sale.code, 200);
assert.deepEqual(sale.body.months, ["202407", "202408", "202409", "202410", "202411", "202412"]);
assert.equal(sale.body.rows.length, 6, "취소된 거래는 빼고 달마다 한 건");
assert.deepEqual(sale.body.rows[0], [0, 20240705, 84.9, 90000, "3", 1]);
assert.deepEqual(rent.body.rows.slice(0, 2), [[0, 20240105, 84.9, 50000, "3", 1, 0], [0, 20240105, 84.9, 10000, "3", 0, 120]]);
calls = 0;
for (const bad of [{ half: "2005H2" }, { half: "2999H1" }, { half: "x" }, { kind: "zzz" }, { lawdCode: "1" }]) assert.equal((await call({ kind: "sale", half: "2024H1", ...bad })).code, 400);
assert.equal(calls, 0, "잘못된 요청은 외부로 보내지 않는다");

const window = {};
new Function("window", await read("map-detail.js"))(window);
const { halvesFor, pickDeals, areaList, monthly, jeonseRatio, won } = window.KREI_COMPLEX._test, at = (y, m) => y * 12 + m - 1;
assert.deepEqual(halvesFor(12, at(2027, 1)), ["2027H1", "2026H2", "2026H1"]);
assert.equal(halvesFor(36, at(2027, 1)).length, 7);
assert.equal(won(173500), "17억 3,500만원"); assert.equal(won(70000), "7억원"); assert.equal(won(9500), "9,500만원");
const blocks = [
  { kind: "sale", names: [["가나", "대흥동", "1"], ["다라", "대흥동", "1"], ["가나", "염리동", "1"]], rows: [[0, 20240105, 84.9, 90000, "3", 0], [0, 20240120, 84.5, 100000, "4", 0], [1, 20240106, 84.9, 50000, "3", 0], [2, 20240107, 84.9, 60000, "3", 0]] },
  { kind: "rent", names: [["가나", "대흥동", "1"]], rows: [[0, 20240110, 84.9, 40000, "3", 1, 0], [0, 20240111, 84.9, 57000, "3", 0, 0], [0, 20240112, 59.9, 1000, "3", 0, 90]] }];
const deals = pickDeals(blocks, { name: "가 나", umdName: "대흥동", jibun: "1" });
assert.equal(deals.length, 5, "이름, 읍면동, 지번이 모두 같은 거래만");
assert.equal(pickDeals(blocks, { name: "마바", umdName: "대흥동", jibun: "1" }).length, 0);
assert.equal(pickDeals(blocks, { name: "마바", umdName: "대흥동", jibun: "1", onlyOnLot: true }).length, 6);
assert.deepEqual(areaList(deals).map((a) => [a.key, a.band, a.count]), [[59, "20평대", 1], [84, "30평대", 4]]);
assert.deepEqual(monthly(deals, "sale").get(at(2024, 1)), { value: 95000, count: 2 });
assert.deepEqual(monthly(deals, "jeonse").get(at(2024, 1)), { value: 57000, count: 1 }, "갱신 계약은 뺀다");
assert.equal(jeonseRatio(deals, at(2024, 1), at(2024, 1)).get(at(2024, 1)), 60);
console.log("market history ok");
