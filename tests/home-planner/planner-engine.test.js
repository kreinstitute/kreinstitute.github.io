"use strict";
// node tests/home-planner/planner-engine.test.js 로 실행한다.
(function (load) {
  const { E, policy, log, fail } = load();
  let passed = 0; const errors = [];
  const test = (name, fn) => { try { fn(); passed += 1; } catch (e) { errors.push(name + ": " + e.message); } };
  const near = (a, b, tol, m) => { if (!(Math.abs(a - b) <= (tol === undefined ? 0.01 : tol))) throw new Error((m || "") + " 기대 " + b + ", 실제 " + a); };
  const eq = (a, b, m) => { if (a !== b) throw new Error((m || "") + " 기대 " + b + ", 실제 " + a); };
  const throwsOn = (field, fn) => { try { fn(); } catch (e) { if (e.name === "InputError" && (!field || e.field === field)) return; throw new Error("예상과 다른 오류 " + e.field + " " + e.message); } throw new Error("오류가 나야 합니다"); };
  const D = "2026-12-26", rules = (d) => E.createRules(policy, d || D);
  const base = () => ({ region: "11440", homeCount: 0, firstTime: false, assets: { cash: 30000, emergency: 3000 }, debts: [], income: { self: 8000, saving: 250 }, loan: { rate: 4, years: 30, method: "annuity", rateType: "variable" }, costs: {} });
  const run = (patch, d) => { const i = base(); patch && patch(i); return E.evaluate(i, policy, d || D); };
  // 상환표를 한 달씩 굴려 공식과 대조한다.
  const simulate = (p, r, n, method) => { let bal = p, paid = 0, first = null, year = 0; const i = r / 1200, pay = i ? p * i / (1 - Math.pow(1 + i, -n)) : p / n;
    for (let k = 1; k <= n; k++) { const int = bal * i; const prin = method === "annuity" ? pay - int : method === "principal" ? p / n : k === n ? bal : 0; bal -= prin; paid += int + prin; if (k === 1) first = int + prin; if (k <= 12) year += int + prin; } return { bal, paid, first, year }; };

  test("자산·부채 합계와 순자산", () => { const r = run((i) => { i.assets = { cash: 1000, deposit: 2000, stocks: 3000, funds: 500, otherFinancial: 500, leaseDeposit: 10000, realEstate: 20000, otherAssets: 700, emergency: 0 }; i.debts = [{ type: "mortgage", balance: 5000, monthly: 30 }, { type: "auto", balance: 1000, monthly: 20 }]; });
    eq(r.equity.totalAssets, 37700); eq(r.equity.financial, 7000); eq(r.debts.totalBalance, 6000); eq(r.netWorth, 31700); eq(r.debts.monthly, 50); });
  test("가용 자기자본은 비상자금·상환액·매각비율을 반영", () => { const q = E.equity({ cash: 1000, stocks: 4000, funds: 1000, sellRatio: 80, leaseDeposit: 5000, emergency: 2000, payoff: 500, realEstate: 90000 }); eq(q.available, 7500); eq(E.equity({ cash: 100, emergency: 500 }).available, 0); eq(E.equity({ cash: 100, emergency: 500 }).shortfall, 400); });
  ["annuity", "principal", "bullet"].forEach((m) => [0, 3.5, 7].forEach((r) => [6, 12, 360].forEach((n) => test(["상환", m, r, n].join(" "), () => { const a = E.repayment(30000, r, n, m), b = simulate(30000, r, n, m); near(b.bal, 0, 1e-4); near(a.totalPaid, b.paid, 1e-3); near(a.monthlyFirst, b.first, 1e-6); near(a.firstYear, b.year, 1e-4); }))));
  test("3억원 4% 30년 원리금균등 월 143.2만원", () => near(E.repayment(30000, 4, 360, "annuity").monthlyFirst, 143.22, 0.01));
  test("금리가 오르면 상환액이 늘어난다", () => { const t = E.rateTable(30000, 30, [3, 4, 5]); if (!(t[0].annuity.monthlyFirst < t[1].annuity.monthlyFirst && t[1].annuity.monthlyFirst < t[2].annuity.monthlyFirst)) throw new Error("순서"); });
  const ltv = (code, h) => rules().get(E.ltvRule(E.regionInfo(code, rules()), h));
  test("LTV: 지역·보유 수·생애최초", () => { const n = { count: 0 }, f = { count: 0, firstTime: true }, d = { count: 1, disposal: true }, k = { count: 1 }, m = { count: 2 };
    eq(ltv("11440", n), 40); eq(ltv("28185", n), 70); eq(ltv("26350", n), 70); eq(ltv("11440", f), 70); eq(ltv("28185", f), 70); eq(ltv("26350", f), 80); eq(ltv("11440", d), 40); eq(ltv("28185", d), 70); eq(ltv("28185", k), 0); eq(ltv("11440", m), 0); eq(ltv("26350", m), 60); });
  test("규제지역 추가 지정은 시행일부터", () => { eq(E.regionInfo("41597", rules("2026-06-30")).regulated, false); eq(E.regionInfo("41597", rules("2026-07-01")).regulated, true); eq(E.regionInfo("41310", rules()).regulated, true); eq(E.regionInfo("41593", rules()).regulated, false); });
  test("가격 구간별 대출 한도", () => { const g = E.regionInfo("11440", rules()); eq(E.loanCap(150000, g, rules()), 60000); eq(E.loanCap(150001, g, rules()), 40000); eq(E.loanCap(250000, g, rules()), 40000); eq(E.loanCap(250001, g, rules()), 20000); eq(E.loanCap(300000, E.regionInfo("26350", rules()), rules()), Infinity); });
  test("스트레스 금리 유형별 적용", () => { const m = E.regionInfo("11440", rules()), l = E.regionInfo("26350", rules()); const s = (g, t, y) => E.stressRate(g, { rateType: t, fixedYears: y, years: 30 }, rules()).applied;
    near(s(m, "variable", 0), 3); near(s(l, "variable", 0), 0.75); near(s(m, "mixed", 5), 2.4); near(s(m, "periodic", 5), 1.2); near(s(l, "periodic", 5), 0.225); near(s(m, "mixed", 9), 1.8); near(s(m, "periodic", 15), 0.6); near(s(m, "mixed", 21), 0); near(s(m, "mixed", 3), 3); near(s(m, "fixed", 30), 0); });
  test("DSR: 기존 대출이 신규 한도를 줄인다", () => { const a = run(), b = run((i) => { i.debts = [{ type: "auto", balance: 2000, monthly: 50 }]; }); near(a.dsr.room, 3200); near(b.dsr.room, 2600); if (!(b.dsr.max < a.dsr.max)) throw new Error("한도가 줄지 않음"); });
  test("DSR 한도로 빌리면 DSR이 40%가 된다", () => { const r = run((i) => { i.assets.cash = 200000; i.income.self = 5000; i.targetPrice = 140000; }); eq(r.target.binding, "dsr"); near(r.focus.dsr.ratio, 40, 0.01); eq(r.focus.dsr.applies, true); });
  test("신용대출은 산정만기 5년으로 반영", () => { const r = run((i) => { i.debts = [{ type: "credit", balance: 5000, rate: 6, monthly: 25 }]; }); near(r.debts.annualForDsr, 1300); const big = run((i) => { i.debts = [{ type: "credit", balance: 20000, rate: 6, monthly: 100 }]; }); near(big.debts.annualForDsr, 4000 + 20000 * 0.075); });
  test("총대출 1억원 이하는 DSR 한도와 무관", () => { const r = run((i) => { i.income.self = 1000; }); near(r.dsr.max, 10000); });
  test("갚을 대출은 DSR과 자기자본에서 빠진다", () => { const r = run((i) => { i.debts = [{ type: "auto", balance: 2000, monthly: 50, repaid: true }]; }); eq(r.debts.annualForDsr, 0); eq(r.debts.totalBalance, 2000); eq(r.equity.available, 25000); });
  const cost = (p, o) => E.acquisitionCost(p, Object.assign({ count: 0 }, o), rules());
  test("취득세 표준세율과 6~9억 구간", () => { near(cost(60000).acquisitionTax, 600); eq(cost(70000).taxRate, 1.67); eq(cost(75000).taxRate, 2); eq(cost(80000).taxRate, 2.33); eq(cost(90000).taxRate, 3); near(cost(60000).education, 60); near(cost(60000, { areaOver85: true }).rural, 120); });
  test("생애최초 감면과 12억원 상한", () => { eq(cost(15000, { firstTime: true }).acquisitionTax, 0); near(cost(60000, { firstTime: true }).acquisitionTax, 400); eq(cost(120001, { firstTime: true }).relief, 0); });
  test("다주택 중과", () => { eq(cost(50000, { count: 1, regulated: true }).taxRate, 8); eq(cost(50000, { count: 1, regulated: false }).taxRate, 1); eq(cost(50000, { count: 2, regulated: true }).taxRate, 12); eq(cost(50000, { count: 2, regulated: false }).taxRate, 8); eq(cost(50000, { count: 3, regulated: false }).taxRate, 12); eq(cost(50000, { count: 1, disposal: true, regulated: true }).taxRate, 1); near(cost(50000, { count: 1, regulated: true }).education, 200); });
  test("중개보수 상한 구간", () => { near(cost(4000).broker, 24); eq(cost(4900).broker, 25); eq(cost(19000).broker, 80); near(cost(50000).broker, 200); near(cost(90000).broker, 450); near(cost(120000).broker, 720); near(cost(150000).broker, 1050); });
  test("미확인으로 둔 기준만 확인 필요로 표시", () => { const marked = JSON.parse(JSON.stringify(policy)); marked.rules.forEach((x) => { if (["tax.rural.heavy", "fee.broker.low"].includes(x.id)) x.status = "needs_check"; });
    const ids = (p, f) => { const i = base(); f(i); return E.evaluate(i, p, D).needsCheck.map((x) => x.id); }, heavy = (i) => { i.homeCount = 2; i.region = "26350"; i.assets.cash = 100000; i.costs.areaOver85 = true; }, low = (i) => { i.region = "26350"; i.targetPrice = 15000; };
    if (!ids(marked, heavy).includes("tax.rural.heavy")) throw new Error("농특세"); if (!ids(marked, low).includes("fee.broker.low")) throw new Error("중개보수");
    if (ids(policy, heavy).includes("tax.rural.heavy") || ids(policy, low).includes("fee.broker.low")) throw new Error("확인된 기준이 표시됨"); near(cost(50000, { count: 2, regulated: false, areaOver85: true }).rural, 300); });
  test("부대비용 직접 입력 합산", () => eq(cost(50000, { legal: 100, moving: 200, repair: 3000, otherCost: 50 }).extra, 3350));
  test("구매 가능 금액: 자기자본 안에 들고 100만원 더 비싸면 넘는다", () => { [["11440", {}], ["28185", {}], ["26350", { firstTime: true }], ["41597", { homeCount: 1, disposal: true }], ["28185", { homeCount: 2 }]].forEach(([code, o]) => [3000, 30000, 100000, 400000].forEach((cash) => {
    const patch = (i) => { i.region = code; Object.assign(i, o); i.assets = { cash }; i.income.self = 12000; }; const r = run(patch);
    if (r.max.needEquity > cash) throw new Error("자기자본 초과 " + code + cash); const next = run((i) => { patch(i); i.targetPrice = r.max.price + 100; }); if (!(next.target.gap > 0)) throw new Error("더 살 수 있음 " + code + " " + cash); })); });
  test("자기자본이 없으면 구매 가능 금액 없음", () => { const r = run((i) => { i.assets = { cash: 0 }; }); eq(r.max, null); eq(r.focus, null); });
  test("권장 예산은 구매 가능 금액을 넘지 않는다", () => { [50, 150, 250, 1000].forEach((s) => { const r = run((i) => { i.income.saving = s; }); if (r.budget.low.plan.price > r.budget.high.plan.price || r.budget.high.plan.price > r.max.price) throw new Error("범위 역전 " + s); }); });
  test("권장 예산은 금리 상승을 반영한 상환액 안에 든다", () => { const r = run((i) => { i.income.saving = 100; }), h = r.budget.high; const pay = E.repayment(h.plan.loan, 5, 360, "annuity").monthlyFirst; if (pay > h.monthly + 0.01) throw new Error("상환 여력 초과 " + pay); eq(h.monthly, 80); });
  test("저축액을 비우면 권장 예산을 계산하지 않는다", () => eq(run((i) => { i.income.saving = ""; }).budget, null));
  test("수도권·규제지역 만기 30년 제한", () => { eq(run((i) => { i.loan.years = 40; }).loan.years, 30); eq(run((i) => { i.region = "26350"; i.loan.years = 40; }).loan.years, 40); });
  test("만기일시상환은 DSR 확인 필요", () => { const r = run((i) => { i.loan.method = "bullet"; }); eq(r.dsr.supported, false); eq(r.focus.dsr, null); if (!r.notices.length) throw new Error("안내 없음"); });
  test("2027년 스트레스 금리는 확인 필요로 표시", () => { eq(run().needsCheck.length, 0); const r = run(null, "2027-01-02"); if (!r.needsCheck.some((x) => x.id === "stress.metro")) throw new Error("표시 없음"); });
  test("기간이 지난 기준은 확인 필요", () => { const r = run(null, "2027-08-01"); if (!r.needsCheck.some((x) => x.id === "stress.ratio.metro")) throw new Error("표시 없음"); });
  test("모든 기준에 출처와 확인일이 있다", () => policy.rules.forEach((r) => { if (!/^https:\/\//.test(r.sourceUrl) || !r.sourceName || !/^\d{4}-\d\d-\d\d$/.test(r.checkedAt) || !r.effectiveFrom) throw new Error(r.id); }));
  test("빈 값은 0으로", () => eq(E.equity({}).available, 0));
  test("음수 거부", () => throwsOn("cash", () => run((i) => { i.assets.cash = -1; })));
  test("너무 큰 금액 거부", () => throwsOn("cash", () => run((i) => { i.assets.cash = 300000000; })));
  test("숫자가 아닌 값 거부", () => throwsOn("cash", () => run((i) => { i.assets.cash = "삼억"; })));
  test("기간 누락·0·소수 거부", () => { ["", 0, 100].forEach((y) => throwsOn("years", () => run((i) => { i.loan.years = y; }))); throwsOn("years", () => run((i) => { i.loan.years = 10.5; })); });
  test("금리 누락 거부, 0%는 허용", () => { throwsOn("rate", () => run((i) => { i.loan.rate = ""; })); if (!run((i) => { i.loan.rate = 0; }).max) throw new Error("0%"); });
  test("소득 누락 거부", () => throwsOn("incomeSelf", () => run((i) => { i.income.self = ""; })));
  test("지역 누락 거부", () => throwsOn("region", () => run((i) => { i.region = ""; })));
  log(passed + "개 통과, " + errors.length + "개 실패"); errors.forEach((e) => log("실패 " + e)); if (errors.length) fail();
})(function () {
  if (typeof require === "function") {
    const path = require("path"), dir = path.join(__dirname, "../../apps/subscription-insight/planner");
    return { E: require(path.join(dir, "engine.js")), policy: JSON.parse(require("fs").readFileSync(path.join(dir, "policy.json"), "utf8")), log: console.log, fail: () => { process.exitCode = 1; } };
  }
  return { E: globalThis.KREI_PLANNER, policy: globalThis.POLICY, log: print, fail: () => { throw new Error("실패"); } };
});
