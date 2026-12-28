/* 내 집 마련 설계 결과 화면: 전략 비교, 아파트 찾기, 미래 자금계획
 * 계산은 engine.js와 strategy.js에 맡기고 여기서는 입력을 넘기고 결과를 보여주기만 한다. */
(function () {
  "use strict";
  const S = window.KREI_STRATEGY, E = window.KREI_PLANNER;
  const COLOR = { equity: "#2a62a8", need: "#c27c12", price: "#0f8a72" }, PART = { start: "#1d4779", saved: "#5b8cc8", gain: "#b4cdea" };

  /* ── 차트: 화면과 리포트가 함께 쓴다 ── */
  const svg = (tag, attrs, text) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); Object.entries(attrs || {}).forEach(([k, x]) => n.setAttribute(k, x)); if (text !== undefined) n.textContent = text; return n; };
  const eok = (n) => { const a = Math.round(Math.abs(n)); return (n < 0 ? "-" : "") + (a >= 10000 ? (Math.round(a / 1000) / 10).toLocaleString("ko-KR") + "억" : a.toLocaleString("ko-KR") + "만"); };
  function ticks(max) { const raw = max / 4, unit = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((x) => x * unit).find((x) => x >= raw); const out = []; for (let x = 0; x < max + step; x += step) out.push(x); return out; }
  function frame(years, max, w, h, label) {
    const L = 46, R = 14, T = 14, B = 28, t = ticks(max), top = t[t.length - 1], root = svg("svg", { viewBox: "0 0 " + w + " " + h, role: "img", "aria-label": label, class: "hp-svg" });
    const x = (k) => L + (w - L - R) * k / years, y = (n) => T + (h - T - B) * (1 - Math.max(0, n) / top);
    t.forEach((n) => { root.append(svg("line", { x1: L, x2: w - R, y1: y(n), y2: y(n), stroke: n ? "#e3e7ea" : "#8b98a3", "stroke-width": 1 }), svg("text", { x: L - 7, y: y(n) + 4, "text-anchor": "end", class: "ax" }, n ? eok(n) : "0")); });
    return { root, x, y, L, R, T, B, w, h };
  }
  function pathChart(plan, sc, w) {
    const h = 300, ys = sc.years, n = ys.length - 1, max = Math.max(...ys.map((v) => Math.max(v.price, v.need, v.equity))), f = frame(n, max, w || 720, h, sc.name + " 가정의 연도별 주택 가격, 필요 자기자본, 내 자기자본 선그래프. 값은 아래 표와 같습니다.");
    const every = n > 14 && f.w < 500 ? 5 : n > 10 || f.w < 500 ? 2 : 1; for (let k = 0; k <= n; k += every) f.root.append(svg("text", { x: f.x(k), y: h - 8, "text-anchor": "middle", class: "ax" }, k ? k + "년" : "지금"));
    const mark = (month, text, dash) => { const at = f.x(month / 12); if (month / 12 > n) return; f.root.append(svg("line", { x1: at, x2: at, y1: f.T, y2: h - f.B, stroke: "#6b7781", "stroke-width": 1, "stroke-dasharray": dash })); const right = at + 12 + text.length * 12 > f.w; f.root.append(svg("text", { x: at + (right ? -6 : 6), y: f.T + (dash === "4 3" ? 10 : 25), "text-anchor": right ? "end" : "start", class: "mk" }, text)); };
    mark(plan.when, "목표 시점", "4 3"); if (sc.reachMonth) mark(sc.reachMonth, "자기자본을 채우는 시점", "1 3");
    ["price", "need", "equity"].forEach((key) => { f.root.append(svg("polyline", { points: ys.map((v, k) => f.x(k) + "," + f.y(v[key])).join(" "), fill: "none", stroke: COLOR[key], "stroke-width": key === "equity" ? 3 : 2, "stroke-linejoin": "round" })); ys.forEach((v, k) => { if (k % every === 0) f.root.append(svg("circle", { cx: f.x(k), cy: f.y(v[key]), r: 3.5, fill: COLOR[key], stroke: "#fff", "stroke-width": 1.5 })); }); });
    ys.forEach((v, k) => { const half = (f.w - f.L - f.R) / n / 2, hit = svg("rect", { x: f.x(k) - half, y: f.T, width: half * 2, height: h - f.T - f.B, fill: "transparent" }); hit.append(svg("title", {}, (k ? k + "년 뒤" : "지금") + "\n주택 가격 " + eok(v.price) + "\n필요 자기자본 " + eok(v.need) + "\n내 자기자본 " + eok(v.equity))); f.root.append(hit); });
    return f.root;
  }
  function partChart(sc, w) {
    const h = 240, ys = sc.years, n = ys.length, max = Math.max(1, ...ys.map((v) => v.equity)), f = frame(n, max, w || 720, h, sc.name + " 가정의 연도별 자기자본 구성 막대그래프. 값은 아래 표와 같습니다."), slot = (f.w - f.L - f.R) / n, bw = Math.min(34, slot * 0.6), every = n > 14 && f.w < 500 ? 5 : n > 11 || f.w < 500 ? 2 : 1;
    ys.forEach((v, k) => { const cx = f.L + slot * (k + 0.5), g = svg("g", {}); g.append(svg("title", {}, (k ? k + "년 뒤" : "지금") + "\n지금 가진 돈 " + eok(v.start) + "\n저축 " + eok(v.saved) + "\n투자수익 " + eok(v.gain))); let base = 0;
      ["start", "saved", "gain"].forEach((key) => { if (v[key] <= 0) return; const y1 = f.y(base), y2 = f.y(base + v[key]); g.append(svg("rect", { x: cx - bw / 2, y: y2, width: bw, height: Math.max(0, y1 - y2 - (base ? 2 : 0)), fill: PART[key] })); base += v[key]; });
      f.root.append(g); if (k % every === 0) f.root.append(svg("text", { x: cx, y: h - 8, "text-anchor": "middle", class: "ax" }, k ? k + "년" : "지금")); });
    return f.root;
  }
  const LEGEND = { path: [["equity", "내 자기자본"], ["need", "필요 자기자본"], ["price", "주택 가격"]].map(([k, t]) => [COLOR[k], t]), part: [["start", "지금 가진 돈"], ["saved", "저축"], ["gain", "투자수익"]].map(([k, t]) => [PART[k], t]) };

  function create(ui) {
    const { el, won, month, pct, num, row, table, field } = ui, M = (id, label, o) => Object.assign({ id, label, kind: "money" }, o), N = (id, label, unit, o) => Object.assign({ id, label, unit, kind: "number" }, o), Q = (id, label, options, o) => Object.assign({ id, label, kind: "select", options }, o);
    const $ = (id) => document.getElementById(id), v = () => ui.values();
    const small = (t) => el("p", { class: "hp-hint" }, t), list = (items) => el("ul", { class: "hp-list" }, items.filter(Boolean).map((x) => el("li", {}, x)));
    const legend = (items) => el("ul", { class: "hp-legend" }, items.map(([c, t]) => { const i = el("i"); i.style.background = c; return el("li", {}, i, t); }));
    const group = (title, fields, ...rest) => el("fieldset", {}, el("legend", {}, title), el("div", { class: "hp-grid" }, fields.map(field)), rest);
    // 자주 바꾸지 않는 값은 접어 둔다. 입력 뒤 화면을 다시 그려도 펼친 상태를 유지한다.
    const opened = {};
    const more = (id, title, ...kids) => { const d = el("details", { class: "hp-more", open: opened[id] }, el("summary", {}, title), kids.flat()); d.addEventListener("toggle", () => { opened[id] = d.open; }); return d; };
    const grid = (fields) => el("div", { class: "hp-grid" }, fields.map(field));
    const after = (k) => (k === 0 ? "지금" : (k >= 12 ? Math.floor(k / 12) + "년" + (k % 12 ? " " + k % 12 + "개월" : "") : k + "개월") + " 뒤(" + ui.monthName(k) + ")");
    const attempt = (fn) => { try { return { value: fn() }; } catch (e) { if (e.name !== "InputError") throw e; return { error: e.message, field: e.field }; } };
    const width = () => (window.innerWidth < 600 ? 360 : 720);

    /* ── 전략 비교 ── */
    const suggested = (m) => (num(v().targetPrice) || (m.result.budget && m.result.budget.high.plan ? m.result.budget.high.plan.price : m.result.max ? m.result.max.price : 0));
    function strategyInputs(m) {
      const x = v(), base = { horizon: num(x.horizon) * 12, growth: x.sc1growth, returnRate: x.sc1return };
      return {
        buy: Object.assign({ price: x.buyPrice || suggested(m), depositRate: x.buyDeposit, moveIn: x.buyMoveIn }, base),
        subscribe: Object.assign({ price: x.subPrice, option: x.subOption, depositRate: x.subDeposit, middleRate: x.subMiddle, middleCount: x.subCount, moveIn: x.subMoveIn, middleLoan: x.subLoan, middleLoanRate: x.subRate }, base),
        rent: Object.assign({ deposit: x.rentDeposit, loan: x.rentLoan, rate: x.rentRate === undefined || x.rentRate === "" ? m.result.loan.rate : x.rentRate, stay: x.rentStay, price: x.rentTarget || suggested(m) }, base)
      };
    }
    function strategies(m) { const a = strategyInputs(m); return { buy: attempt(() => S.buyNow(m, a.buy)), subscribe: attempt(() => S.subscribe(m, a.subscribe)), rent: attempt(() => S.rentFirst(m, a.rent)) }; }
    const NAMES = { buy: "기존 아파트 매수", subscribe: "신규 청약", rent: "전세 거주 후 매수" };
    function fit(s, m) {
      const free = m.result.cash.saving + m.result.cash.housingRelief + m.result.cash.debtRelief, out = [];
      if (s.shortMonth !== null) out.push((s.shortMonth === 0 ? "시작할 때 " : after(s.shortMonth) + "부터 ") + "자금이 모자라며, 가장 많이 모자랄 때 " + won(s.shortage) + "입니다.");
      else out.push("입력한 조건에서는 비교 기간 동안 자금이 모자라지 않습니다.");
      const pay = s.kind === "rent" ? s.monthlyRent : s.monthlyAfter;
      if (free > 0) out.push((s.kind === "rent" ? "전세 거주 중 이자는 " : "입주 후 상환액은 ") + "월 여유자금 " + month(free) + "의 " + pct(Math.round(pay / free * 100)) + "입니다.");
      else if (pay > 0) out.push("입력한 월 저축 가능 금액으로는 상환액을 감당하기 어렵습니다.");
      if (s.kind === "rent") out.push(s.canBuy ? "전세로 " + after(s.buyMonth) + "까지 살면 자기자본이 " + won(s.equityGrowth) + " 늘어, 그때 가격 " + won(s.price) + "인 집을 살 수 있습니다." : after(s.buyMonth) + "에는 " + won(Math.max(0, s.buyGap)) + "이 모자랍니다." + (s.reachMonth ? " 지금 속도로 모으면 " + after(s.reachMonth) + "에 살 수 있습니다." : ""));
      if (s.kind === "subscribe") out.push("입주할 때 자기자본으로 " + won(s.atMoveInCash) + "이 필요합니다. 잔금, 옵션, 세금" + (s.middleLoan ? ", 중도금대출 상환" : "") + "을 합쳐 주택담보대출 " + won(s.quote.loan) + "을 뺀 금액입니다.", s.middleInterest ? "중도금대출 " + won(s.middleLoan) + "의 이자는 입주 때까지 " + won(s.middleInterest) + "입니다." : null);
      return out.filter(Boolean);
    }
    const TRAITS = {
      buy: { good: ["살 집과 가격을 직접 보고 정할 수 있습니다.", "잔금을 치르면 바로 입주하거나 임대를 정리할 수 있어 시점이 분명합니다."], bad: ["계약금은 기존 보증금을 돌려받기 전에 필요할 수 있습니다.", "취득세와 중개보수를 한꺼번에 내야 합니다."] },
      subscribe: { good: ["분양가를 계약금, 중도금, 잔금으로 나누어 냅니다.", "입주 때까지 자금을 모을 시간이 있습니다."], bad: ["당첨을 전제로 계산했습니다. 당첨과 대출 승인은 보장되지 않습니다.", "잔금 대출은 입주 때의 규제와 소득으로 다시 심사합니다.", "전매 제한, 재당첨 제한, 거주의무는 공고문에서 확인해야 합니다."] },
      rent: { good: ["당장 큰 대출을 받지 않고 자금을 모을 수 있습니다.", "사려는 지역에서 먼저 살아볼 수 있습니다."], bad: ["그 사이 집값이나 대출 기준이 바뀌면 필요한 돈도 달라집니다.", "보증금을 제때 돌려받지 못할 위험이 있습니다. 계약 전에 등기부의 선순위 채권과 전세보증금 반환보증 가입 가능 여부를 확인하고, 전입신고와 확정일자를 갖추세요.", "전세 계약의 중개보수와 대출 보증료는 계산에 넣지 않았습니다."] }
    };
    function compareRows(all) {
      const pick = (fn) => ["buy", "subscribe", "rent"].map((k) => (all[k].value ? fn(all[k].value) : "입력 필요"));
      return [
        ["주택 가격", pick((s) => won(s.price) + (s.kind === "rent" ? " (" + after(s.buyMonth) + " 기준)" : ""))],
        ["처음 필요한 돈", pick((s) => won(s.upfront))],
        ["구입까지 필요한 자기자본", pick((s) => won(s.kind === "rent" ? s.buyNeed : s.need))],
        ["입주·구입 시점", pick((s) => (s.kind === "rent" ? (s.canBuy ? after(s.buyMonth) + " 구입" : s.reachMonth ? after(s.reachMonth) + "부터 구입 가능" : "30년 안에 구입 어려움") : after(s.moveIn)))],
        ["월 주거비", pick((s) => (s.kind === "rent" ? "전세 " + month(s.monthlyRent) + (s.canBuy ? ", 구입 후 " + month(s.monthlyAfter) : "") : "입주 후 " + month(s.monthlyAfter)))],
        ["기간 내 총이자", pick((s) => won(s.interest))],
        ["기간 말 예상 순자산", pick((s) => won(s.equityEnd))],
        ["자금 부족 시점", pick((s) => (s.shortMonth === null ? "없음" : after(s.shortMonth)))]
      ];
    }
    const scheduleTable = (s) => el("div", { class: "hp-table" }, el("table", {}, el("caption", {}, "자금 일정"), el("thead", {}, el("tr", {}, ["구분", "시점", "금액", "마련 방법"].map((x, k) => el("th", { scope: "col", class: k === 2 ? "n" : null }, x)))), el("tbody", {}, s.schedule.map((x) => el("tr", {}, el("th", { scope: "row" }, x.name, x.rate ? el("small", {}, pct(x.rate)) : null), el("td", {}, after(x.month)), el("td", { class: "n" }, won(x.amount)), el("td", {}, x.how + (x.loan ? " " + won(x.loan) : "")))))));
    function strategyOut(m) {
      const all = strategies(m), years = v().horizon, out = [];
      const blocked = ["buy", "subscribe", "rent"].find((k) => all[k].field === "saving");
      if (blocked) return [el("div", { class: "hp-warn" }, el("h3", {}, "월 저축 가능 금액이 필요합니다"), el("p", {}, all[blocked].error), el("button", { type: "button", class: "hp-link", onclick: () => ui.go(2, "saving") }, "소득과 지출 입력하기"))];
      out.push(el("section", { class: "hp-res" }, el("h2", {}, years + "년 동안의 비교"), el("p", {}, "세 전략에 같은 저축액과 같은 가정(집값 연 " + pct(num(v().sc1growth)) + " 변동, 금융자산 수익률 연 " + pct(num(v().sc1return)) + ")을 적용했습니다. 어느 하나를 정답으로 권하지 않습니다."),
        el("div", { class: "hp-table" }, el("table", { class: "hp-compare" }, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "항목"), ["buy", "subscribe", "rent"].map((k) => el("th", { scope: "col" }, NAMES[k])))), el("tbody", {}, compareRows(all).map(([t, cells]) => el("tr", {}, el("th", { scope: "row" }, t), cells.map((c) => el("td", {}, c))))))),
        small("예상 순자산은 남은 현금과 집값(또는 보증금, 이미 낸 분양대금)에서 대출을 뺀 금액입니다. 비상예비자금은 넣지 않았습니다. 대출 한도와 세금은 모두 오늘 기준을 적용했습니다.")));
      ["buy", "subscribe", "rent"].forEach((k) => {
        const s = all[k].value, body = [el("h2", {}, NAMES[k])];
        if (!s) body.push(el("p", { class: "hp-need" }, all[k].error));
        else {
          body.push(list(fit(s, m)));
          body.push(el("div", { class: "hp-two" }, el("div", {}, el("h3", {}, "장점"), list(TRAITS[k].good)), el("div", {}, el("h3", {}, "주의할 점"), list(TRAITS[k].bad))));
          body.push(el("details", {}, el("summary", {}, "자금 일정 보기"), scheduleTable(s)));
        }
        if (k === "subscribe") body.push(el("p", { class: "hp-links" }, el("a", { href: "./index.html#score-match" }, "청약 가점 계산과 내 조건 대조"), el("a", { href: "./index.html#notices" }, "청약공고 살펴보기")));
        out.push(el("section", { class: "hp-res" }, body));
      });
      return out;
    }
    function strategy(m) {
      const s = suggested(m), auto = s ? "비워 두면 " + won(s) + "으로 계산합니다." : "가격을 입력하세요.", deferred = (x) => x.subLoan === "monthly" || x.subLoan === "deferred", P = ui.policy().assumptions;
      const form = el("div", { class: "hp-form" },
        group("함께 쓰는 가정", [Q("horizon", "비교 기간", [["3", "3년"], ["5", "5년"], ["7", "7년"], ["10", "10년"]])], more("base", "집값과 수익률 가정 바꾸기", grid([N("sc1growth", "집값 변동률(연)", "%", { step: "0.1", signed: 1, hint: "전망이 아닌 가정값입니다. 직접 바꿔 보세요." }), N("sc1return", "금융자산 수익률(연)", "%", { step: "0.1" })]))),
        group("기존 아파트 매수", [M("buyPrice", "매매가격", { optional: 1, hint: auto })], more("buy", "계약금과 잔금 시기 바꾸기", grid([N("buyDeposit", "계약금 비율", "%", { hint: "초기값은 가정입니다. 계약 조건에 맞게 바꾸세요." }), N("buyMoveIn", "잔금까지 기간", "개월")]))),
        el("div", {}, group("신규 청약", [M("subPrice", "분양가격", { hint: "공고문의 주택형별 금액" }), N("subMoveIn", "입주까지 기간", "개월"), Q("subLoan", "중도금 납부 방법", Object.entries(S.MIDDLE)), N("subRate", "중도금대출 금리", "%", { step: "0.01", show: deferred, hint: "공고문이나 협약 은행의 금리" })], notices(), more("sub", "납부 비율과 옵션 바꾸기", grid([M("subOption", "발코니 확장·유상 옵션", { optional: 1 }), N("subDeposit", "계약금 비율", "%"), N("subMiddle", "중도금 비율", "%"), N("subCount", "중도금 횟수", "회")]), small("비율의 초기값(" + P.subscription.depositRate + "%, " + P.subscription.middleRate + "%, " + P.subscription.middleCount + "회)은 가정입니다. 공고문의 납부 조건으로 바꾸세요. 중도금대출을 받을 수 있는지는 공고문과 금융기관에서 확인해야 합니다.")))),
        group("전세 거주 후 매수", [M("rentDeposit", "전세보증금"), N("rentStay", "전세 거주 기간", "개월")], more("rent", "전세대출과 나중에 살 집 입력하기", grid([M("rentLoan", "전세자금대출", { optional: 1 }), N("rentRate", "전세자금대출 금리", "%", { step: "0.01", optional: 1, hint: "비워 두면 적용 금리 " + pct(m.result.loan.rate) + "로 계산합니다." }), M("rentTarget", "나중에 살 집의 현재 가격", { optional: 1, hint: auto })]))));
      return { form, output: () => strategyOut(m) };
    }
    /* 청약홈 공고에서 분양가격과 입주예정월을 가져온다. 납부 비율은 자료에 없어 직접 확인하게 한다. */
    function notices() {
      const q = el("input", { type: "search", id: "notice-q", maxlength: 50, placeholder: "단지명" }), out = el("div", { "aria-live": "polite" }), say = (t) => out.replaceChildren(small(t));
      const btn = el("button", { type: "button", class: "hp-secondary", onclick: find }, "공고 찾기");
      q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); find(); } });
      if (v().subNotice) out.append(small("불러온 공고: " + v().subNotice));
      async function get(url) { const r = await fetch(url), d = await r.json(); if (!r.ok) throw new Error(d.message || "조회하지 못했습니다."); return d; }
      async function find() {
        const name = q.value.trim(); if (!name) return q.focus(); say("공고를 찾고 있습니다.");
        try { const d = await get("./api/notices?perPage=10&name=" + encodeURIComponent(name)); if (!d.data.length) return say("일치하는 공고가 없습니다."); out.replaceChildren(el("ul", { class: "hp-pick" }, d.data.map((n) => el("li", {}, el("button", { type: "button", onclick: () => types(n) }, el("b", {}, n.HOUSE_NM), el("span", {}, (n.SUBSCRPT_AREA_CODE_NM || "") + ", 공고일 " + (n.RCRIT_PBLANC_DE || "확인 필요"))))))); }
        catch (e) { say("공고를 불러오지 못했습니다. 분양가격을 직접 입력해 주세요."); }
      }
      async function types(n) {
        say("주택형을 불러오고 있습니다.");
        try {
          const d = await get("./api/notice-detail?houseManageNo=" + encodeURIComponent(n.HOUSE_MANAGE_NO) + "&pblancNo=" + encodeURIComponent(n.PBLANC_NO)), rows = (d.models || []).filter((t) => num(t.LTTOT_TOP_AMOUNT) > 0); if (!rows.length) return say("이 공고에는 분양가격 자료가 없습니다. 공고문을 확인해 직접 입력해 주세요.");
          const ym = String(n.MVN_PREARNGE_YM || ""), left = /^\d{6}$/.test(ym) ? (Number(ym.slice(0, 4)) - ui.now().year) * 12 + Number(ym.slice(4)) - ui.now().month : 0;
          out.replaceChildren(small(n.HOUSE_NM + "의 주택형을 고르세요. 금액은 층별 최고가입니다."), el("ul", { class: "hp-pick" }, rows.map((t) => el("li", {}, el("button", { type: "button", onclick: () => { const x = v(); x.subPrice = String(num(t.LTTOT_TOP_AMOUNT)); if (left > 0) x.subMoveIn = String(left); x.subNotice = n.HOUSE_NM + " " + t.HOUSE_TY + ", 최고가 " + won(num(t.LTTOT_TOP_AMOUNT)) + (left > 0 ? ", 입주예정 " + ym.slice(0, 4) + "년 " + Number(ym.slice(4)) + "월" : ""); ui.changed("subPrice"); } }, el("b", {}, t.HOUSE_TY), el("span", {}, "최고가 " + won(num(t.LTTOT_TOP_AMOUNT))))))));
        } catch (e) { say("주택형을 불러오지 못했습니다. 분양가격을 직접 입력해 주세요."); }
      }
      return el("div", { class: "hp-finder" }, el("label", { for: "notice-q" }, "청약공고에서 분양가격 불러오기"), el("div", { class: "hp-search" }, q, btn), out);
    }

    /* ── 아파트 찾기 ── */
    const CLASS = [["in", "예산 내 구매 검토 가능", "권장 예산의 하단 이하"], ["near", "예산 상단에 가까움", "권장 예산 범위 안"], ["more", "추가 자금 확보 필요", "권장 예산은 넘지만 구매 가능 금액 이내"], ["over", "예산 범위 초과", "구매 가능 금액을 넘음"]];
    const market = { code: null, data: null, state: "idle", error: "", shown: 20, details: new Map() };
    function classify(m, price, quote) {
      const b = m.result.budget;
      if (quote.gap > 0) return "over"; if (!b || !b.high.plan) return b ? "more" : "in";
      return b.low.plan && price <= b.low.plan.price ? "in" : price <= b.high.plan.price ? "near" : "more";
    }
    // 새 API의 단지별 집계가 없으면 최근 거래 목록을 묶어서 쓴다.
    function groupUp(tx) {
      const map = new Map(); tx.forEach((t) => { const k = [t.aptName, t.umdName, t.jibun, Math.round(t.area)].join("|"); (map.get(k) || map.set(k, []).get(k)).push(t); });
      return Array.from(map.values()).map((g) => { const s = g.slice().sort((a, b) => b.dealDate.localeCompare(a.dealDate)), t = s[0], p = g.map((x) => x.amount).sort((a, b) => a - b), h = Math.floor(p.length / 2); return { aptName: t.aptName, umdName: t.umdName, jibun: t.jibun, buildYear: t.buildYear, area: t.area, areaKey: Math.round(t.area), count: g.length, latestAmount: t.amount, latestDate: t.dealDate, latestFloor: t.floor, medianAmount: Math.round(p.length % 2 ? p[h] : (p[h - 1] + p[h]) / 2) }; });
    }
    async function loadMarket(m) {
      const code = m.result.region.code; market.code = code; market.state = "loading"; market.data = null; market.shown = 20; ui.refresh();
      try {
        const r = await fetch("./api/market-insight?" + new URLSearchParams({ market: "sale-detail", lawdCode: code, months: "6", complexBreakdown: "true" })), d = await r.json(); if (!r.ok) throw new Error(d.message || "");
        if (market.code !== code) return;
        market.data = { list: d.complexes || groupUp(d.transactions || []), partial: !d.complexes && (d.transactions || []).length >= (d.transactionLimit || 300), complete: !d.dataCoverage || d.dataCoverage.complete !== false, from: d.rows[0].month, to: d.rows[d.rows.length - 1].month, fetchedAt: d.fetchedAt }; market.state = "ready";
      } catch (e) { if (market.code !== code) return; market.state = "error"; }
      ui.refresh();
    }
    const idOf = (c) => [c.aptName, c.umdName, c.jibun, c.areaKey].join("|");
    function filtered(m) {
      const x = v(), lo = num(x.fMin), hi = num(x.fMax) || Infinity, name = String(x.fName || "").replace(/\s/g, ""), area = { s: [0, 60], m: [60, 85], l: [85, 135], x: [135, Infinity] }[x.fArea] || [0, Infinity], year = num(x.fYear);
      return market.data.list.map((c) => { const q = m.quote(c.latestAmount, { cost: { areaOver85: c.area > 85 } }); return { c, q, cls: classify(m, c.latestAmount, q) }; })
        .filter(({ c, cls }) => c.latestAmount >= lo && c.latestAmount <= hi && (!name || c.aptName.replace(/\s/g, "").includes(name)) && c.area > area[0] && c.area <= area[1] && (!year || num(c.buildYear) >= year) && (!x.fClass || cls === x.fClass))
        .sort((a, b) => (x.fSort === "low" ? a.c.latestAmount - b.c.latestAmount : x.fSort === "high" ? b.c.latestAmount - a.c.latestAmount : x.fSort === "count" ? b.c.count - a.c.count : b.c.latestDate.localeCompare(a.c.latestDate)));
    }
    async function openDetail(m, c, box) {
      const key = m.result.region.code + "|" + idOf(c), base = { lawdCode: m.result.region.code, months: "12", aptName: c.aptName, umdName: c.umdName || "", jibun: c.jibun || "" }; Object.keys(base).forEach((k) => { if (!base[k]) delete base[k]; });
      const get = async (kind) => { const r = await fetch("./api/market-insight?" + new URLSearchParams(Object.assign({ market: kind }, base))), d = await r.json(); if (!r.ok) throw new Error(d.message || ""); return d; };
      box.replaceChildren(small("최근 12개월 거래를 불러오고 있습니다."));
      try {
        if (!market.details.has(key)) market.details.set(key, { sale: await get("sale-detail"), rent: await get("rent").catch(() => null) });
        box.replaceChildren(...detail(m, c, market.details.get(key)));
      } catch (e) { market.details.delete(key); box.replaceChildren(small("거래 내역을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.")); }
    }
    function detailData(c, d) {
      const same = (d.sale.areaStats || []).find((a) => a.areaKey === c.areaKey), rent = d.rent && (d.rent.rentAreaStats || []).find((a) => a.areaKey === c.areaKey), all = (rows) => { const p = (rows || []).filter((r) => r.medianPricePerSqm); return p.length ? p[p.length - 1] : null; };
      const region = all(d.sale.regionBenchmarkRows), unit = same ? same.medianPricePerSqm : null;
      return { count12: same ? same.transactionCount : null, median12: same ? same.medianDealAmount : null, jeonse: rent && rent.jeonseCount ? rent.jeonseMedianDeposit : null, jeonseCount: rent ? rent.jeonseCount : null, ratio: same && rent && rent.jeonseCount ? rent.jeonseMedianDeposit / same.medianDealAmount * 100 : null, rentFailed: !d.rent, unit, regionUnit: region ? region.medianPricePerSqm : null, regionMonth: region ? region.month : null, trend: d.sale.rows.slice(-6).map((r) => ({ month: r.month, count: r.count, median: r.medianDealAmount })), areas: (d.sale.areaStats || []).map((a) => ({ label: a.areaLabel, count: a.transactionCount, median: a.medianDealAmount, latest: a.latestDealDate })) };
    }
    const address = (m, c) => [ui.regionName(m.result.region.code), c.umdName, c.jibun].filter(Boolean).join(" ");
    function detail(m, c, d) {
      const x = detailData(c, d), q = m.quote(c.latestAmount, { cost: { areaOver85: c.area > 85 } }), b = m.result.budget, note = el("p", { class: "hp-hint", role: "status" }), none = "데이터 없음", id = idOf(c), picked = () => (v().picks || []).some((p) => p.id === id && p.code === m.result.region.code);
      const extra = b && b.high.plan && c.latestAmount > b.high.plan.price && q.gap <= 0 ? m.quote(c.latestAmount, { cost: { areaOver85: c.area > 85 }, loanLimit: b.high.loanLimit }).gap : null;
      const pick = el("button", { type: "button", class: "hp-link", onclick: () => { const s = v(); s.picks = s.picks || []; if (picked()) s.picks = s.picks.filter((p) => p.id !== id); else if (s.picks.length >= 5) { note.textContent = "리포트에는 5곳까지 넣을 수 있습니다."; return; } else s.picks.push({ id, code: m.result.region.code, name: c.aptName, address: address(m, c), area: c.area, buildYear: c.buildYear, price: c.latestAmount, dealDate: c.latestDate, count: c.count, jeonse: x.jeonse, ratio: x.ratio, from: market.data.from, to: market.data.to }); ui.store(); pick.textContent = picked() ? "리포트에서 빼기" : "리포트에 넣기"; note.textContent = picked() ? "리포트에 넣었습니다." : "리포트에서 뺐습니다."; } }, picked() ? "리포트에서 빼기" : "리포트에 넣기");
      const watch = el("button", { type: "button", class: "hp-link", onclick: async () => { watch.disabled = true; note.textContent = await ui.watch({ name: c.aptName, region: ui.regionName(m.result.region.code), address: [c.umdName, c.jibun].filter(Boolean).join(" ") }); watch.disabled = false; } }, "관심 아파트로 저장");
      return [el("div", { class: "hp-two" },
        table("이 가격에 산다면", [row("최근 실거래가", won(c.latestAmount), c.latestDate + ", " + (c.latestFloor || "-") + "층"), row("예상 대출금", won(q.loan)), row("필요 자기자본", won(q.needEquity), "세금과 중개보수 포함"), row(q.gap > 0 ? "부족한 돈" : "남는 돈", won(Math.abs(q.gap))), row("월 상환액", month(q.monthly)), extra > 0 ? row("권장 상환액에 맞추려면", won(extra), "자기자본을 더 넣어야 하는 금액") : null]),
        table("단지 정보(전용 " + c.areaKey + "㎡)", [row("준공연도", c.buildYear ? c.buildYear + "년" : none), row("최근 12개월 거래", x.count12 === null ? none : x.count12 + "건", x.median12 ? "중위가격 " + won(x.median12) : null), row("전세 보증금", x.rentFailed ? "자료 조회 불가" : x.jeonse === null ? none : won(x.jeonse), x.jeonseCount ? "최근 12개월 " + x.jeonseCount + "건의 중위값" : null), row("전세가율", x.ratio === null ? (x.rentFailed ? "자료 조회 불가" : none) : pct(Math.round(x.ratio * 10) / 10)), row("㎡당 가격", x.unit ? won(x.unit) : none, x.regionUnit ? "지역 중위 " + won(x.regionUnit) + "(" + x.regionMonth + ")" : null), row("세대수·지하철역", none, "공개 실거래 자료에 없는 항목")])),
        el("div", { class: "hp-two" }, el("div", { class: "hp-table" }, el("table", {}, el("caption", {}, "최근 6개월 거래(단지 전체)"), el("tbody", {}, x.trend.map((t) => el("tr", {}, el("th", { scope: "row" }, t.month), el("td", { class: "n" }, t.count ? t.count + "건" : "거래 없음"), el("td", { class: "n" }, t.count ? "중위 " + won(t.median) : "")))))), el("div", { class: "hp-table" }, el("table", {}, el("caption", {}, "면적별 거래(최근 12개월)"), el("tbody", {}, x.areas.map((a) => el("tr", {}, el("th", { scope: "row" }, a.label), el("td", { class: "n" }, a.count + "건"), el("td", { class: "n" }, "중위 " + won(a.median)))))))),
        el("p", { class: "hp-links" }, el("a", { href: "./map.html?q=" + encodeURIComponent(address(m, c)), target: "_blank", rel: "noopener" }, "지도에서 위치 보기"), watch, pick), note];
    }
    function finderOut(m) {
      if (market.code !== m.result.region.code) { loadMarket(m); return [small("실거래 자료를 불러오고 있습니다.")]; }
      if (market.state === "loading") return [small("실거래 자료를 불러오고 있습니다.")];
      if (market.state === "error") return [el("div", { class: "hp-warn" }, el("h3", {}, "실거래 자료를 불러오지 못했습니다"), el("p", {}, "국토교통부 자료 연결이 잠시 불안정할 수 있습니다."), el("button", { type: "button", class: "hp-link", onclick: () => loadMarket(m) }, "다시 불러오기"))];
      const d = market.data, rows = filtered(m), counts = {}; rows.forEach((r) => { counts[r.cls] = (counts[r.cls] || 0) + 1; });
      const label = Object.fromEntries(CLASS.map((c) => [c[0], c[1]]));
      return [el("section", { class: "hp-res" }, el("h2", {}, "조건에 맞는 단지 " + rows.length.toLocaleString("ko-KR") + "곳"), el("p", {}, d.from + "부터 " + d.to + "까지 신고된 매매를 단지와 면적별로 묶었습니다. 가격은 가장 최근 거래이며 지금의 호가나 시세와 다를 수 있습니다."),
        d.partial || !d.complete ? el("p", { class: "hp-need" }, d.partial ? "거래가 많은 지역이라 최근 300건만 표시합니다." : "일부 월의 자료가 조회 한도를 넘어 빠졌을 수 있습니다.") : null,
        el("dl", { class: "hp-class" }, CLASS.map(([k, t, why]) => el("div", { class: k }, el("dt", {}, t), el("dd", {}, (counts[k] || 0) + "곳", el("small", {}, why))))),
        rows.length ? el("ul", { class: "hp-apts" }, rows.slice(0, market.shown).map(({ c, q, cls }) => { const box = el("div", { class: "hp-apt-detail" }), item = el("details", {}, el("summary", {}, el("span", { class: "nm" }, el("b", {}, c.aptName), el("small", {}, [c.umdName, "전용 " + c.area.toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "㎡", c.buildYear ? c.buildYear + "년 준공" : "준공연도 없음", "6개월 " + c.count + "건"].filter(Boolean).join(", "))), el("span", { class: "pr" }, el("b", {}, won(c.latestAmount)), el("small", {}, c.latestDate)), el("span", { class: "tg " + cls }, label[cls]), el("span", { class: "mo" }, el("small", {}, "필요 자기자본 " + won(q.needEquity)), el("small", {}, "월 상환 " + month(q.monthly)))), box); item.addEventListener("toggle", () => { if (item.open && !box.childElementCount) openDetail(m, c, box); }); return el("li", {}, item); })) : el("p", { class: "hp-need" }, d.list.length ? "조건에 맞는 거래가 없습니다. 조건을 넓혀 보세요." : "최근 6개월 동안 신고된 매매가 없습니다."),
        rows.length > market.shown ? el("button", { type: "button", class: "hp-secondary", onclick: () => { market.shown += 20; ui.refresh(); } }, "더 보기") : null,
        small("자료: 국토교통부 아파트 매매 실거래가 신고자료. 조회 시각 " + new Date(d.fetchedAt).toLocaleString("ko-KR") + ". 취소된 거래는 뺐습니다. 거래 신고는 계약 후 30일 이내라 최근 달은 늘어날 수 있습니다."))];
    }
    function finder(m) {
      return { form: el("div", { class: "hp-form" }, el("p", { class: "hp-hint" }, ui.regionName(m.result.region.code) + "의 실거래를 찾습니다. ", el("button", { type: "button", class: "hp-link", onclick: () => ui.go(3, "sido") }, "지역 바꾸기")),
        group("검색 조건", [{ id: "fName", label: "단지명", kind: "text", optional: 1 }, M("fMax", "최고 가격", { optional: 1 }), Q("fArea", "전용면적", [["", "전체"], ["s", "60㎡ 이하"], ["m", "60㎡ 초과 85㎡ 이하"], ["l", "85㎡ 초과 135㎡ 이하"], ["x", "135㎡ 초과"]])], more("find", "조건 더 보기", grid([M("fMin", "최저 가격", { optional: 1 }), N("fYear", "준공연도", "년 이후", { optional: 1 }), Q("fClass", "예산 구분", [["", "전체"]].concat(CLASS.map((c) => [c[0], c[1]]))), Q("fSort", "정렬", [["", "최근 거래순"], ["low", "낮은 가격순"], ["high", "높은 가격순"], ["count", "거래 많은 순"]])])))), output: () => { return finderOut(m); } };
    }

    /* ── 미래 자금계획 ── */
    const futureInput = (m) => { const x = v(); return { price: x.futurePrice || suggested(m), yearly: x.futureYearly, when: x.futureWhen === "" || x.futureWhen === undefined ? "" : num(x.futureWhen) * 12, scenarios: ui.policy().assumptions.scenarios.map((s, k) => ({ id: s.id, name: s.name, saving: x["sc" + k + "saving"], returnRate: x["sc" + k + "return"], growth: x["sc" + k + "growth"] })) }; };
    const futurePlan = (m) => attempt(() => S.future(m, futureInput(m)));
    function futureOut(m) {
      const r = futurePlan(m), x = v();
      if (r.error) return [el("div", { class: "hp-warn" }, el("p", {}, r.error), r.field === "saving" ? el("button", { type: "button", class: "hp-link", onclick: () => ui.go(2, "saving") }, "소득과 지출 입력하기") : null)];
      const f = r.value, k = Math.min(2, num(x.scView === undefined || x.scView === "" ? 1 : x.scView)), sc = f.scenarios[k], line = (t, fn) => el("tr", {}, el("th", { scope: "row" }, t), f.scenarios.map((s) => el("td", { class: "n" }, fn(s))));
      return [el("section", { class: "hp-res" }, el("h2", {}, after(f.when) + " 예상"), el("p", {}, "지금 자기자본 " + won(f.start) + "에서 시작해 매월 " + won(f.monthly) + (f.yearly ? ", 해마다 " + won(f.yearly) + "을 더" : "을") + " 모은다고 계산했습니다."),
        el("div", { class: "hp-table" }, el("table", { class: "hp-compare" }, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "항목"), f.scenarios.map((s) => el("th", { scope: "col", class: "n" }, s.name)))), el("tbody", {}, line("예상 자기자본", (s) => won(s.target.equity)), line("예상 주택가격", (s) => won(s.target.price)), line("필요 자기자본", (s) => won(s.target.need)), line("더 필요한 돈", (s) => (s.target.gap > 0 ? won(s.target.gap) : "없음")), line("구매 가능 시점", (s) => (s.reachMonth === null ? "30년 안에 어려움" : after(s.reachMonth))), line("예상 대출금", (s) => won(s.target.loan)), line("예상 월 상환액", (s) => month(s.target.pay)))))),
        el("section", { class: "hp-res" }, el("h2", {}, sc.name + " 가정의 변화"), el("div", { class: "hp-tabs small", role: "group", "aria-label": "시나리오 선택" }, f.scenarios.map((s, i) => el("button", { type: "button", "aria-pressed": String(i === k), onclick: () => { v().scView = String(i); ui.store(); ui.refresh(); } }, s.name))),
          el("h3", {}, "자기자본과 주택가격"), legend(LEGEND.path), pathChart(f, sc, width()), el("h3", {}, "자기자본이 늘어나는 이유"), legend(LEGEND.part), partChart(sc, width()),
          el("details", {}, el("summary", {}, "연도별 값 보기"), el("div", { class: "hp-table" }, el("table", {}, el("thead", {}, el("tr", {}, ["시점", "내 자기자본", "저축", "투자수익", "필요 자기자본", "주택 가격"].map((t, i) => el("th", { scope: "col", class: i ? "n" : null }, t)))), el("tbody", {}, sc.years.map((y) => el("tr", {}, el("th", { scope: "row" }, y.month ? y.month / 12 + "년 뒤" : "지금"), [y.equity, y.saved, y.gain, y.need, y.price].map((n) => el("td", { class: "n" }, won(n)))))))))),
        el("p", { class: "hp-hint" }, "집값 변동률과 수익률은 예측이 아니라 입력한 가정입니다. 대출 한도와 세금은 오늘 기준이 그대로 이어지고 소득도 변하지 않는다고 보았습니다.")];
    }
    function future(m) {
      const s = suggested(m), names = ui.policy().assumptions.scenarios.map((x) => x.name);
      return { form: el("div", { class: "hp-form" }, group("목표", [M("futurePrice", "목표 주택가격(현재 가격)", { optional: 1, hint: s ? "비워 두면 " + won(s) + "으로 계산합니다." : null }), N("futureWhen", "목표 구매 시점", "년 뒤"), M("futureYearly", "연간 추가 저축액", { optional: 1, hint: "성과급 등 매월 저축 외에 모으는 돈" })]),
        more("future", "저축과 집값 가정 바꾸기", names.map((n, k) => group(n + " 가정", [N("sc" + k + "saving", "계획한 저축을 지키는 비율", "%"), N("sc" + k + "return", "금융자산 수익률(연)", "%", { step: "0.1" }), N("sc" + k + "growth", "집값 변동률(연)", "%", { step: "0.1", signed: 1 })])), small("초기값은 비교를 위해 KREI가 정한 예시이며 시장 전망이 아닙니다."))), output: () => futureOut(m) };
    }
    return { strategy, finder, future, strategies, futurePlan, compareRows, fit, after, NAMES, TRAITS, resetMarket: () => { market.code = null; } };
  }
  window.KREI_PANELS = { create, pathChart, partChart, LEGEND };
})();
