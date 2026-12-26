/* KREI 내 집 마련 설계: 전략 비교와 미래 자금계획 계산
 * engine.js가 만든 결과(result)와 가격별 계산 함수(quote)만 사용한다. 금액은 만원, 기간은 개월, 비율은 %다. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.KREI_STRATEGY = factory(root.KREI_PLANNER);
})(typeof globalThis !== "undefined" ? globalThis : this, function (E) {
  "use strict";
  const LIMIT = 360, SMALL = 0.5; // 최대 30년, 5천원 미만 차이는 반올림 오차로 본다.
  const empty = (x) => x === "" || x === null || x === undefined;
  const orElse = (x, d) => (empty(x) ? d : x);
  function months(value, field, label, min, max) {
    const n = E.ranged(value, field, label, min, max);
    if (!Number.isInteger(n)) throw new E.InputError(field, E.topic(label) + " 정수로 입력해 주세요.");
    return n;
  }

  /* 월 단위 현금 흐름. flows는 그 달에 한 번 생기는 돈, monthly는 매월 남거나 모자라는 돈이다. */
  function cashflow(start, count, returnRate, flows, monthly) {
    let balance = start + (flows[0] || 0), gain = 0, low = { month: 0, balance }, short = balance < -SMALL ? 0 : null;
    const series = [balance];
    for (let k = 1; k <= count; k++) {
      const g = balance > 0 ? balance * returnRate / 1200 : 0; // 모자라는 돈에는 수익도 이자도 붙이지 않는다.
      gain += g; balance += g + monthly(k) + (flows[k] || 0); series.push(balance);
      if (balance < low.balance) low = { month: k, balance };
      if (short === null && balance < -SMALL) short = k;
    }
    return { series, end: balance, gain, shortMonth: short, shortage: Math.max(0, -low.balance), lowest: low };
  }
  /* 상환 개시 후 j번째 달의 상환액, 이자, 남은 원금 */
  function mortgage(principal, loan) {
    const n = loan.years * 12, i = loan.rate / 1200, rows = [{ pay: 0, interest: 0, balance: principal }];
    const level = i === 0 ? principal / n : principal * i / (1 - Math.pow(1 + i, -n));
    for (let j = 1, b = principal; j <= n; j++) {
      const interest = b * i, part = loan.method === "annuity" ? level - interest : loan.method === "principal" ? principal / n : j === n ? b : 0;
      b = Math.max(0, b - part); rows.push({ pay: interest + part, interest, balance: b });
    }
    return (j) => rows[Math.min(Math.max(0, j), n)] && (j > n ? { pay: 0, interest: 0, balance: 0 } : rows[Math.max(0, j)]);
  }
  const grow = (price, rate, k) => price * Math.pow(1 + rate / 100, k / 12);

  function money(result) {
    const eq = result.equity, c = result.cash, later = eq.lease + eq.saleNet;
    return { own: eq.available - eq.shortfall, now: eq.available - eq.shortfall - later, later, current: c.housingRelief, free: c.saving + c.housingRelief + c.debtRelief };
  }

  /* 같은 기간과 가정으로 세 전략을 계산한다. */
  function common(result, a) {
    if (!result.budget) throw new E.InputError("saving", "월 저축 가능 금액을 입력해야 전략을 비교할 수 있습니다.");
    return Object.assign(money(result), { horizon: months(a.horizon, "horizon", "비교 기간(개월)", 12, LIMIT), growth: E.ranged(orElse(a.growth, 0), "growth", "주택가격 변동률", -20, 20), returnRate: E.ranged(orElse(a.returnRate, 0), "returnRate", "금융자산 수익률", 0, 20), loan: result.loan });
  }
  function finish(kind, m, flow, extra) {
    return Object.assign({ kind, horizon: m.horizon, shortMonth: flow.shortMonth, shortage: flow.shortage, series: flow.series.filter((_, k) => k % 12 === 0).map((x) => Math.round(x)), cash: flow.end }, extra);
  }

  function buyNow(model, a) {
    const m = common(model.result, a), price = E.amount(a.price, "buyPrice", "매매가격");
    if (price <= 0) throw new E.InputError("buyPrice", "살 집의 매매가격을 입력해 주세요.");
    const rate = E.ranged(a.depositRate, "buyDeposit", "계약금 비율", 0, 100), T = months(a.moveIn, "buyMoveIn", "잔금까지 기간(개월)", 1, 60);
    const q = model.quote(price), deposit = price * rate / 100, rows = mortgage(q.loan, m.loan), H = m.horizon;
    const flows = { 0: -deposit }; flows[T] = m.later - (price - deposit) - q.cost.total + q.loan;
    const flow = cashflow(m.now, H, m.returnRate, flows, (k) => m.free - (k <= T ? m.current : rows(k - T).pay));
    let interest = 0, housing = 0; for (let k = 1; k <= H; k++) { interest += k > T ? rows(k - T).interest : 0; housing += k <= T ? m.current : rows(k - T).pay; }
    const lived = H >= T, value = grow(price, m.growth, H);
    return finish("buy", m, flow, { price, quote: q, moveIn: T, upfront: deposit, need: q.needEquity, gap: q.gap, interest, housingTotal: housing, monthlyAfter: q.monthly,
      schedule: [{ name: "계약금", month: 0, amount: deposit, how: "자기자본" }, { name: "잔금", month: T, amount: price - deposit, how: "자기자본과 주택담보대출", loan: q.loan }, { name: "세금과 부대비용", month: T, amount: q.cost.total, how: "자기자본" }],
      homeValue: lived ? value : deposit, debt: lived ? rows(H - T).balance : 0, equityEnd: flow.end + (lived ? value - rows(H - T).balance : deposit) });
  }

  /* 청약 납부 일정. 중도금은 계약과 입주 사이에 같은 간격으로 낸다고 본다. */
  function subscriptionSchedule(a) {
    const price = E.amount(a.price, "subPrice", "분양가격"), option = E.amount(a.option, "subOption", "발코니 확장·유상 옵션");
    if (price <= 0) throw new E.InputError("subPrice", "공고문의 분양가격을 입력해 주세요.");
    const d = E.ranged(a.depositRate, "subDeposit", "계약금 비율", 0, 100), mid = E.ranged(a.middleRate, "subMiddle", "중도금 비율", 0, 100);
    if (d + mid > 100) throw new E.InputError("subMiddle", "계약금과 중도금 비율의 합이 100%를 넘습니다.");
    const T = months(a.moveIn, "subMoveIn", "입주까지 기간(개월)", 1, 120), n = mid > 0 ? months(a.middleCount, "subCount", "중도금 횟수", 1, 12) : 0;
    if (n >= T) throw new E.InputError("subCount", "중도금 횟수가 입주까지의 개월 수보다 적어야 합니다.");
    const rows = [{ name: "계약금", month: 0, rate: d, amount: price * d / 100, kind: "deposit" }];
    for (let k = 1; k <= n; k++) rows.push({ name: "중도금 " + k + "회", month: Math.round(T * k / (n + 1)), rate: mid / n, amount: price * mid / 100 / n, kind: "middle" });
    rows.push({ name: "잔금", month: T, rate: 100 - d - mid, amount: price * (100 - d - mid) / 100, kind: "balance" });
    if (option) rows.push({ name: "발코니 확장·옵션", month: T, rate: null, amount: option, kind: "option" });
    return { price, option, moveIn: T, rows, total: price + option };
  }
  const MIDDLE = { monthly: "매월 이자 납부", deferred: "이자 후불(입주 때 납부)", free: "무이자", none: "대출 없이 직접 납부" };
  function subscribe(model, a) {
    const m = common(model.result, a), s = subscriptionSchedule(a), T = s.moveIn, H = m.horizon, mode = a.middleLoan;
    if (!MIDDLE[mode]) throw new E.InputError("subLoan", "중도금 납부 방법을 선택해 주세요.");
    const rate = mode === "monthly" || mode === "deferred" ? E.ranged(a.middleLoanRate, "subRate", "중도금대출 금리", 0, 20) : 0;
    const q = model.quote(s.total, { cost: { noBroker: true } }), rows = mortgage(q.loan, m.loan), flows = {};
    const add = (k, x) => { flows[k] = (flows[k] || 0) + x; };
    const middle = s.rows.filter((x) => x.kind === "middle"), borrowed = mode === "none" ? 0 : middle.reduce((t, x) => t + x.amount, 0);
    const owed = (k) => (mode === "none" ? 0 : middle.filter((x) => x.month < k).reduce((t, x) => t + x.amount, 0)); // k번째 달에 이자가 붙는 중도금대출 잔액
    s.rows.forEach((x) => { if (x.kind !== "middle" || mode === "none") add(x.month, -x.amount); });
    let middleInterest = 0; for (let k = 1; k <= T; k++) middleInterest += owed(k) * rate / 1200;
    add(T, m.later + q.loan - borrowed - q.cost.total - (mode === "deferred" ? middleInterest : 0));
    const monthInterest = (k) => (mode === "monthly" ? owed(k) * rate / 1200 : 0);
    const flow = cashflow(m.now, H, m.returnRate, flows, (k) => m.free - (k <= T ? m.current + monthInterest(k) : rows(k - T).pay));
    let interest = 0, housing = 0;
    for (let k = 1; k <= H; k++) { interest += k <= T ? (mode === "monthly" ? monthInterest(k) : 0) : rows(k - T).interest; housing += k <= T ? m.current + monthInterest(k) : rows(k - T).pay; }
    if (mode === "deferred" && H >= T) interest += middleInterest;
    const lived = H >= T, value = grow(s.total, m.growth, H);
    const paid = s.rows.filter((x) => x.month <= H && (x.kind !== "middle" || mode === "none")).reduce((t, x) => t + x.amount, 0);
    const atMoveIn = s.rows.filter((x) => x.month === T).reduce((t, x) => t + x.amount, 0) + borrowed + q.cost.total + (mode === "deferred" ? middleInterest : 0);
    return finish("subscribe", m, flow, { price: s.total, quote: q, moveIn: T, upfront: s.rows[0].amount, need: q.needEquity + (mode === "monthly" || mode === "deferred" ? middleInterest : 0), gap: q.gap, interest, housingTotal: housing, monthlyAfter: q.monthly,
      schedule: s.rows.map((x) => ({ name: x.name, month: x.month, rate: x.rate, amount: x.amount, how: x.kind === "middle" && mode !== "none" ? "중도금대출" : x.kind === "balance" ? "자기자본과 주택담보대출" : "자기자본", loan: x.kind === "balance" ? q.loan : 0 })).concat([{ name: "세금과 부대비용", month: T, amount: q.cost.total, how: "자기자본" }]),
      middleMode: MIDDLE[mode], middleLoan: borrowed, middleInterest, atMoveIn, atMoveInCash: Math.max(0, atMoveIn - q.loan), homeValue: lived ? value : paid, debt: lived ? rows(H - T).balance : 0, equityEnd: flow.end + (lived ? value - rows(H - T).balance : paid) });
  }

  function rentFirst(model, a) {
    const m = common(model.result, a), H = m.horizon, deposit = E.amount(a.deposit, "rentDeposit", "전세보증금"), jl = E.amount(a.loan, "rentLoan", "전세자금대출");
    if (deposit <= 0) throw new E.InputError("rentDeposit", "들어갈 집의 전세보증금을 입력해 주세요.");
    if (jl > deposit) throw new E.InputError("rentLoan", "전세자금대출이 보증금보다 많습니다.");
    const rate = jl > 0 ? E.ranged(a.rate, "rentRate", "전세자금대출 금리", 0, 20) : 0, T = months(a.stay, "rentStay", "전세 거주 기간(개월)", 1, 240);
    const target = E.amount(a.price, "rentTarget", "나중에 살 집의 현재 가격"); if (target <= 0) throw new E.InputError("rentTarget", "나중에 살 집의 현재 가격을 입력해 주세요.");
    const rent = jl * rate / 1200, first = { 0: m.later - deposit + jl };
    const path = cashflow(m.now, LIMIT, m.returnRate, first, () => m.free - rent), fund = (k) => path.series[k] + deposit - jl;
    const priceAt = (k) => Math.round(grow(target, m.growth, k)), q = model.quote(priceAt(T)), can = fund(T) >= q.needEquity - SMALL && path.shortMonth === null;
    let reach = null; if (path.shortMonth === null) for (let k = 1; k <= LIMIT; k++) if (fund(k) >= model.quote(priceAt(k)).needEquity) { reach = k; break; }
    const flows = Object.assign({}, first), rows = mortgage(q.loan, m.loan); if (can) flows[T] = deposit - jl - q.needEquity;
    const flow = cashflow(m.now, H, m.returnRate, flows, (k) => m.free - (can && k > T ? rows(k - T).pay : rent));
    let interest = 0, housing = 0; for (let k = 1; k <= H; k++) { const own = can && k > T; interest += own ? rows(k - T).interest : rent; housing += own ? rows(k - T).pay : rent; }
    const bought = can && H >= T, value = bought ? grow(target, m.growth, H) : 0;
    // 계획한 시점에 살 수 없으면 일정표도 실제로 살 수 있는 시점과 그때 가격으로 적는다.
    const back = can ? T : reach, bq = can ? q : reach === null ? null : model.quote(priceAt(reach));
    return finish("rent", m, flow, { price: priceAt(T), quote: q, moveIn: 0, buyMonth: T, canBuy: can, reachMonth: reach, upfront: deposit - jl, need: deposit - jl, gap: deposit - jl - m.own, interest, housingTotal: housing, monthlyRent: rent, monthlyAfter: q.monthly,
      fundAtBuy: fund(T), buyNeed: q.needEquity, buyGap: q.needEquity - fund(T), equityGrowth: fund(T) - m.own, savingPerMonth: m.free - rent,
      schedule: [{ name: "전세보증금", month: 0, amount: deposit, how: jl ? "자기자본과 전세자금대출" : "자기자본", loan: jl }].concat(bq ? [{ name: "보증금 반환", month: back, amount: deposit, how: jl ? "전세자금대출을 갚고 남은 돈을 구입에 사용" : "구입에 사용" }, { name: "주택 구입", month: back, amount: bq.price + bq.cost.total, how: "자기자본과 주택담보대출", loan: bq.loan }] : []),
      homeValue: value, debt: bought ? rows(H - T).balance : jl, equityEnd: flow.end + (bought ? value - rows(H - T).balance : deposit - jl) });
  }

  /* 미래 자금계획: 저축으로 늘어난 돈과 투자수익으로 늘어난 돈을 나누어 기록한다. */
  function future(model, a) {
    const r = model.result; if (!r.budget) throw new E.InputError("saving", "월 저축 가능 금액을 입력해야 자금계획을 계산할 수 있습니다.");
    const price = E.amount(a.price, "futurePrice", "목표 주택가격"); if (price <= 0) throw new E.InputError("futurePrice", "목표 주택가격을 입력해 주세요.");
    const yearly = E.amount(a.yearly, "futureYearly", "연간 추가 저축액"), when = months(a.when, "futureWhen", "목표 구매 시점(개월)", 1, LIMIT), start = r.equity.available, monthly = r.cash.saving + r.cash.debtRelief;
    const show = Math.min(30, Math.max(5, Math.ceil(when / 12) + 2));
    const list = a.scenarios.map((s, x) => {
      const f = "sc" + x, name = s.name, save = E.ranged(s.saving, f + "saving", name + " 저축 비율", 0, 300) / 100, ret = E.ranged(s.returnRate, f + "return", name + " 수익률", 0, 20), growth = E.ranged(s.growth, f + "growth", name + " 가격 변동률", -20, 20);
      const at = (k, saved, gain) => { const p = Math.max(1, Math.round(grow(price, growth, k))), q = model.quote(p), equity = start + saved + gain; return { month: k, price: p, need: q.needEquity, loan: q.loan, pay: q.monthly, start, saved, gain, equity, gap: q.needEquity - equity }; };
      let saved = 0, gain = 0, reach = null, target = null; const years = [];
      for (let k = 0; k <= LIMIT; k++) {
        if (k) { gain += (start + saved + gain) * ret / 1200; saved += monthly * save + (k % 12 === 0 ? yearly * save : 0); }
        if (reach !== null && k > when && k > show * 12) break;
        const p = at(k, saved, gain); if (reach === null && p.gap <= SMALL) reach = k; if (k === when) target = p; if (k % 12 === 0 && k <= show * 12) years.push(p);
      }
      return { id: s.id, name, saving: Number(s.saving), returnRate: ret, growth, reachMonth: reach, target, years };
    });
    return { price, yearly, monthly, when, start, showYears: show, scenarios: list };
  }

  return { LIMIT, MIDDLE, cashflow, mortgage, buyNow, subscriptionSchedule, subscribe, rentFirst, future };
});
