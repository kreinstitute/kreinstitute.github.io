/* KREI HOME PLANNER 금융 계산 엔진
 * 금액은 모두 만원, 금리와 비율은 % 단위다. 화면 코드와 분리되어 있으며 규제 기준은 policy.json에서만 읽는다. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KREI_PLANNER = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "2.0.0";
  const MAX_AMOUNT = 10000000; // 1,000억원
  const METHODS = { annuity: "원리금균등", principal: "원금균등", bullet: "만기일시" };

  class InputError extends Error {
    constructor(field, message) { super(message); this.name = "InputError"; this.field = field; }
  }

  // 받침에 따라 은·는을 고른다. 한글이 아닌 끝 글자는 '는'으로 둔다.
  function topic(label) { const c = String(label).replace(/\([^)]*\)$/, "").slice(-1).charCodeAt(0) - 0xac00; return label + (c >= 0 && c < 11172 && c % 28 ? "은" : "는"); }

  function amount(value, field, label) {
    if (value === "" || value === null || value === undefined) return 0;
    const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
    if (!Number.isFinite(n)) throw new InputError(field, topic(label) + " 숫자로 입력해 주세요.");
    if (n < 0) throw new InputError(field, topic(label) + " 0 이상이어야 합니다.");
    if (n > MAX_AMOUNT) throw new InputError(field, label + " 금액이 너무 큽니다. 만원 단위로 입력했는지 확인해 주세요.");
    return n;
  }
  function ranged(value, field, label, min, max) {
    const n = value === "" || value === null || value === undefined ? NaN : Number(value);
    if (!Number.isFinite(n) || n < min || n > max) throw new InputError(field, topic(label) + " " + min + "~" + max + " 사이로 입력해 주세요.");
    return n;
  }

  /* ── 규제 기준 ── */
  function createRules(policy, date) {
    if (!policy || !Array.isArray(policy.rules)) throw new Error("POLICY_MISSING");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw new Error("BASIS_DATE_MISSING");
    const used = new Map();
    function find(id) {
      const all = policy.rules.filter((r) => r.id === id).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      if (!all.length) throw new Error("POLICY_RULE_MISSING:" + id);
      const live = all.filter((r) => r.effectiveFrom <= date && (!r.effectiveTo || r.effectiveTo >= date)).pop();
      if (live) return live;
      // 기간이 지난 기준은 마지막 값을 쓰되 확인이 필요하다고 표시한다.
      return Object.assign({}, all[all.length - 1], { status: "needs_check", note: "이 기준의 적용 기간이 지났거나 시작 전입니다." });
    }
    return {
      date, policy,
      get(id) { const r = find(id); used.set(id, r); return r.value; },
      peek(id) { return find(id); },
      // 가격을 탐색하는 동안 스친 기준은 적용 기준으로 기록하지 않는다.
      silent() { return { date, policy, get: (id) => find(id).value, peek: find }; },
      used() { return Array.from(used.values()); }
    };
  }

  function regionInfo(code, rules) {
    if (!/^\d{5}$/.test(String(code || ""))) throw new InputError("region", "주택을 구입할 시·군·구를 선택해 주세요.");
    const hit = (list) => list.some((c) => (c.endsWith("*") ? code.startsWith(c.slice(0, -1)) : c === code));
    const metro = rules.policy.metroPrefixes.includes(code.slice(0, 2));
    const extra = rules.peek("region.regulated.2026");
    const regulated = hit(rules.get("region.regulated")) || (extra.effectiveFrom <= rules.date && hit(rules.get("region.regulated.2026")));
    return { code, metro, regulated, strict: metro || regulated };
  }

  /* ── 상환액 ── */
  function repayment(principal, annualRate, months, method) {
    const p = amount(principal, "principal", "대출금");
    const rate = ranged(annualRate, "rate", "금리", 0, 30);
    const n = ranged(months, "months", "대출 기간(개월)", 1, 600);
    if (!Number.isInteger(n)) throw new InputError("months", "대출 기간은 개월 단위 정수여야 합니다.");
    const i = rate / 1200;
    let first, last, total, firstYear;
    const y = Math.min(12, n);
    if (method === "annuity") {
      first = last = i === 0 ? p / n : (p * i) / (1 - Math.pow(1 + i, -n));
      total = first * n; firstYear = first * y;
    } else if (method === "principal") {
      const base = p / n;
      first = base + p * i; last = base + base * i;
      total = p + (i * p * (n + 1)) / 2;
      firstYear = base * y + i * (p * y - (base * y * (y - 1)) / 2);
    } else if (method === "bullet") {
      first = p * i; last = p + p * i; total = p + p * i * n;
      firstYear = p * i * y + (n <= 12 ? p : 0);
    } else throw new InputError("method", "상환 방식을 선택해 주세요.");
    return { method, principal: p, annualRate: rate, months: n, monthlyFirst: first, monthlyLast: last, firstYear, totalInterest: total - p, totalPaid: total };
  }

  /* ── 자금 현황 ── */
  function equity(a) {
    const cash = amount(a.cash, "cash", "현금"), deposit = amount(a.deposit, "deposit", "예금·적금");
    const stocks = amount(a.stocks, "stocks", "주식"), funds = amount(a.funds, "funds", "펀드·ETF"), otherFin = amount(a.otherFinancial, "otherFinancial", "기타 금융자산");
    const lease = amount(a.leaseDeposit, "leaseDeposit", "돌려받을 보증금"), estate = amount(a.realEstate, "realEstate", "기존 부동산"), other = amount(a.otherAssets, "otherAssets", "기타 자산");
    const ratio = a.sellRatio === "" || a.sellRatio === undefined || a.sellRatio === null ? 100 : ranged(a.sellRatio, "sellRatio", "매각 후 사용 가능 비율", 0, 100);
    const saleNet = amount(a.homeSaleNet, "homeSaleNet", "기존 주택 처분 후 받을 돈");
    const reserve = amount(a.emergency, "emergency", "비상예비자금"), payoff = amount(a.payoff, "payoff", "구입 전에 갚을 대출금");
    const financial = cash + deposit + stocks + funds + otherFin;
    const liquid = cash + deposit + otherFin + (stocks + funds) * ratio / 100;
    const raw = liquid + lease + saleNet - reserve - payoff;
    return { totalAssets: financial + lease + estate + other, financial, liquid, lease, saleNet, reserve, payoff, sellRatio: ratio, available: Math.max(0, raw), shortfall: Math.max(0, -raw) };
  }

  const DEBT_TYPES = { mortgage: "주택담보대출", credit: "신용대출", auto: "자동차대출", student: "학자금대출", other: "기타 대출" };
  function debts(list, rules) {
    const rows = (list || []).map((d, k) => {
      const f = "debt" + k, name = DEBT_TYPES[d.type] || DEBT_TYPES.other;
      const balance = amount(d.balance, f, name + " 잔액"), monthly = amount(d.monthly, f, name + " 월 상환액");
      const rate = d.rate === "" || d.rate === undefined || d.rate === null ? null : ranged(d.rate, f, name + " 금리", 0, 30);
      return { type: d.type, name, balance, monthly, rate, repaid: Boolean(d.repaid) };
    }).filter((d) => d.balance > 0 || d.monthly > 0);
    const kept = rows.filter((d) => !d.repaid);
    const creditTotal = kept.filter((d) => d.type === "credit").reduce((s, d) => s + d.balance, 0);
    let needsRate = false;
    let annual = 0;
    kept.forEach((d) => {
      if (d.type === "credit") {
        // 신용대출은 실제 상환액이 아니라 산정만기로 나눈 원금과 이자를 반영한다.
        const stress = creditTotal > rules.get("dsr.threshold") ? rules.get("stress.other") : 0;
        if (d.rate === null) needsRate = true;
        d.annualForDsr = d.balance / rules.get("dsr.creditTerm") + d.balance * ((d.rate || 0) + stress) / 100;
      } else d.annualForDsr = d.monthly * 12;
      if (d.balance > 0 && d.monthly === 0 && d.type !== "credit") needsRate = true;
      annual += d.annualForDsr;
    });
    return { rows, totalBalance: rows.reduce((s, d) => s + d.balance, 0), keptBalance: kept.reduce((s, d) => s + d.balance, 0), monthly: rows.reduce((s, d) => s + d.monthly, 0), keptMonthly: kept.reduce((s, d) => s + d.monthly, 0), annualForDsr: annual, incomplete: needsRate };
  }

  /* ── LTV·한도 ── */
  function ltvRule(region, home) {
    const buyerWithoutHome = home.count === 0 || (home.count === 1 && home.disposal);
    if (!buyerWithoutHome) return region.strict ? "ltv.additional.metro" : "ltv.additional.local";
    if (home.count === 0 && home.firstTime) return region.strict ? "ltv.first.metro" : "ltv.first.local";
    return region.regulated ? "ltv.regulated" : "ltv.general";
  }
  function loanCap(price, region, rules) {
    if (!region.strict) return Infinity;
    return rules.get("cap.metro").find((t) => t.upTo === null || price <= t.upTo).cap;
  }

  /* ── DSR ── */
  function stressRate(region, loan, rules) {
    const base = rules.get(region.strict ? "stress.metro" : "stress.local");
    const ratio = rules.get(region.strict ? "stress.ratio.metro" : "stress.ratio.local");
    const table = rules.get("stress.type");
    let type = 100;
    if (loan.rateType === "fixed") type = 0;
    else if ((loan.rateType === "mixed" || loan.rateType === "periodic") && loan.fixedYears >= 5) {
      const share = loan.fixedYears / loan.years * 100;
      const at = table.shares.findIndex((s) => share < s);
      type = table[region.strict ? "step3" : "step2"][loan.rateType][at === -1 ? 3 : at];
    }
    return { base, ratio, type, applied: base * ratio / 100 * type / 100 };
  }
  function dsrLoan(ctx) {
    const { income, existing, loan, region, rules, lender } = ctx;
    const limit = rules.get(lender === "nonbank" ? "dsr.limit.nonbank" : "dsr.limit.bank");
    const threshold = rules.get("dsr.threshold");
    const stress = stressRate(region, loan, rules);
    const free = Math.max(0, threshold - existing.keptBalance); // 총대출 1억원 이하이면 차주단위 DSR 대상이 아니다.
    if (loan.method === "bullet") return { limit, threshold, stress, supported: false, max: null, room: null };
    const room = Math.max(0, income * limit / 100 - existing.annualForDsr);
    const perUnit = repayment(1, Math.min(30, loan.rate + stress.applied), loan.years * 12, loan.method).firstYear;
    return { limit, threshold, stress, supported: true, room, max: Math.max(free, room / perUnit), byIncome: room / perUnit, exemptUpTo: free };
  }
  function dsrOf(principal, ctx) {
    if (!ctx.income || ctx.loan.method === "bullet") return null;
    const s = stressRate(ctx.region, ctx.loan, ctx.rules);
    const years = ctx.loan.years * 12;
    const withStress = repayment(principal, Math.min(30, ctx.loan.rate + s.applied), years, ctx.loan.method).firstYear;
    const plain = repayment(principal, ctx.loan.rate, years, ctx.loan.method).firstYear;
    return { existingAnnual: ctx.existing.annualForDsr, newAnnual: plain, newAnnualStressed: withStress, totalAnnual: ctx.existing.annualForDsr + withStress,
      ratio: (ctx.existing.annualForDsr + withStress) / ctx.income * 100, ratioPlain: (ctx.existing.annualForDsr + plain) / ctx.income * 100,
      applies: ctx.existing.keptBalance + principal > ctx.rules.get("dsr.threshold") };
  }

  /* ── 취득 부대비용 ── */
  function acquisitionCost(price, o, rules) {
    const p = amount(price, "price", "주택 가격");
    const after = (o.count === 1 && o.disposal ? 0 : o.count) + 1;
    const tier = o.regulated ? (after >= 3 ? "top" : after === 2 ? "mid" : null) : (after >= 4 ? "top" : after === 3 ? "mid" : null);
    const t = rules.get("tax.acquisition");
    let rate;
    if (p <= t.lowUpTo) rate = t.low;
    else if (p <= t.highFrom) rate = Math.round((p * 2 / 30000 - 3) * 100) / 100; // 세율 소수점 넷째 자리까지(예: 0.0167)
    else rate = t.high;
    const baseRate = rate;
    const relief = rules.get("tax.firstRelief");
    const first = o.firstTime && o.count === 0 && p <= relief.maxPrice;
    if (tier && !first) rate = rules.get("tax.heavy")[tier];
    const gross = p * rate / 100;
    const reliefAmount = first ? Math.min(relief.relief, gross) : 0;
    const e = rules.get("tax.education");
    const education = p * (tier && !first ? e.heavy : baseRate * e.shareOfRate / 100) / 100;
    const rural = o.areaOver85 ? p * (tier && !first ? rules.get("tax.rural.heavy")[tier] : rules.get("tax.rural")) / 100 : 0;
    const fee = rules.get(p < 20000 ? "fee.broker.low" : "fee.broker").find((x) => x.below === null || p < x.below);
    const broker = o.noBroker ? 0 : fee.max === null ? p * fee.rate / 100 : Math.min(fee.max, p * fee.rate / 100);
    const extra = amount(o.legal, "legal", "법무·등기 비용") + amount(o.moving, "moving", "이사 비용") + amount(o.repair, "repair", "수리·인테리어 비용") + amount(o.otherCost, "otherCost", "기타 비용");
    const tax = gross - reliefAmount + education + rural;
    return { taxRate: rate, acquisitionTax: gross - reliefAmount, relief: reliefAmount, education, rural, tax, brokerRate: fee.rate, broker, extra, heavy: Boolean(tier && !first), total: tax + broker + extra };
  }

  /* ── 주택 가격별 자금 구성과 구매 가능 금액 ── */
  function plan(price, ctx, loanLimit) {
    const ltv = ctx.rules.get(ltvRule(ctx.region, ctx.home));
    const byLtv = price * ltv / 100, cap = loanCap(price, ctx.region, ctx.rules);
    const dsrMax = ctx.dsr.supported ? ctx.dsr.max : Infinity;
    const options = [["ltv", byLtv], ["cap", cap], ["dsr", dsrMax]];
    if (loanLimit !== undefined) options.push(["cashflow", loanLimit]);
    options.sort((a, b) => a[1] - b[1]);
    const loan = Math.max(0, Math.floor(options[0][1]));
    const cost = acquisitionCost(price, Object.assign({}, ctx.cost, ctx.home, { regulated: ctx.region.regulated }), ctx.rules);
    return { price, ltv, byLtv, cap: Number.isFinite(cap) ? cap : null, byDsr: ctx.dsr.supported ? dsrMax : null, loan, binding: options[0][0], cost, needEquity: price + cost.total - loan };
  }
  function solve(ctx, loanLimit) {
    const own = ctx.equity.available, step = 100;
    const probe = Object.assign({}, ctx, { rules: ctx.rules.silent() });
    // 필요한 자기자본은 가격이 오를수록 커지므로 100만원 단위 이분 탐색으로 상한을 찾는다.
    let lo = 0, hi = Math.floor(MAX_AMOUNT / step);
    if (plan(step, probe, loanLimit).needEquity > own) return null;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (plan(mid * step, probe, loanLimit).needEquity <= own) lo = mid; else hi = mid - 1;
    }
    return lo ? plan(lo * step, ctx, loanLimit) : null;
  }

  const BUDGET = {
    low: { share: 60, shock: 2, label: "여유 있게" },
    high: { share: 80, shock: 1, label: "상단" }
  };
  function budget(ctx, cash) {
    const surplus = cash.saving + cash.housingRelief + cash.debtRelief;
    const make = (k) => {
      const b = BUDGET[k], monthly = surplus * b.share / 100;
      const per = repayment(1, Math.min(30, ctx.loan.rate + b.shock), ctx.loan.years * 12, ctx.loan.method).monthlyFirst;
      const limit = per > 0 ? monthly / per : 0;
      return { share: b.share, shock: b.shock, label: b.label, monthly, loanLimit: limit, plan: solve(ctx, limit) };
    };
    return { surplus, low: make("low"), high: make("high") };
  }

  function rateTable(principal, years, rates) {
    return rates.map((rate) => ({ rate, annuity: repayment(principal, rate, years * 12, "annuity"), principal: repayment(principal, rate, years * 12, "principal"), bullet: repayment(principal, rate, years * 12, "bullet") }));
  }

  /* 같은 재무 조건으로 다른 가격의 주택을 샀을 때를 계산한다. 전략 비교, 아파트 찾기, 미래 자금계획이 함께 쓴다. */
  function quoteFor(ctx) {
    const base = Object.assign({}, ctx, { rules: ctx.rules.silent() });
    return function (price, o) {
      const p = amount(price, "price", "주택 가격"), opt = o || {};
      if (p <= 0) throw new InputError("price", "주택 가격을 입력해 주세요.");
      const c = opt.cost ? Object.assign({}, base, { cost: Object.assign({}, base.cost, opt.cost) }) : base;
      const out = plan(p, c, opt.loanLimit), n = ctx.loan.years * 12;
      out.gap = out.needEquity - ctx.equity.available;
      out.monthly = out.loan > 0 ? repayment(out.loan, ctx.loan.rate, n, ctx.loan.method).monthlyFirst : 0;
      return out;
    };
  }

  /* 화면과 PDF가 함께 쓰는 단일 결과 객체 */
  function evaluate(input, policy, date) { return model(input, policy, date).result; }
  function model(input, policy, date) {
    const rules = createRules(policy, date);
    const region = regionInfo(input.region, rules);
    const count = ranged(input.homeCount, "homeCount", "보유 주택 수", 0, 20);
    const home = { count, disposal: count === 1 && Boolean(input.disposal), firstTime: count === 0 && Boolean(input.firstTime) };
    const ex = debts(input.debts, rules);
    // 구입 전에 갚기로 한 대출은 자기자본에서 빼고 DSR에서도 제외한다.
    const eq = equity(Object.assign({}, input.assets, { payoff: ex.totalBalance - ex.keptBalance }));
    const inc = input.income || {};
    const own = amount(inc.self, "incomeSelf", "본인 연소득"), spouse = amount(inc.spouse, "incomeSpouse", "배우자 연소득"), extraIncome = amount(inc.regular, "incomeRegular", "기타 정기소득");
    const income = own + spouse + extraIncome;
    if (income <= 0) throw new InputError("incomeSelf", "연소득을 입력해야 DSR과 대출 범위를 계산할 수 있습니다.");
    const loan = {
      rate: ranged(input.loan.rate, "rate", "적용 금리", 0, 20), method: input.loan.method, rateType: input.loan.rateType || "variable",
      years: ranged(input.loan.years, "years", "대출 기간(년)", 1, 50), fixedYears: Number(input.loan.fixedYears) || 0
    };
    if (!METHODS[loan.method]) throw new InputError("method", "상환 방식을 선택해 주세요.");
    if (!Number.isInteger(loan.years)) throw new InputError("years", "대출 기간은 연 단위 정수로 입력해 주세요.");
    if (!["variable", "mixed", "periodic", "fixed"].includes(loan.rateType)) throw new InputError("rateType", "금리 유형을 선택해 주세요.");
    const notices = [];
    if (region.strict && loan.years > rules.get("term.metro")) { loan.years = rules.get("term.metro"); notices.push("수도권·규제지역 주택담보대출은 만기가 30년 이내로 제한되어 30년으로 계산했습니다."); }
    const ctx = { rules, region, home, equity: eq, existing: ex, income, loan, lender: input.loan.lender === "nonbank" ? "nonbank" : "bank", cost: input.costs || {} };
    ctx.dsr = dsrLoan(ctx);
    const max = solve(ctx);
    const savingGiven = !(inc.saving === "" || inc.saving === undefined || inc.saving === null);
    const cash = { saving: amount(inc.saving, "saving", "월 저축 가능 금액"), fixed: amount(inc.fixed, "fixed", "월 고정지출"), living: amount(inc.living, "living", "월 생활비"),
      housingRelief: amount(inc.housingRelief, "housingRelief", "이사 후 없어지는 월 주거비"), debtRelief: ex.monthly - ex.keptMonthly };
    const rec = savingGiven ? budget(ctx, cash) : null;
    const target = amount(input.targetPrice, "targetPrice", "목표 주택가격");
    const targetPlan = target > 0 ? plan(target, ctx) : null;
    const focus = targetPlan || max;
    const rates = [3, 3.5, 4, 4.5, 5, 5.5, 6].filter((x) => Math.abs(x - loan.rate) >= 0.1).concat(loan.rate).sort((a, b) => a - b);
    if (!ctx.dsr.supported) notices.push("만기일시상환은 DSR 산정 방식을 확인하지 못해 DSR 한도를 반영하지 않았습니다. 실제 한도는 더 낮을 수 있습니다.");
    if (ex.incomplete) notices.push("금리나 월 상환액을 입력하지 않은 기존 대출이 있어 DSR이 실제보다 낮게 계산될 수 있습니다.");
    if (eq.shortfall > 0) notices.push("비상예비자금과 상환할 대출금이 사용 가능한 자금보다 많아 투입 가능한 자기자본을 0원으로 계산했습니다.");
    if (home.disposal) notices.push("기존 주택을 기한 안에 처분하는 조건으로 계산했습니다. 처분하지 않으면 대출과 취득세 기준이 달라집니다.");
    if (cash.saving * 12 > income) notices.push("월 저축 가능 금액이 세전 소득보다 많습니다. 입력값을 확인해 주세요.");
    const spend = cash.fixed + cash.living;
    if (savingGiven && spend > 0 && cash.saving + spend + ex.monthly > income / 12) notices.push("지출과 저축, 대출 상환액의 합계가 월평균 세전 소득보다 많습니다. 입력값을 확인해 주세요.");
    const applied = rules.used();
    const result = {
      engineVersion: VERSION, policyVersion: policy.version, basisDate: date, region, home, income, loan, lender: ctx.lender,
      equity: eq, debts: ex, netWorth: eq.totalAssets - ex.totalBalance, cash, dsr: ctx.dsr,
      max, budget: rec, target: targetPlan ? Object.assign({ gap: targetPlan.needEquity - eq.available }, targetPlan) : null,
      focus: focus ? { source: targetPlan ? "target" : "max", plan: focus, dsr: dsrOf(focus.loan, ctx), repayment: repayment(focus.loan, loan.rate, loan.years * 12, loan.method), rates: rateTable(focus.loan, loan.years, rates) } : null,
      notices, rules: applied, needsCheck: applied.filter((r) => r.status !== "confirmed")
    };
    return { result, quote: quoteFor(ctx) };
  }

  /* 관리자가 저장한 기준을 쓰기 전에 기본 기준과 항목, 자료형이 같은지 확인한다. 문제가 있으면 그 이유를 돌려준다. */
  function policyProblem(candidate, base) {
    const shape = (x) => (Array.isArray(x) ? "list" : x === null ? "null" : typeof x);
    // null은 '상한 없음'을 뜻하므로 숫자와 바꿔 쓸 수 있다.
    const same = (a, b) => { const x = shape(a), y = shape(b);
      if (x === "null" || y === "null") return x === y || x === "number" || y === "number";
      if (x !== y) return false;
      if (x === "number") return Number.isFinite(a) && a >= 0;
      if (x === "list") return a.length > 0 && (!b.length || a.every((v) => same(v, b[0])));
      return x !== "object" || Object.keys(b).every((k) => k in a && same(a[k], b[k])); };
    if (!candidate || candidate.schema !== base.schema || !Array.isArray(candidate.rules)) return "형식이 다릅니다.";
    for (const b of base.rules) if (!candidate.rules.some((x) => x.id === b.id)) return b.name + " 항목이 없습니다.";
    for (const c of candidate.rules) {
      const b = base.rules.find((x) => x.id === c.id);
      if (!b) return topic(c.id) + " 계산에 쓰지 않는 항목입니다.";
      if (!same(c.value, b.value)) return c.name + " 기준값의 형식이 다릅니다.";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c.effectiveFrom || "")) return c.name + " 시행일을 확인해 주세요.";
      if (candidate.rules.some((x) => x !== c && x.id === c.id && x.effectiveFrom === c.effectiveFrom)) return c.name + "의 시행일이 겹칩니다.";
    }
    const a = candidate.assumptions, d = base.assumptions;
    if (!a || !same(a.rate.value, d.rate.value) || a.rate.value > 20) return "금리 가정값을 확인해 주세요.";
    return null;
  }

  return { VERSION, METHODS, DEBT_TYPES, BUDGET, InputError, topic, createRules, regionInfo, repayment, equity, debts, ltvRule, loanCap, stressRate, acquisitionCost, rateTable, evaluate, model, policyProblem, amount, ranged };
});
