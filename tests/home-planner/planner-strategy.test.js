"use strict";
// node tests/home-planner/planner-strategy.test.js 로 실행한다.
(function (load) {
  const { E, S, policy, log, fail } = load();
  let passed = 0; const errors = [];
  const test = (name, fn) => { try { fn(); passed += 1; } catch (e) { errors.push(name + ": " + e.message); } };
  const near = (a, b, tol, m) => { if (!(Math.abs(a - b) <= (tol === undefined ? 0.01 : tol))) throw new Error((m || "") + " 기대 " + b + ", 실제 " + a); };
  const eq = (a, b, m) => { if (a !== b) throw new Error((m || "") + " 기대 " + b + ", 실제 " + a); };
  const ok = (x, m) => { if (!x) throw new Error(m || "조건 불일치"); };
  const throwsOn = (field, fn) => { try { fn(); } catch (e) { if (e.name === "InputError" && e.field === field) return; throw new Error("예상과 다른 오류 " + e.field + " " + e.message); } throw new Error("오류가 나야 합니다: " + field); };
  const model = (patch) => { const i = { region: "28185", homeCount: 0, assets: { cash: 20000, leaseDeposit: 15000, emergency: 2000 }, debts: [], income: { self: 9000, saving: 200, housingRelief: 30 }, loan: { rate: 4.5, years: 30, method: "annuity", rateType: "variable" }, costs: {} }; patch && patch(i); return E.model(i, policy, "2026-12-26"); };
  const base = { horizon: 60, growth: 2, returnRate: 2.5 };
  const buyA = (o) => Object.assign({ price: 60000, depositRate: 10, moveIn: 3 }, base, o);
  const subA = (o) => Object.assign({ price: 60000, option: 1000, depositRate: 10, middleRate: 60, middleCount: 6, moveIn: 30, middleLoan: "deferred", middleLoanRate: 4 }, base, o);
  const rentA = (o) => Object.assign({ deposit: 35000, loan: 15000, rate: 4, stay: 24, price: 50000 }, base, o);

  test("현금 흐름: 수익은 남은 돈에만 붙는다", () => { const f = S.cashflow(1000, 12, 12, {}, () => 0); near(f.end, 1000 * Math.pow(1.01, 12)); near(f.gain, f.end - 1000); const g = S.cashflow(-100, 12, 12, {}, () => 0); eq(g.end, -100); eq(g.shortMonth, 0); eq(g.shortage, 100); });
  test("현금 흐름: 부족한 첫 달과 최대 부족액", () => { const f = S.cashflow(100, 4, 0, { 2: -300, 4: 500 }, () => 50); eq(f.shortMonth, 2); eq(f.shortage, 100); eq(f.end, 500); });
  ["annuity", "principal", "bullet"].forEach((method) => test("상환표 합계가 엔진 공식과 같다 " + method, () => { const loan = { rate: 4.5, years: 30, method }, rows = S.mortgage(30000, loan), r = E.repayment(30000, 4.5, 360, method); let paid = 0, interest = 0; for (let j = 1; j <= 360; j++) { paid += rows(j).pay; interest += rows(j).interest; } near(paid, r.totalPaid, 0.01); near(interest, r.totalInterest, 0.01); near(rows(360).balance, 0, 1e-6); near(rows(1).pay, r.monthlyFirst); eq(rows(361).pay, 0); }));
  test("가격별 계산은 목표 가격 분석과 같다", () => { const m = model((i) => { i.targetPrice = 60000; }), q = m.quote(60000), t = m.result.target; eq(q.loan, t.loan); near(q.needEquity, t.needEquity); near(q.gap, t.gap); near(q.monthly, m.result.focus.repayment.monthlyFirst); });
  test("가격별 계산은 적용 기준 목록을 바꾸지 않는다", () => { const m = model(), n = m.result.rules.length; m.quote(300000, { cost: { areaOver85: true } }); eq(m.result.rules.length, n); });
  test("청약은 중개보수를 뺀다", () => { const m = model(); eq(m.quote(60000, { cost: { noBroker: true } }).cost.broker, 0); ok(m.quote(60000).cost.broker > 0); });

  // 매수: 직접 굴린 결과와 비교
  test("매수: 월별 계산을 따로 굴린 결과와 같다", () => { const m = model(), x = S.buyNow(m, buyA()), q = m.quote(60000), i = 4.5 / 1200, pay = q.loan * i / (1 - Math.pow(1 + i, -360)); let cash = 18000 - 6000, bal = q.loan;
    for (let k = 1; k <= 60; k++) { cash += cash > 0 ? cash * 2.5 / 1200 : 0; cash += 230 - (k <= 3 ? 30 : pay); if (k > 3) bal -= pay - bal * i; if (k === 3) cash += 15000 - 54000 - q.cost.total + q.loan; }
    near(x.cash, cash, 0.01); near(x.debt, bal, 0.01); near(x.equityEnd, cash + 60000 * Math.pow(1.02, 5) - bal, 0.01); near(x.need, q.needEquity); });
  test("매수: 보증금을 받기 전에 계약금이 모자라면 바로 알린다", () => { const x = S.buyNow(model((i) => { i.assets = { cash: 3000, leaseDeposit: 40000 }; }), buyA()); eq(x.shortMonth, 0); near(x.shortage, 3000); });
  test("매수: 납부 합계는 가격과 비용의 합", () => { const x = S.buyNow(model(), buyA()); near(x.schedule.reduce((t, r) => t + r.amount, 0), 60000 + x.quote.cost.total); });

  test("청약: 납부 일정의 합계와 시점", () => { const s = S.subscriptionSchedule(subA()); near(s.rows.reduce((t, r) => t + r.amount, 0), 61000); eq(s.rows.filter((r) => r.kind === "middle").length, 6); near(s.rows[1].amount, 6000); eq(s.rows[0].month, 0); ok(s.rows.every((r, k) => !k || r.month >= s.rows[k - 1].month)); ok(s.rows.filter((r) => r.kind === "middle").every((r) => r.month > 0 && r.month < 30)); });
  test("청약: 이자 후불 금액은 회차별 이자의 합", () => { const x = S.subscribe(model(), subA()), s = S.subscriptionSchedule(subA()); near(x.middleInterest, s.rows.filter((r) => r.kind === "middle").reduce((t, r) => t + 6000 * 0.04 * (30 - r.month) / 12, 0), 0.01); });
  test("청약: 무이자는 이자가 0, 매월 납부는 후불과 총액이 같다", () => { const m = model(); eq(S.subscribe(m, subA({ middleLoan: "free" })).middleInterest, 0); near(S.subscribe(m, subA({ middleLoan: "monthly" })).middleInterest, S.subscribe(m, subA()).middleInterest); });
  test("청약: 대출 없이 내면 중도금 시점에 자금이 줄어든다", () => { const m = model((i) => { i.assets = { cash: 20000 }; i.income.saving = 100; }), x = S.subscribe(m, subA({ middleLoan: "none" })); ok(x.shortMonth > 0 && x.shortMonth <= 30); eq(x.middleLoan, 0); });
  test("청약: 필요한 돈을 모두 내고 남은 현금이 맞는다", () => { const m = model(), x = S.subscribe(m, subA({ returnRate: 0, horizon: 30 })); near(x.cash, 18000 + 15000 + 200 * 30 - x.quote.needEquity - x.middleInterest, 0.01); });
  test("청약: 입주 전에 비교 기간이 끝나면 낸 돈만 자산으로 본다", () => { const x = S.subscribe(model(), subA({ horizon: 12, middleLoan: "none" })), s = S.subscriptionSchedule(subA()); near(x.homeValue, s.rows.filter((r) => r.month <= 12).reduce((t, r) => t + r.amount, 0)); eq(x.debt, 0); });

  test("전세: 매수 시점의 자금은 저축과 보증금의 합", () => { const x = S.rentFirst(model(), rentA({ returnRate: 0 })); near(x.monthlyRent, 50); near(x.savingPerMonth, 180); near(x.fundAtBuy, 33000 + 180 * 24); near(x.price, Math.round(50000 * 1.02 * 1.02)); eq(x.canBuy, x.buyGap <= 0.5); });
  test("전세: 살 수 있는 첫 달은 바로 전 달에는 부족하다", () => { const m = model((i) => { i.assets = { cash: 12000 }; }), a = rentA({ deposit: 15000, loan: 9000, growth: 0 }), x = S.rentFirst(m, a); ok(x.reachMonth > 1, "도달 " + x.reachMonth); ok(S.rentFirst(m, Object.assign({}, a, { stay: x.reachMonth })).canBuy); eq(S.rentFirst(m, Object.assign({}, a, { stay: x.reachMonth - 1 })).canBuy, false); });
  test("전세: 보증금이 모자라면 구입 시점을 계산하지 않는다", () => { const x = S.rentFirst(model(), rentA({ deposit: 90000, loan: 10000 })); eq(x.shortMonth, 0); eq(x.reachMonth, null); eq(x.canBuy, false); });
  test("세 전략 모두 총이자와 주거비가 음수가 아니다", () => { const m = model(); [S.buyNow(m, buyA()), S.subscribe(m, subA()), S.rentFirst(m, rentA())].forEach((x) => { ok(x.interest >= 0 && x.housingTotal >= x.interest - 1e-6 || x.kind === "subscribe", x.kind); eq(x.series.length, 6); }); });

  const futureA = (o) => Object.assign({ price: 90000, yearly: 500, when: 36, scenarios: policy.assumptions.scenarios.map((s) => Object.assign({}, s)) }, o);
  test("미래 계획: 자기자본은 시작 자금, 저축, 수익의 합", () => { const f = S.future(model(), futureA()); f.scenarios.forEach((s) => s.years.concat(s.target).forEach((y) => { near(y.equity, y.start + y.saved + y.gain); near(y.gap, y.need - y.equity); })); near(f.scenarios[1].target.saved, 200 * 36 + 500 * 3); });
  test("미래 계획: 수익률 0이면 수익이 없다", () => { const f = S.future(model(), futureA({ scenarios: [{ name: "가", saving: 100, returnRate: 0, growth: 0 }] })); eq(f.scenarios[0].target.gain, 0); near(f.scenarios[0].target.price, 90000); });
  test("미래 계획: 수익은 복리 공식과 같다", () => { const f = S.future(model(), futureA({ yearly: 0, scenarios: [{ name: "가", saving: 100, returnRate: 6, growth: 0 }] })), t = f.scenarios[0].target, i = 0.005; near(t.equity, 33000 * Math.pow(1 + i, 36) + 200 * (Math.pow(1 + i, 36) - 1) / i, 0.01); });
  test("미래 계획: 구매 가능 시점은 처음으로 필요 자기자본을 채운 달", () => { const f = S.future(model((i) => { i.assets = { cash: 15000 }; }), futureA({ price: 70000 })), s = f.scenarios[1]; ok(s.reachMonth > 0); eq(S.future(model((i) => { i.assets = { cash: 15000 }; }), futureA({ price: 70000, when: s.reachMonth })).scenarios[1].target.gap <= 0.5, true); ok(S.future(model((i) => { i.assets = { cash: 15000 }; }), futureA({ price: 70000, when: s.reachMonth - 1 })).scenarios[1].target.gap > 0); });
  test("미래 계획: 30년 안에 못 모으면 시점이 없다", () => eq(S.future(model((i) => { i.assets = { cash: 100 }; i.income.saving = 1; }), futureA({ price: 300000, yearly: 0 })).scenarios[0].reachMonth, null));

  test("빈 값과 잘못된 값 거부", () => { const m = model(); throwsOn("buyPrice", () => S.buyNow(m, buyA({ price: "" }))); throwsOn("subPrice", () => S.subscribe(m, subA({ price: 0 }))); throwsOn("subMiddle", () => S.subscribe(m, subA({ depositRate: 50 }))); throwsOn("subMoveIn", () => S.subscribe(m, subA({ moveIn: "" }))); throwsOn("subCount", () => S.subscribe(m, subA({ moveIn: 6 }))); throwsOn("subRate", () => S.subscribe(m, subA({ middleLoanRate: "" }))); throwsOn("rentLoan", () => S.rentFirst(m, rentA({ loan: 99999 }))); throwsOn("rentDeposit", () => S.rentFirst(m, rentA({ deposit: -1 }))); throwsOn("rentStay", () => S.rentFirst(m, rentA({ stay: 0 }))); throwsOn("futurePrice", () => S.future(m, futureA({ price: "" }))); throwsOn("futureWhen", () => S.future(m, futureA({ when: 1.5 }))); throwsOn("horizon", () => S.buyNow(m, buyA({ horizon: 0 }))); });
  test("저축액이 없으면 전략을 계산하지 않는다", () => { const m = model((i) => { i.income.saving = ""; }); throwsOn("saving", () => S.buyNow(m, buyA())); throwsOn("saving", () => S.future(m, futureA())); });
  test("결과를 저장했다 읽어도 값이 같다", () => { const m = model(), all = { r: m.result, b: S.buyNow(m, buyA()), s: S.subscribe(m, subA()), t: S.rentFirst(m, rentA()), f: S.future(m, futureA()) }; const text = JSON.stringify(all); eq(JSON.stringify(JSON.parse(text)), text); ok(!/null,null,null,null/.test(JSON.stringify(all.f))); ok(text.length < 120000, "크기 " + text.length); });

  const copy = () => JSON.parse(JSON.stringify(policy));
  test("기준 검사: 정상 기준은 통과", () => { eq(E.policyProblem(copy(), policy), null); const p = copy(); p.rules.find((r) => r.id === "ltv.regulated").value = 50; eq(E.policyProblem(p, policy), null); eq(E.model({ region: "11440", homeCount: 0, assets: { cash: 50000 }, debts: [], income: { self: 20000 }, loan: { rate: 4, years: 30, method: "annuity" }, targetPrice: 50000 }, p, "2026-12-26").result.target.ltv, 50); });
  test("기준 검사: 빠진 항목, 잘못된 형식, 겹친 시행일을 막는다", () => { const bad = (fn) => { const p = copy(); fn(p); ok(E.policyProblem(p, policy), "통과하면 안 됨"); }; bad((p) => { p.rules = p.rules.filter((r) => r.id !== "tax.acquisition"); }); bad((p) => { p.rules.find((r) => r.id === "ltv.general").value = "70"; }); bad((p) => { p.rules.find((r) => r.id === "ltv.general").value = -1; }); bad((p) => { p.rules.find((r) => r.id === "cap.metro").value = []; }); bad((p) => { delete p.rules.find((r) => r.id === "tax.acquisition").value.high; }); bad((p) => { p.rules.push(JSON.parse(JSON.stringify(p.rules[0]))); }); bad((p) => { p.rules.push(Object.assign({}, p.rules[0], { id: "unknown.rule" })); }); bad((p) => { p.assumptions.rate.value = 99; }); eq(Boolean(E.policyProblem(null, policy)), true); });
  log(passed + "개 통과, " + errors.length + "개 실패"); errors.forEach((e) => log("실패 " + e)); if (errors.length) fail();
})(function () {
  if (typeof require === "function") {
    const path = require("path"), dir = path.join(__dirname, "../../apps/subscription-insight/planner");
    return { E: require(path.join(dir, "engine.js")), S: require(path.join(dir, "strategy.js")), policy: JSON.parse(require("fs").readFileSync(path.join(dir, "policy.json"), "utf8")), log: console.log, fail: () => { process.exitCode = 1; } };
  }
  return { E: globalThis.KREI_PLANNER, S: globalThis.KREI_STRATEGY, policy: globalThis.POLICY, log: print, fail: () => { throw new Error("실패"); } };
});
