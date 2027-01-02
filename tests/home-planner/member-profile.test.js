// 회원이 저장한 청약정보가 청약 인사이트에 자동으로 채워지는지 확인한다. 실제 회원 서버에는 접속하지 않는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../../apps/subscription-insight/member.js"), "utf8");
const ids = source.match(/PROFILE_FIELD_IDS = \[([\s\S]*?)\]/)[1].match(/[a-z]-[a-z-]+/g);
const SELECTS = { "p-first": "unknown", "s-history": "unknown", "s-housefree": "unknown", "s-head": "unknown", "s-won": "unknown", "s-nationality": "", "s-region": "" };
const DEFAULTS = { "p-children": "0", "s-dependents": "0", "s-residence-years": "0", "f-cash": "20000", "f-rate": "4.0" };
const USER = { id: "member-1", user_metadata: {} };
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

async function open({ profile = null, plan = null, typed = {}, signedIn = true, confirm = true, failure = null } = {}) {
  const elements = {}, saved = [], asked = [];
  const make = (id, extra) => (elements[id] = Object.assign({
    id, value: "", defaultValue: "", dataset: {}, disabled: false, hidden: false, handlers: {}, clicks: 0,
    addEventListener(type, handler) { this.handlers[type] = handler; }, dispatchEvent() {}, replaceChildren() {},
    click() { this.clicks += 1; return this.handlers.click?.({ preventDefault() {} }); }
  }, extra));
  ids.forEach((id) => {
    if (id in SELECTS) make(id, { value: SELECTS[id], options: [{ value: SELECTS[id] }] });
    else make(id, { value: DEFAULTS[id] || "", defaultValue: DEFAULTS[id] || "" });
  });
  elements["s-date"].value = "2027-01-02"; // app.js가 오늘 날짜를 넣는다.
  Object.entries(typed).forEach(([id, value]) => { elements[id].value = value; });
  ["save-member-data", "load-member-data", "delete-member-data", "member-data-status", "member-login-link", "score-calc"].forEach((id) => make(id));
  const rows = { member_profiles: profile ? [profile] : [], home_planner_plans: plan ? [plan] : [], member_watchlist: [] };
  const from = (table) => {
    const result = () => (failure && table === "member_profiles" ? { data: null, error: failure } : { data: rows[table], error: null });
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => { const { data, error } = result(); return { data: data?.[0] || null, error }; },
      upsert: async (row) => { saved.push(row); rows[table] = [row]; return { error: null }; },
      then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject)
    };
    return query;
  };
  const session = signedIn ? { user: USER } : null;
  const window = {
    location: { pathname: "/index.html", href: "" },
    confirm: (text) => { asked.push(text); return confirm; },
    supabase: { createClient: () => ({ from, auth: { getSession: async () => ({ data: { session }, error: null }), onAuthStateChange() {} } }) }
  };
  const document = { documentElement: { lang: "ko" }, getElementById: (id) => elements[id] || null, querySelectorAll: () => [], dispatchEvent() {} };
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const fetch = async () => ({ ok: true, json: async () => ({ enabled: true, url: "http://localhost", anonKey: "test" }) });
  const Event = class { constructor(type) { this.type = type; } };
  new Function("window", "document", "sessionStorage", "fetch", "Event", "console", source)(window, document, storage, fetch, Event, { error() {}, warn() {} });
  await tick();
  return { value: (id) => elements[id].value, status: () => elements["member-data-status"].textContent, scored: () => elements["score-calc"].clicks, press: async (id) => { elements[id].click(); await tick(); }, saved, asked };
}

const full = { "s-nationality": "kr", "s-birth": "1988-05-06", "s-account-date": "2010-01-02", "s-date": "2026-12-20", "p-income": "600" };
const stored = (values) => ({ profile_data: { schemaVersion: 1, values }, updated_at: "2027-01-01T00:00:00Z" });

(async () => {
  let page = await open({ profile: stored(full) });
  assert.equal(page.value("p-income"), "600", "저장한 값이 들어오자마자 채워진다");
  assert.equal(page.scored(), 1, "필요한 값이 모두 있으면 가점까지 계산한다");
  assert.equal(page.asked.length, 0);

  page = await open({ profile: stored(full), typed: { "p-income": "999" }, confirm: false });
  assert.equal(page.value("p-income"), "999", "입력하던 내용은 자동으로 덮어쓰지 않는다");
  await page.press("save-member-data");
  assert.equal(page.saved.length, 0, "확인을 취소하면 전에 저장한 정보를 바꾸지 않는다");
  assert.equal(page.asked.length, 1);

  page = await open({ profile: stored(full), typed: { "p-income": "999" } });
  await page.press("load-member-data");
  assert.equal(page.value("p-income"), "600", "버튼을 누르고 확인하면 저장한 값으로 바뀐다");

  const plan = { title: "첫 집", input: { homes: "0", firstTime: true, incomeSelf: "6,000", incomeSpouse: "3000", cash: "5000", stocks: "4000", sellRatio: "50", leaseDeposit: "20000", emergency: "2000", rate: "4.5", debts: [{ balance: "1000", repaid: true }, { balance: "500" }] } };
  const blank = stored({ "s-nationality": "", "p-income": "", "f-cash": "20000", "s-date": "2026-12-01" });
  for (const profile of [null, blank]) {
    page = await open({ profile, plan });
    assert.deepEqual(["s-housefree", "s-history", "p-first", "p-income", "f-cash", "f-rate"].map(page.value), ["yes", "no", "yes", "750", "24000", "4.5"], "저장한 청약정보가 없으면 내 집 마련 계획에서 채운다");
    assert.match(page.status(), /첫 집/);
  }

  page = await open({});
  await page.press("save-member-data");
  assert.equal(page.saved.length, 0, "빈 화면은 저장하지 않는다");

  page = await open({ signedIn: false });
  assert.equal(page.value("p-income"), "");

  page = await open({ failure: { code: "PGRST301", message: "JWT expired" } });
  assert.match(page.status(), /다시 로그인/);
  console.log("member profile: ok");
})().catch((error) => { console.error(error); process.exit(1); });
