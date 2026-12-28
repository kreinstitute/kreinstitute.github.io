(function () {
  "use strict";
  const E = window.KREI_PLANNER, KEY = "krei.homeplanner.v1", BUDGET = "krei.homeplanner.budget.v1", $ = (id) => document.getElementById(id);
  const STEPS = ["기본 정보", "자산과 부채", "소득과 지출", "주거 목표", "분석 결과"];
  const M = (id, label, o) => Object.assign({ id, label, kind: "money" }, o);
  const S = (id, label, options, o) => Object.assign({ id, label, kind: "select", options }, o);
  const FORMS = [
    { title: "기본 정보", lead: "주택 보유 현황에 따라 대출 비율과 취득세 기준이 달라집니다.", groups: [
      ["주택 보유 현황", [S("homes", "세대가 보유한 주택", [["0", "무주택"], ["1", "1주택"], ["2", "2주택"], ["3", "3주택 이상"]]), { id: "firstTime", kind: "check", text: "생애최초 주택 구입에 해당합니다.", hint: "본인과 배우자 모두 주택을 소유한 적이 없어야 합니다.", show: (v) => v.homes === "0" }, { id: "disposal", kind: "check", text: "기존 주택을 처분할 예정입니다.", hint: "수도권·규제지역은 6개월 이내 처분 약정이 필요합니다.", show: (v) => v.homes === "1" }, S("purpose", "주택 구매 목적", [["live", "실거주"], ["both", "실거주 및 자산 형성"], ["invest", "투자 목적"]])]]
    ] },
    { title: "자산과 부채", lead: "가진 자산 전체와 집을 살 때 실제로 쓸 수 있는 돈을 나누어 계산합니다. 없는 항목은 비워 두세요.", groups: [
      ["금융자산", [M("cash", "현금"), M("deposit", "예금·적금"), M("stocks", "주식")], ["펀드, 기타 금융자산 입력하기", [M("funds", "펀드·ETF"), M("otherFinancial", "기타 금융자산"), { id: "sellRatio", label: "주식·펀드 중 사용할 비율", kind: "number", unit: "%", hint: "가격 변동과 매도 비용을 고려해 낮춰 잡을 수 있습니다." }]]],
      ["보증금과 부동산", [M("leaseDeposit", "돌려받을 전월세 보증금", { hint: "전세대출을 갚고 남는 금액을 입력하세요." }), M("homeSaleNet", "주택 처분 후 받을 돈", { hint: "대출 상환과 세금을 뺀 금액", show: (v) => v.homes === "1" && v.disposal })], ["총자산에만 넣는 항목 입력하기", [M("realEstate", "기존 부동산 시세"), M("otherAssets", "기타 자산")]]],
      ["남겨둘 돈", [M("emergency", "비상예비자금", { hint: "주택 구입에 쓰지 않고 남겨둘 금액" })]],
      ["대출", "debts"]
    ] },
    { title: "소득과 지출", lead: "연소득은 DSR 계산에, 월 저축 가능 금액은 권장 예산 계산에 사용합니다.", groups: [
      ["연소득(세전)", [M("incomeSelf", "본인 연소득"), M("incomeSpouse", "배우자 연소득", { optional: 1 }), M("incomeRegular", "기타 정기소득(연간)", { optional: 1, hint: "성과급처럼 일정하지 않은 소득은 빼세요." })]],
      ["월 지출과 저축", [M("fixed", "월 고정지출", { optional: 1, hint: "대출 상환액은 빼고 입력하세요." }), M("living", "월 생활비", { optional: 1 }), M("saving", "월 저축 가능 금액", { hint: "대출 상환과 생활비를 모두 쓰고 남는 돈. 권장 예산에 필요합니다." }), M("housingRelief", "이사 후 없어지는 월 주거비", { optional: 1, hint: "지금 내는 월세나 전세대출 이자" })]]
    ] },
    { title: "주거 목표", lead: "지역에 따라 대출 규제가 달라집니다. 목표 가격이 없으면 비워 두세요.", groups: [
      ["지역과 주택", [S("sido", "시·도", []), S("region", "시·군·구", []), M("targetPrice", "목표 주택가격", { optional: 1 }), { id: "areaOver85", kind: "check", text: "전용면적 85㎡를 넘는 주택입니다." }]],
      ["대출 조건", [{ id: "rate", label: "적용 금리", kind: "number", unit: "%", step: "0.01", hint: "상담받은 금리로 바꾸세요." }, { id: "years", label: "대출 기간", kind: "number", unit: "년" }, S("method", "상환 방식", [["annuity", "원리금균등"], ["principal", "원금균등"], ["bullet", "만기일시상환"]]), S("rateType", "금리 유형", [["variable", "변동형"], ["mixed", "혼합형(일정 기간 고정)"], ["periodic", "주기형(일정 기간마다 변경)"], ["fixed", "만기까지 고정"]]), { id: "fixedYears", label: "고정 기간 또는 변경 주기", kind: "number", unit: "년", show: (v) => v.rateType === "mixed" || v.rateType === "periodic" }, S("lender", "금융기관", [["bank", "은행"], ["nonbank", "은행 외 금융기관"]])]],
      ["구입 부대비용", [], ["등기·이사·수리 비용 입력하기", [M("legal", "법무·등기 비용", { optional: 1 }), M("moving", "이사 비용", { optional: 1 }), M("repair", "수리·인테리어 비용", { optional: 1 }), M("otherCost", "기타 비용", { optional: 1, hint: "취득세와 중개보수는 자동으로 계산합니다." })]]]
    ] }
  ];
  const DEFAULTS = { homes: "0", purpose: "live", sellRatio: "100", rate: "4.98", years: "30", method: "annuity", rateType: "variable", fixedYears: "5", lender: "bank", debts: [] };
  const FIELD_STEP = {}; FORMS.forEach((f, i) => f.groups.forEach((g) => Array.isArray(g[1]) && g[1].concat(g[2] ? g[2][1] : []).forEach((x) => { FIELD_STEP[x.id] = i; })));
  // 계산에 쓰지 않아 더는 받지 않는 항목. 예전에 저장한 값에서도 뺀다.
  const UNUSED = ["age", "married", "dependents", "bonus"];
  const tidy = (x) => { const o = Object.assign({}, DEFAULTS, x); UNUSED.forEach((k) => delete o[k]); return o; };
  const ALIAS = { homeCount: "homes" };
  const TABS = [["money", "구매 가능 금액"], ["strategy", "전략 비교"], ["finder", "아파트 찾기"], ["future", "미래 자금계획"], ["report", "저장·리포트"]];
  let v = Object.assign({}, DEFAULTS), step = 0, reached = 0, policy = null, regions = [], model = null, tab = "money", plan = null, panels = null, account = null, timer = 0;

  const el = (tag, attrs, ...kids) => { const n = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, x]) => { if (x === undefined || x === null || x === false) return; if (k === "class") n.className = x; else if (k.startsWith("on")) n.addEventListener(k.slice(2), x); else n.setAttribute(k, x === true ? "" : x); }); kids.flat().forEach((c) => { if (c !== null && c !== undefined && c !== false) n.append(c); }); return n; };
  const comma = (n) => Math.round(n).toLocaleString("ko-KR");
  function won(n) { const a = Math.round(Math.abs(n)), s = n < 0 && a ? "-" : "", e = Math.floor(a / 10000), r = a % 10000; return s + (e ? e.toLocaleString("ko-KR") + "억" + (r ? " " + comma(r) + "만원" : "원") : comma(r) + (r ? "만원" : "원")); }
  const month = (n) => (Math.round(n * 10) / 10).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "만원";
  const pct = (n) => (Math.round(n * 100) / 100).toLocaleString("ko-KR", { maximumFractionDigits: 2 }) + "%";
  const num = (x) => { const n = Number(String(x === undefined ? "" : x).replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };

  function save() { try { localStorage.setItem(KEY, JSON.stringify({ savedAt: new Date().toISOString(), step: reached, plan, values: v })); } catch (_) { $("store-note").textContent = "이 브라우저에서는 입력값을 저장할 수 없습니다. 창을 닫으면 입력값이 사라집니다."; } }
  function load() { try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); return d && d.values && typeof d.values === "object" ? d : null; } catch (_) { return null; } }
  function today() { const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()); const g = (t) => p.find((x) => x.type === t).value; return g("year") + "-" + g("month") + "-" + g("day"); }

  function sums() {
    const t = $("sum"); if (!t) return;
    const total = ["cash", "deposit", "stocks", "funds", "otherFinancial", "leaseDeposit", "realEstate", "otherAssets"].reduce((s, k) => s + num(v[k]), 0), debt = v.debts.reduce((s, d) => s + num(d.balance), 0);
    t.replaceChildren(el("span", {}, "총자산 ", el("b", {}, won(total))), el("span", {}, "총부채 ", el("b", {}, won(debt))), el("span", {}, "순자산 ", el("b", {}, won(total - debt))));
  }
  function moneyInput(value, attrs, onchange, hintNode) {
    const show = () => { if (hintNode) { const n = num(input.value); hintNode.textContent = n >= 10000 ? won(n) : ""; } };
    const input = el("input", Object.assign({ type: "text", inputmode: "numeric", autocomplete: "off" }, attrs));
    input.value = value ? comma(num(value)) : value === "0" ? "0" : "";
    input.addEventListener("input", () => { const raw = input.value.replace(/[^\d]/g, "").slice(0, 9); input.value = raw ? Number(raw).toLocaleString("ko-KR") : ""; onchange(raw); show(); });
    show(); return input;
  }
  function set(id, value, redraw) {
    v[id] = value; save();
    if (step === 4) { clearTimeout(timer); if (redraw) showTab(id); else timer = setTimeout(refresh, 250); return; }
    if (redraw) draw(id); else sums();
  }

  function field(f) {
    if (f.show && !f.show(v)) return null;
    if (f.id === "rate" && policy) { const a = policy.assumptions.rate; f = Object.assign({}, f, { hint: "초기값 " + a.value + "%는 " + a.label + "입니다. 상담받은 금리로 바꾸세요." }); }
    const hint = f.hint ? el("p", { class: "hp-hint", id: "h-" + f.id }, f.hint) : null, by = f.hint ? "h-" + f.id : null;
    if (f.kind === "check") { const c = el("input", { type: "checkbox", id: "f-" + f.id, "aria-describedby": by }); c.checked = Boolean(v[f.id]); c.addEventListener("change", () => set(f.id, c.checked, true)); return el("div", { class: "hp-field" }, el("label", { class: "hp-check" }, c, el("span", {}, f.text)), hint); }
    const label = el("label", { for: "f-" + f.id }, f.label, f.optional ? el("em", {}, "선택") : null);
    if (f.kind === "select") {
      let options = f.options;
      if (f.id === "sido") options = [["", "선택"]].concat(Array.from(new Set(regions.map((r) => r.sido))).map((x) => [x, x]));
      if (f.id === "region") options = [["", v.sido ? "선택" : "시·도를 먼저 선택"]].concat(regions.filter((r) => r.sido === v.sido).map((r) => [r.code, r.name]));
      const s = el("select", { id: "f-" + f.id, "aria-describedby": by }, options.map(([a, b]) => el("option", { value: a }, b))); s.value = v[f.id] || options[0][0];
      s.addEventListener("change", () => { if (f.id === "sido") { const only = regions.filter((r) => r.sido === s.value); v.region = only.length === 1 ? only[0].code : ""; } set(f.id, s.value, true); });
      return el("div", { class: "hp-field" }, label, s, hint);
    }
    if (f.kind === "money") { const live = el("p", { class: "hp-hint", "aria-live": "polite" }); return el("div", { class: "hp-field" }, label, el("div", { class: "hp-in" }, moneyInput(v[f.id], { id: "f-" + f.id, "aria-describedby": by }, (x) => set(f.id, x), live), el("span", {}, "만원")), hint, live); }
    if (f.kind === "text") { const t = el("input", { id: "f-" + f.id, type: "text", maxlength: 50, autocomplete: "off", "aria-describedby": by }); t.value = v[f.id] || ""; t.addEventListener("input", () => set(f.id, t.value)); return el("div", { class: "hp-field" }, label, t, hint); }
    const i = el("input", { id: "f-" + f.id, type: "number", inputmode: f.signed ? "text" : "decimal", step: f.step || "1", min: f.signed ? null : "0", "aria-describedby": by }); i.value = v[f.id] === undefined ? "" : v[f.id]; i.addEventListener("input", () => set(f.id, i.value));
    return el("div", { class: "hp-field" }, label, el("div", { class: "hp-in" }, i, el("span", {}, f.unit)), hint);
  }
  function debtRows() {
    const upd = (k, key, x) => { v.debts[k][key] = x; save(); sums(); };
    const cell = (k, title, node) => el("div", { class: "hp-field" }, el("label", { for: node.id || node.querySelector("input").id }, title), node);
    const box = el("div", {}, el("p", { class: "hp-hint" }, "신용대출은 잔액과 금리로, 다른 대출은 월 상환액으로 DSR을 계산합니다. 비워 두면 한도가 실제보다 높게 나올 수 있습니다. 구입 전 상환을 선택하면 잔액을 자기자본에서 빼고 DSR에서 제외합니다."));
    v.debts.forEach((d, k) => {
      const type = el("select", { id: "d-type-" + k }, Object.entries(E.DEBT_TYPES).map(([a, b]) => el("option", { value: a }, b))); type.value = d.type; type.addEventListener("change", () => upd(k, "type", type.value));
      const rate = el("input", { id: "d-rate-" + k, type: "number", step: "0.01", min: "0", inputmode: "decimal" }); rate.value = d.rate || ""; rate.addEventListener("input", () => upd(k, "rate", rate.value));
      const paid = el("input", { type: "checkbox" }); paid.checked = Boolean(d.repaid); paid.addEventListener("change", () => upd(k, "repaid", paid.checked));
      const unit = (n, u) => el("div", { class: "hp-in" }, n, el("span", {}, u));
      box.append(el("div", { class: "hp-debt" }, cell(k, "종류", type), cell(k, "잔액", unit(moneyInput(d.balance, { id: "d-bal-" + k }, (x) => upd(k, "balance", x)), "만원")), cell(k, "금리", unit(rate, "%")), cell(k, "월 상환액", unit(moneyInput(d.monthly, { id: "d-mon-" + k }, (x) => upd(k, "monthly", x)), "만원")), el("label", { class: "hp-check" }, paid, el("span", {}, "구입 전 상환")), el("button", { type: "button", class: "hp-link", "aria-label": (k + 1) + "번째 대출 삭제", onclick: () => { v.debts.splice(k, 1); save(); draw("add-debt"); } }, "삭제")));
    });
    box.append(el("button", { type: "button", class: "hp-link", id: "f-add-debt", onclick: () => { if (v.debts.length < 10) { v.debts.push({ type: "credit" }); save(); draw(); $("d-type-" + (v.debts.length - 1)).focus(); } } }, "대출 추가"));
    return box;
  }

  // 접어 둔 칸에 초점을 주려면 먼저 펼친다.
  function focusOn(n) { const d = n.closest("details"); if (d) d.open = true; n.focus(); }
  function fail(message, id) { const a = $("alert"); a.textContent = message; a.hidden = false; const n = id && ($("f-" + id) || (/^debt\d+$/.test(id) && $("d-bal-" + id.slice(4)))); if (n) { n.setAttribute("aria-invalid", "true"); focusOn(n); } else a.scrollIntoView({ block: "center" }); }
  function toInput() {
    const pick = (keys) => Object.fromEntries(keys.map((k) => [k, v[k] === undefined ? "" : v[k]]));
    const a = pick(["cash", "deposit", "stocks", "funds", "otherFinancial", "leaseDeposit", "realEstate", "otherAssets", "sellRatio", "emergency"]);
    if (v.homes === "1" && v.disposal) a.homeSaleNet = v.homeSaleNet || "";
    return { region: v.region, homeCount: Number(v.homes), firstTime: v.firstTime, disposal: v.disposal, assets: a, debts: v.debts, targetPrice: v.targetPrice, income: { self: v.incomeSelf, spouse: v.incomeSpouse, regular: v.incomeRegular, saving: v.saving, fixed: v.fixed, living: v.living, housingRelief: v.housingRelief }, loan: pick(["rate", "years", "method", "rateType", "fixedYears", "lender"]), costs: Object.assign(pick(["legal", "moving", "repair", "otherCost"]), { areaOver85: v.areaOver85 }) };
  }

  /* ── 결과 화면 ── */
  const BIND = { ltv: "담보인정비율(LTV)", cap: "주택가격별 대출 한도", dsr: "총부채원리금상환비율(DSR)", cashflow: "월 상환 여력" };
  const row = (name, value, note, cls) => el("tr", { class: cls }, el("th", { scope: "row" }, name), el("td", { class: "n" }, value, note ? el("small", {}, note) : null));
  const table = (caption, rows) => el("div", { class: "hp-table" }, el("table", {}, el("caption", {}, caption), el("tbody", {}, rows)));
  const regionName = (code) => { const x = regions.find((y) => y.code === code); return x ? x.full : ""; };
  const zoneOf = (r) => (r.region.regulated ? "규제지역" : r.region.metro ? "수도권 비규제지역" : "지방 비규제지역");
  function cautionsOf(r) {
    const cautions = r.notices.slice();
    if (r.region.strict) cautions.push("수도권·규제지역에서 주택구입 대출을 받으면 6개월 이내에 전입해야 합니다." + (v.purpose === "invest" ? " 투자 목적이라면 대출을 이용할 수 있는지 먼저 확인하세요." : ""));
    if (r.debts.rows.some((d) => d.type === "credit" && !d.repaid && d.balance > 10000) && r.region.regulated) cautions.push("1억원을 넘는 신용대출이 있으면 대출 실행일부터 1년 동안 규제지역 주택 구입이 제한됩니다.");
    return cautions;
  }
  function moneyTab(r) {
    const out = [], B = r.budget, eq = r.equity;
    const lowP = B && B.low.plan ? B.low.plan.price : null, highP = B && B.high.plan ? B.high.plan.price : null;
    out.push(el("div", { class: "hp-top" },
      el("div", {}, el("h3", {}, "구매 가능 금액"), el("strong", {}, r.max ? "최대 " + won(r.max.price) : "계산 불가"), el("p", {}, r.max ? "자기자본과 대출 규제로 살 수 있는 가격의 상한입니다. 대출은 " + BIND[r.max.binding] + "에 따라 " + won(r.max.loan) + "까지로 계산했습니다." : "투입할 수 있는 자기자본이 부족합니다. 자산과 비상예비자금을 확인해 주세요.")),
      el("div", {}, el("h3", {}, "권장 예산 범위"), el("strong", {}, !B ? "계산 전" : highP === null ? "계산 불가" : lowP === null || lowP === highP ? won(highP) : [el("span", {}, won(lowP) + " ~"), " ", el("span", {}, won(highP))]), el("p", {}, !B ? "소득과 지출 단계에서 월 저축 가능 금액을 입력하면 계산합니다." : "월 여유자금 " + month(B.surplus) + "의 " + B.low.share + "~" + B.high.share + "%로 갚을 수 있는 가격입니다. 금리가 지금보다 " + B.high.shock + "~" + B.low.shock + "%p 오르는 상황까지 반영했습니다." + (r.max && lowP === r.max.price ? " 상환 여력이 충분해 구매 가능 금액과 같습니다." : "")))));
    out.push(el("p", { class: "hp-hint" }, "권장 예산은 위 가정에 따른 참고 범위이며 안전을 보장하는 한도가 아닙니다. 두 금액 모두 금융기관의 심사 결과와 다를 수 있습니다."));
    if (r.needsCheck.length) out.push(el("div", { class: "hp-warn" }, el("h3", {}, "적용 기준 확인 필요"), el("ul", { class: "hp-list" }, r.needsCheck.map((x) => el("li", {}, x.name + (x.note ? ": " + x.note : ""))))));
    const cautions = cautionsOf(r);
    if (cautions.length) out.push(el("div", { class: "hp-warn" }, el("h3", {}, "확인할 사항"), el("ul", { class: "hp-list" }, cautions.map((x) => el("li", {}, x)))));
    out.push(el("p", { class: "hp-links" }, el("a", { href: "https://kreinstitute.github.io/guide/" }, "계약 전에 확인할 것 보기")));

    const f = r.focus;
    if (f) {
      const p = f.plan, c = p.cost, isT = f.source === "target";
      out.push(el("section", { class: "hp-res" }, el("h2", {}, (isT ? "목표 가격 " : "구매 가능 금액 ") + won(p.price) + "의 자금 구성"), el("p", {}, isT ? (r.target.gap > 0 ? "지금 투입할 수 있는 자기자본보다 " + won(r.target.gap) + "이 더 필요합니다." : "지금 투입할 수 있는 자기자본으로 마련할 수 있고, 계산상 " + won(-r.target.gap) + "이 남습니다.") : "목표 가격을 입력하지 않아 구매 가능 금액의 상한을 기준으로 보여줍니다."),
        el("div", { class: "hp-two" },
          table("필요한 돈", [row("주택 가격", won(p.price)), row("취득세", won(c.acquisitionTax), "세율 " + pct(c.taxRate) + (c.relief ? ", 생애최초 감면 " + won(c.relief) + " 적용" : "")), row("지방교육세·농어촌특별세", won(c.education + c.rural)), row("중개보수", won(c.broker), "상한 " + c.brokerRate + "%, 부가세 별도"), row("그 밖의 비용", won(c.extra), c.extra ? null : "입력하지 않아 0원으로 계산"), row("합계", won(p.price + c.total), null, "t")]),
          table("마련할 방법", [row("예상 대출금", won(p.loan), BIND[p.binding] + " 기준"), row("필요 자기자본", won(p.needEquity)), row("투입 가능한 자기자본", won(eq.available)), row(p.needEquity > eq.available ? "부족한 돈" : "남는 돈", won(Math.abs(eq.available - p.needEquity)), null, "t")]))));
      const d = f.dsr, limits = [row("LTV " + p.ltv + "%", won(p.byLtv), "주택 가격에 대한 비율")];
      limits.push(row("주택가격별 한도", p.cap === null ? "해당 없음" : won(p.cap)));
      limits.push(row("DSR " + r.dsr.limit + "%", p.byDsr === null ? "적용 기준 확인 필요" : won(p.byDsr), "스트레스 금리 " + pct(r.dsr.stress.applied) + "p 반영" + (p.byDsr !== null && r.dsr.exemptUpTo > 0 && p.byDsr === r.dsr.exemptUpTo ? ", 총대출 1억원 이하로 DSR 적용 제외" : "")));
      limits.push(row("적용한 대출금", won(p.loan), "세 한도 중 가장 낮은 금액", "t"));
      out.push(el("section", { class: "hp-res" }, el("h2", {}, "대출 한도 분석"), el("p", {}, "LTV는 집값, DSR은 소득에 대한 대출의 비율입니다. 스트레스 금리는 한도를 계산할 때만 더하는 금리로, 실제 이자에는 붙지 않습니다."),
        el("div", { class: "hp-two" }, table("한도 비교", limits), d ? table("DSR 계산", [row("연소득(세전)", won(r.income)), row("기존 대출 연간 원리금", won(d.existingAnnual)), row("신규 대출 연간 원리금", won(d.newAnnualStressed), "스트레스 금리 반영. 실제 금리로는 " + won(d.newAnnual)), row("예상 DSR", pct(d.ratio), d.applies ? null : "총대출 1억원 이하로 한도 적용 제외", "t")]) : null)));
      if (p.loan > 0) {
        const top = Math.max(...f.rates.map((x) => x[r.loan.method].monthlyFirst)), R = f.repayment, mine = (x) => x.rate === r.loan.rate;
        const label = r.loan.method === "principal" ? "첫 달 상환액" : "월 상환액";
        out.push(el("section", { class: "hp-res" }, el("h2", {}, "금리별 상환액"), el("p", {}, "대출금 " + won(p.loan) + "을 " + r.loan.years + "년 동안 갚을 때 " + label + "은 " + month(R.monthlyFirst) + "이고, 총이자는 " + won(R.totalInterest) + ", 총 상환액은 " + won(R.totalPaid) + "입니다."),
          el("div", { class: "hp-chart", role: "img", "aria-label": "금리별 " + label + " 막대그래프. 값은 아래 표와 같습니다." }, f.rates.map((x) => { const b = el("i"); b.style.width = Math.max(1, x[r.loan.method].monthlyFirst / top * 100) + "%"; return el("div", { class: "hp-row" + (mine(x) ? " me" : "") }, el("span", {}, "연 " + pct(x.rate)), el("div", {}, b), el("span", {}, month(x[r.loan.method].monthlyFirst))); })),
          el("details", {}, el("summary", {}, "원리금균등·원금균등·만기일시 비교"), el("div", { class: "hp-table" }, el("table", {}, el("caption", {}, "첫 달 상환액과 총이자"), el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "금리"), ["원리금균등", "원금균등", "만기일시"].map((x) => el("th", { scope: "col", class: "n" }, x)))), el("tbody", {}, f.rates.map((x) => el("tr", { class: mine(x) ? "me" : null }, el("th", { scope: "row" }, pct(x.rate)), ["annuity", "principal", "bullet"].map((k) => el("td", { class: "n" }, month(x[k].monthlyFirst), el("small", {}, "이자 " + won(x[k].totalInterest))))))))))));
      }
    }
    out.push(el("section", { class: "hp-res" }, el("h2", {}, "나의 재무 현황"), el("p", {}, "순자산은 " + won(r.netWorth) + "이고, 이 가운데 집을 살 때 쓸 수 있는 돈은 " + won(eq.available) + "입니다."), el("details", {}, el("summary", {}, "계산 내역 보기"), el("div", { class: "hp-two" },
      table("자산과 부채", [row("총자산", won(eq.totalAssets)), row("총 금융자산", won(eq.financial)), row("총부채", won(r.debts.totalBalance)), row("순자산", won(r.netWorth), null, "t")]),
      table("투입 가능한 자기자본", [row("즉시 쓸 수 있는 금융자산", won(eq.liquid), eq.sellRatio < 100 ? "주식·펀드는 " + eq.sellRatio + "%만 반영" : null), row("돌려받을 보증금", won(eq.lease)), eq.saleNet ? row("주택 처분 후 받을 돈", won(eq.saleNet)) : null, row("비상예비자금", won(-eq.reserve)), row("구입 전 상환할 대출", won(-eq.payoff)), row("투입 가능한 자기자본", won(eq.available), null, "t")])))));
    out.push(el("section", { class: "hp-res" }, el("h2", {}, "계산 기준과 출처"), el("p", {}, "규제가 바뀌면 결과도 달라집니다. 이번 계산에 쓴 기준은 " + r.rules.length + "개이며 기준 데이터 버전은 " + r.policyVersion + "입니다."), el("details", {}, el("summary", {}, "적용 기준 보기"), el("div", { class: "hp-table" }, el("table", { class: "hp-src" }, el("thead", {}, el("tr", {}, ["기준", "시행일", "출처"].map((x) => el("th", { scope: "col" }, x)))), el("tbody", {}, r.rules.map((x) => el("tr", {}, el("th", { scope: "row" }, x.name, el("small", {}, x.status === "confirmed" ? (x.note || "") : "적용 기준 확인 필요")), el("td", {}, x.effectiveFrom + (x.effectiveTo ? " ~ " + x.effectiveTo : "")), el("td", {}, el("a", { href: x.sourceUrl, target: "_blank", rel: "noopener" }, x.sourceName), el("small", {}, "확인일 " + x.checkedAt))))))))));
    return out;
  }

  /* ── 결과 탭 ── */
  let output = null, make = null;
  function result() {
    const r = model.result;
    $("result").replaceChildren(el("div", { class: "hp-step" }, el("h2", { tabindex: "-1", id: "result-title" }, "분석 결과"), el("p", {}, regionName(r.region.code) + " (" + zoneOf(r) + "), 계산 기준일 " + r.basisDate + ". 대출은 " + E.METHODS[r.loan.method] + ", " + r.loan.years + "년, 연 " + pct(r.loan.rate) + "로 가정했습니다.")),
      el("div", { class: "hp-tabs", role: "tablist", "aria-label": "분석 결과" }, TABS.map(([k, t]) => el("button", { type: "button", role: "tab", id: "tab-" + k, "aria-controls": "panel", onclick: () => { tab = k; account.clearMessage(); showTab(); }, onkeydown: tabKey }, t))), el("div", { id: "panel", role: "tabpanel" }));
    storeBudget(r); showTab();
  }
  function tabKey(e) { const i = TABS.findIndex((t) => t[0] === tab), to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : -1; if (to < 0 || to >= TABS.length) return; e.preventDefault(); tab = TABS[to][0]; showTab(); $("tab-" + tab).focus(); }
  function showTab(focusId) {
    TABS.forEach(([k]) => { const b = $("tab-" + k); b.setAttribute("aria-selected", String(k === tab)); b.tabIndex = k === tab ? 0 : -1; });
    $("panel").setAttribute("aria-labelledby", "tab-" + tab); output = null;
    if (tab === "money") $("panel").replaceChildren(...moneyTab(model.result).filter(Boolean));
    else if (tab === "report") $("panel").replaceChildren(account.panel(model));
    else { make = panels[tab](model); output = el("div", { id: "panel-out" }); $("panel").replaceChildren(make.form, output); refresh(); }
    if (focusId && $("f-" + focusId)) $("f-" + focusId).focus();
  }
  function refresh() { if (output && step === 4) output.replaceChildren(...make.output().filter(Boolean)); }
  // 지도에서 단지 가격을 예산과 견줄 수 있도록 금액 세 개와 지역만 이 브라우저에 남긴다.
  function storeBudget(r) { const b = r.budget; try { localStorage.setItem(BUDGET, JSON.stringify({ code: r.region.code, date: r.basisDate, max: r.max ? r.max.price : 0, low: b && b.low.plan ? b.low.plan.price : null, high: b && b.high.plan ? b.high.plan.price : null })); } catch (_) { /* 저장소를 쓸 수 없는 브라우저 */ } }

  /* 리포트가 쓰는 자료. 화면에 보인 계산 결과를 그대로 담아 나중에 열어도 같은 수치가 나온다. */
  function snapshot(title) {
    const r = model.result, all = panels.strategies(model), plan2 = panels.futurePlan(model), label = (id) => { let t = ""; FORMS.forEach((f) => f.groups.forEach((g) => Array.isArray(g[1]) && g[1].forEach((x) => { if (x.id === id && x.options) { const o = x.options.find((y) => y[0] === v[id]); t = o ? o[1] : ""; } }))); return t; };
    const items = {}; Object.keys(all).forEach((k) => { const s = all[k].value; items[k] = s ? { fit: panels.fit(s, model), schedule: s.schedule.map((x) => [x.name + (x.rate ? " (" + pct(x.rate) + ")" : ""), panels.after(x.month), won(x.amount), x.how + (x.loan ? " " + won(x.loan) : "")]) } : { error: all[k].error }; });
    const goal = [["지역", regionName(r.region.code) + " (" + zoneOf(r) + ")"], ["구매 목적", label("purpose")], ["주택 보유", label("homes") + (r.home.disposal ? ", 기존 주택 처분 예정" : r.home.firstTime ? ", 생애최초 구입" : "")], ["목표 가격", r.target ? won(r.target.price) : "정하지 않음"]];
    if (!plan2.error) goal.push(["목표 시점", panels.after(plan2.value.when)]);
    const picks = (v.picks || []).filter((x) => x.code === r.region.code).map((x) => { const q = model.quote(x.price, { cost: { areaOver85: x.area > 85 } }); return Object.assign({}, x, { need: q.needEquity, gap: q.gap, monthly: q.monthly }); });
    const risks = cautionsOf(r).concat(r.needsCheck.map((x) => "적용 기준 확인 필요: " + x.name + (x.note ? ". " + x.note : "")));
    if (r.focus && r.focus.plan.loan > 0) { const now = r.focus.repayment.monthlyFirst, up = E.repayment(r.focus.plan.loan, Math.min(30, r.loan.rate + 1), r.loan.years * 12, r.loan.method).monthlyFirst; risks.push("금리가 1%p 오르면 첫 달 상환액이 " + month(now) + "에서 " + month(up) + "으로 늘어납니다."); }
    if (r.target && r.target.gap > 0) risks.push("목표 가격의 집을 사려면 자기자본이 " + won(r.target.gap) + " 더 필요합니다.");
    if (r.budget && r.max && r.budget.high.plan && r.budget.high.plan.price < r.max.price) risks.push("구매 가능 금액까지 대출을 받으면 권장 상환액을 넘습니다. 두 금액의 차이는 " + won(r.max.price - r.budget.high.plan.price) + "입니다.");
    const a = policy.assumptions.rate;
    return JSON.parse(JSON.stringify({ schema: "krei.home-report.v1", title, createdAt: new Date().toISOString(), dateText: today().replace(/^(\d+)-0?(\d+)-0?(\d+)$/, "$1년 $2월 $3일"), basisDate: r.basisDate, place: regionName(r.region.code), zone: zoneOf(r), goal, result: r, strategies: { names: panels.NAMES, items },
      compare: { rows: panels.compareRows(all), note: v.horizon + "년 동안 같은 저축액과 같은 가정(집값 연 " + pct(num(v.sc1growth)) + " 변동, 금융자산 수익률 연 " + pct(num(v.sc1return)) + ")을 적용해 비교했습니다. 어느 하나를 정답으로 권하지 않습니다." },
      future: plan2, when: plan2.error ? "" : panels.after(plan2.value.when), reach: plan2.error ? [] : plan2.value.scenarios.map((s) => (s.reachMonth === null ? "30년 안에 어려움" : panels.after(s.reachMonth))), picks, risks, rateNote: a.value + "%, " + a.label + ", " + a.sourceName + ". 이번 계산에는 연 " + pct(r.loan.rate) + "를 썼습니다." }));
  }

  function draw(focusId) {
    const last = step === 4; $("alert").hidden = true; $("intro").hidden = true; $("saved").hidden = true; $("work").hidden = false;
    $("steps").replaceChildren(...STEPS.map((s, i) => el("li", { "aria-current": i === step ? "step" : null }, el("button", { type: "button", disabled: i > reached, onclick: () => go(i) }, (i + 1) + ". " + s))));
    $("bar").style.width = (step + 1) * 20 + "%"; document.querySelector(".hp-bar").setAttribute("aria-valuenow", step + 1);
    $("form").hidden = last; $("result").hidden = !last; $("next").hidden = last; $("prev").textContent = last ? "조건 수정" : "이전"; $("next").textContent = step === 3 ? "결과 보기" : "다음";
    if (last) { $("form").replaceChildren(); return; }
    const f = FORMS[step];
    $("form").replaceChildren(el("div", { class: "hp-step" }, el("h2", { tabindex: "-1", id: "step-title" }, f.title), el("p", {}, f.lead), f.groups.map(([title, items, more]) => el("fieldset", {}, el("legend", {}, title), items === "debts" ? debtRows() : el("div", { class: "hp-grid" }, items.map(field)), more ? el("details", { class: "hp-more", open: more[1].some((x) => String(v[x.id] || "") !== String(DEFAULTS[x.id] || "")) }, el("summary", {}, more[0]), el("div", { class: "hp-grid" }, more[1].map(field))) : null)), step === 1 ? el("div", { class: "hp-sum", id: "sum", "aria-live": "polite" }) : null));
    sums(); if (focusId && $("f-" + focusId)) focusOn($("f-" + focusId));
  }
  function check() {
    if (step === 2 && num(v.incomeSelf) + num(v.incomeSpouse) + num(v.incomeRegular) <= 0) { fail("연소득을 입력해야 DSR과 대출 범위를 계산할 수 있습니다.", "incomeSelf"); return false; }
    if (step === 3 && !v.region) { fail("주택을 구입할 지역을 선택해 주세요.", v.sido ? "region" : "sido"); return false; }
    return true;
  }
  function go(to) {
    if (to === 4) {
      try { model = E.model(toInput(), policy, today()); } catch (e) {
        if (e.name !== "InputError") { console.error("KREI planner:", e.message); draw(); return fail("계산하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요."); }
        const id = ALIAS[e.field] || e.field; step = /^debt/.test(id) ? 1 : FIELD_STEP[id] === undefined ? step : FIELD_STEP[id]; draw(); return fail(e.message, id);
      }
    }
    step = to; reached = Math.max(reached, to); save(); draw(); if (to === 4) result(); window.scrollTo(0, 0); const t = $(to === 4 ? "result-title" : "step-title"); if (t) t.focus({ preventScroll: true });
  }

  $("form").addEventListener("submit", (e) => { e.preventDefault(); if (check()) go(step + 1); });
  $("next").addEventListener("click", () => { if (check()) go(step + 1); });
  $("prev").addEventListener("click", () => { if (step === 0) { $("work").hidden = true; $("intro").hidden = false; $("resume").hidden = !load(); drawSaved(); } else go(step - 1); });
  $("clear").addEventListener("click", () => { if (!window.confirm("입력한 내용을 모두 지울까요? 되돌릴 수 없습니다.")) return; try { localStorage.removeItem(KEY); localStorage.removeItem(BUDGET); } catch (_) { /* 저장소를 쓸 수 없는 브라우저 */ } v = Object.assign({}, DEFAULTS, { debts: [] }); plan = null; tab = "money"; step = reached = 0; $("work").hidden = true; $("intro").hidden = false; $("resume").hidden = true; drawSaved(); });
  let ready = null;
  // 관리자가 저장한 기준이 사이트에 실린 기준보다 새것이고 형식이 맞을 때만 쓴다.
  async function latest(base) {
    try { const r = await fetch("./api/admin?action=planner-policy", { signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined }), d = await r.json(); if (r.ok && d.policy && d.policy.version > base.version && !E.policyProblem(d.policy, base)) return d.policy; } catch (_) { /* 연결되지 않으면 사이트의 기준을 쓴다 */ }
    return base;
  }
  function boot() {
    ready = ready || Promise.all([fetch("./planner/policy.json").then((r) => { if (!r.ok) throw new Error("policy"); return r.json(); }).then(latest), fetch("./region-codes.json").then((r) => { if (!r.ok) throw new Error("regions"); return r.json(); })]).then(([p, rows]) => {
      policy = p; const a = p.assumptions, text = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, String(x)]));
      Object.assign(DEFAULTS, text({ rate: a.rate.value, horizon: a.horizon / 12, buyDeposit: a.purchase.depositRate, buyMoveIn: a.purchase.moveIn, subDeposit: a.subscription.depositRate, subMiddle: a.subscription.middleRate, subCount: a.subscription.middleCount, subMoveIn: 30, rentStay: 24, futureWhen: 3 }), { subLoan: "deferred" });
      a.scenarios.forEach((x, k) => Object.assign(DEFAULTS, text({ ["sc" + k + "saving"]: x.saving, ["sc" + k + "return"]: x.returnRate, ["sc" + k + "growth"]: x.growth })));
      v = Object.assign({}, DEFAULTS, v.region ? v : { debts: [] });
      // 구가 있는 시는 시 전체 코드를 빼고 구 단위만 고르게 한다. 구마다 규제가 다를 수 있다.
      regions = rows.filter((x) => !rows.some((y) => y !== x && y.region_name.startsWith(x.region_name) && y.region_name !== x.region_name)).map((x) => { const i = x.region_name.indexOf(" "); return { code: x.lawd_cd, full: x.region_name, sido: i < 0 ? x.region_name : x.region_name.slice(0, i), name: i < 0 ? x.region_name : x.region_name.slice(i + 1).replace(/시(?=[^ ]+구$)/, "시 ") }; });
    }).catch((e) => { ready = null; throw e; });
    return ready;
  }
  async function open(fresh) {
    try { await boot(); } catch (_) { $("intro").hidden = true; $("work").hidden = false; $("form").replaceChildren(); return fail("계산 기준을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요."); }
    const saved = load();
    if (!fresh && saved) { v = tidy(saved.values); plan = saved.plan || null; if (!Array.isArray(v.debts)) v.debts = []; reached = Math.max(0, Math.min(4, Number(saved.step) || 0)); return go(reached); }
    step = 0; draw(); $("step-title").focus({ preventScroll: true }); window.scrollTo(0, 0);
  }
  $("start").addEventListener("click", () => { if (load()) { if (!window.confirm("저장된 입력값이 있습니다. 지우고 새로 시작할까요?")) return; v = Object.assign({}, DEFAULTS, { debts: [] }); plan = null; tab = "money"; reached = 0; save(); } open(true); });
  $("resume").addEventListener("click", () => open(false));
  $("resume").hidden = !load();

  /* ── 결과 탭과 회원 저장 모듈에 넘기는 도구 ── */
  const nowParts = () => { const [year, mon] = today().split("-").map(Number); return { year, month: mon }; };
  const ui = { el, won, month, pct, num, row, table, field, refresh, regionName, snapshot, now: nowParts, values: () => v, policy: () => policy, model: () => model, store: save, plan: () => plan, setPlan: (x) => { plan = x; save(); },
    monthName: (k) => { const n = nowParts(), t = n.year * 12 + n.month - 1 + k; return Math.floor(t / 12) + "년 " + (t % 12 + 1) + "월"; },
    go: (to, id) => { go(to); if ($("f-" + id)) focusOn($("f-" + id)); }, changed: (id) => { save(); showTab(id); },
    watch: (x) => account.watch(x), accountChanged: () => { if (step === 4 && tab === "report" && !$("work").hidden) showTab(); drawSaved(); },
    openPlan: async (d) => { try { await boot(); } catch (_) { return window.alert("계산 기준을 불러오지 못했습니다. 새로고침해 주세요."); } if (!d.input || typeof d.input !== "object") return; v = tidy(d.input); if (!Array.isArray(v.debts)) v.debts = []; plan = { id: d.id, title: d.title }; reached = 4; tab = "money"; panels.resetMarket(); go(4); } };
  function drawSaved() { const n = account.intro(); $("saved").replaceChildren(...(n ? [n] : [])); $("saved").hidden = !n || $("intro").hidden; }
  window.KREI_FORMAT = { won, month, pct, METHODS: E.METHODS };
  panels = window.KREI_PANELS.create(ui); account = window.KREI_ACCOUNT.create(ui); account.init();
})();
