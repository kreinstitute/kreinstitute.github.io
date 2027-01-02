/* 내 집 마련 설계의 회원 저장. 로그인한 본인의 행만 읽고 쓰며 권한은 Supabase RLS가 지킨다.
 * 금액이 담긴 내용은 콘솔에 남기지 않는다. */
(function () {
  "use strict";
  const PLANS = "home_planner_plans", REPORTS = "home_planner_reports";
  function create(ui) {
    const { el, won } = ui, state = { client: null, user: null, ready: false, plans: null, reports: null, error: "", message: "" };
    const small = (t) => el("p", { class: "hp-hint" }, t), day = (t) => new Date(t).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
    function reason(e) {
      const t = String((e && (e.message || e.code)) || "");
      if ((e && (e.code === "42P01" || e.code === "PGRST205")) || /does not exist|schema cache/i.test(t)) return "저장 기능을 준비하고 있습니다. 지금은 이 브라우저에만 저장됩니다.";
      if (/HOME_PLANNER_LIMIT/.test(t)) return "20건까지 저장할 수 있습니다. 쓰지 않는 항목을 지우고 다시 저장해 주세요.";
      if (/JWT|expired|401/i.test(t)) return "로그인이 만료되었습니다. 다시 로그인해 주세요.";
      return "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
    }
    const ok = ({ data, error }) => { if (error) throw error; return data; };
    async function init() {
      try {
        const r = await fetch("./api/member-config", { cache: "no-store" }), c = await r.json(); if (!r.ok || !c.enabled || !window.supabase) return;
        state.client = window.supabase.createClient(c.url, c.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
        const s = await state.client.auth.getSession(); state.user = s.data.session ? s.data.session.user : null;
        state.client.auth.onAuthStateChange((_e, next) => { const id = next && next.user.id, before = state.user && state.user.id; if (id === before) return; state.user = next ? next.user : null; state.plans = state.reports = null; if (!id) ui.setPlan(null); setTimeout(reload, 0); });
      } catch (_) { state.client = null; } finally { state.ready = true; }
      await reload();
      // 마이페이지에서 고른 계획이나 리포트를 바로 연다. 새로고침 때 다시 열지 않도록 주소에서 지운다.
      const q = new URLSearchParams(window.location.search), plan = q.get("plan"), report = q.get("report");
      if (!plan && !report) return;
      if (state.client && !state.user) { window.location.replace("./member.html?next=" + encodeURIComponent("/planner.html" + window.location.search)); return; }
      window.history.replaceState(null, "", window.location.pathname);
      if (state.user) await (plan ? openPlan(plan) : openReport(report));
      if (state.message) window.alert(state.message);
    }
    async function reload() {
      state.error = "";
      if (state.user) try {
        const [a, b] = await Promise.all([state.client.from(PLANS).select("id,title,summary,basis_date,updated_at").order("updated_at", { ascending: false }), state.client.from(REPORTS).select("id,title,basis_date,created_at").order("created_at", { ascending: false })]);
        state.plans = ok(a); state.reports = ok(b);
      } catch (e) { state.plans = state.reports = null; state.error = reason(e); }
      ui.accountChanged();
    }
    async function act(fn, done) { state.message = "처리하고 있습니다."; ui.accountChanged(); try { await fn(); state.message = done; await reload(); return true; } catch (e) { state.message = reason(e); ui.accountChanged(); return false; } }
    function record(title) { const r = ui.model().result, b = r.budget; return { title, input: ui.values(), summary: { place: ui.regionName(r.region.code), max: r.max ? r.max.price : null, low: b && b.low.plan ? b.low.plan.price : null, high: b && b.high.plan ? b.high.plan.price : null, target: r.target ? r.target.price : null }, engine_version: r.engineVersion, policy_version: r.policyVersion, basis_date: r.basisDate }; }
    const savePlan = (title, id) => act(async () => { const q = state.client.from(PLANS), row = record(title), d = ok(await (id ? q.update(row).eq("id", id) : q.insert(row)).select("id")); if (!d.length) throw new Error("NOT_FOUND"); ui.setPlan({ id: d[0].id, title }); }, "저장했습니다.");
    async function openPlan(id) { try { const d = ok(await state.client.from(PLANS).select("id,title,input").eq("id", id).single()); ui.openPlan(d); } catch (e) { state.message = reason(e); ui.accountChanged(); } }
    const remove = (table, x) => { if (window.confirm("'" + x.title + "' 항목을 지울까요? 되돌릴 수 없습니다.")) act(async () => { ok(await state.client.from(table).delete().eq("id", x.id)); if (ui.plan() && ui.plan().id === x.id) ui.setPlan(null); }, "지웠습니다."); };
    const rename = (x) => { const t = (window.prompt("새 이름(60자 이내)", x.title) || "").trim().slice(0, 60); if (t && t !== x.title) act(async () => { ok(await state.client.from(PLANS).update({ title: t }).eq("id", x.id)); if (ui.plan() && ui.plan().id === x.id) ui.setPlan({ id: x.id, title: t }); }, "이름을 바꿨습니다."); };
    const saveReport = (snap) => act(async () => { ok(await state.client.from(REPORTS).insert({ title: snap.title, snapshot: snap, engine_version: snap.result.engineVersion, policy_version: snap.result.policyVersion, basis_date: snap.basisDate })); }, "리포트를 보관했습니다.");
    async function openReport(id) { try { const d = ok(await state.client.from(REPORTS).select("snapshot").eq("id", id).single()); window.KREI_REPORT.open(d.snapshot); } catch (e) { state.message = reason(e); ui.accountChanged(); } }

    function planList() {
      if (!state.user) return null; if (state.error) return small(state.error); if (!state.plans) return small("저장한 계획을 불러오고 있습니다."); if (!state.plans.length) return small("저장한 계획이 없습니다.");
      return el("ul", { class: "hp-saved" }, state.plans.map((x) => { const s = x.summary || {}; return el("li", {}, el("div", {}, el("b", {}, x.title), el("span", {}, [s.place, s.max ? "구매 가능 " + won(s.max) : null, s.high ? "권장 상단 " + won(s.high) : null].filter(Boolean).join(", ")), el("small", {}, day(x.updated_at) + " 저장, 계산 기준일 " + x.basis_date)), el("div", { class: "hp-acts" }, el("button", { type: "button", class: "hp-link", onclick: () => openPlan(x.id) }, "이어서 보기"), el("button", { type: "button", class: "hp-link", onclick: () => rename(x) }, "이름 변경"), el("button", { type: "button", class: "hp-link", onclick: () => remove(PLANS, x) }, "삭제"))); }));
    }
    function reportList() {
      if (!state.user || state.error || !state.reports) return null; if (!state.reports.length) return small("보관한 리포트가 없습니다.");
      return el("ul", { class: "hp-saved" }, state.reports.map((x) => el("li", {}, el("div", {}, el("b", {}, x.title), el("small", {}, day(x.created_at) + " 작성, 계산 기준일 " + x.basis_date)), el("div", { class: "hp-acts" }, el("button", { type: "button", class: "hp-link", onclick: () => openReport(x.id) }, "열기"), el("button", { type: "button", class: "hp-link", onclick: () => remove(REPORTS, x) }, "삭제")))));
    }
    const login = (what) => el("p", {}, what + " 로그인이 필요합니다. ", el("a", { href: "./member.html?next=" + encodeURIComponent("./planner.html") }, "로그인·무료 가입"));
    /* 저장과 리포트 탭 */
    function panel(m) {
      const plan = ui.plan(), r = m.result, fallback = ui.regionName(r.region.code) + " " + won(r.target ? r.target.price : r.max ? r.max.price : 0);
      const name = el("input", { type: "text", id: "plan-title", maxlength: 60 }); name.value = (plan ? plan.title : fallback).slice(0, 60);
      const agree = el("input", { type: "checkbox", id: "plan-agree" }), title = () => name.value.trim() || fallback;
      const status = el("p", { class: "hp-status", role: "status" }, state.message);
      const allow = (fn) => () => { if (!agree.checked) { status.textContent = "저장하려면 동의 항목에 표시해 주세요."; agree.focus(); return; } fn(); };
      const btn = (t, fn, cls) => el("button", { type: "button", class: cls || "hp-secondary", onclick: fn }, t), can = state.user && !state.error;
      return el("div", {},
        el("section", { class: "hp-res" }, el("h2", {}, "내 집 마련 리포트"), el("p", {}, "지금 결과를 A4 리포트로 만듭니다. 전략 비교, 미래 자금계획, 아파트 찾기에서 고른 단지까지 함께 정리합니다. 회원이 아니어도 만들 수 있고, PDF는 인쇄 창에서 저장합니다."),
          el("div", { class: "hp-field hp-title-field" }, el("label", { for: "plan-title" }, "이름"), name),
          el("div", { class: "hp-actions" }, btn("리포트 만들기", () => window.KREI_REPORT.open(ui.snapshot(title())), "hp-primary"), can ? btn("리포트를 계정에 보관", allow(() => saveReport(ui.snapshot(title())))) : null)),
        el("section", { class: "hp-res" }, el("h2", {}, "내 계정에 저장"), !state.ready ? small("회원 정보를 확인하고 있습니다.") : !state.client ? small("지금은 회원 기능을 이용할 수 없습니다. 입력값은 이 브라우저에 남아 있습니다.") : !state.user ? login("분석을 저장하고 다른 기기에서 이어서 보려면") : state.error ? small(state.error) :
          el("div", {}, el("p", {}, "저장하면 다시 로그인했을 때 이어서 볼 수 있습니다. 본인만 볼 수 있고 언제든 지울 수 있습니다."), el("label", { class: "hp-check hp-agree" }, agree, el("span", {}, "입력한 자산, 부채, 소득, 주거 목표와 계산 결과를 내 계정에 저장하는 데 동의합니다. 삭제하거나 탈퇴하면 함께 지워집니다. ", el("a", { href: "./privacy.html", target: "_blank", rel: "noopener" }, "개인정보 처리방침"))), el("div", { class: "hp-actions" }, plan ? btn("'" + plan.title + "'에 덮어쓰기", allow(() => savePlan(title(), plan.id)), "hp-primary") : null, btn(plan ? "새 계획으로 저장" : "이 분석 저장", allow(() => savePlan(title())), plan ? null : "hp-primary"))),
          status),
        can ? el("section", { class: "hp-res" }, el("h2", {}, "저장한 계획"), planList()) : null,
        can ? el("section", { class: "hp-res" }, el("h2", {}, "보관한 리포트"), small("작성했을 때의 수치와 기준을 그대로 보여줍니다."), reportList()) : null);
    }
    const intro = () => (state.user && state.plans && state.plans.length ? el("section", { class: "hp-res hp-intro-saved" }, el("h2", {}, "저장한 계획"), planList()) : null);
    async function watch(item) {
      if (!state.user) return "관심 아파트를 저장하려면 로그인이 필요합니다.";
      try { ok(await state.client.from("member_watchlist").insert({ user_id: state.user.id, item_type: "apartment", name: item.name.slice(0, 100), region: item.region, address: item.address || null, memo: null }).select("id")); return "관심 아파트에 저장했습니다. 마이페이지와 지도에서 볼 수 있습니다."; }
      catch (e) { return e.code === "23505" ? "이미 저장한 아파트입니다." : reason(e).replace(" 지금은 이 브라우저에만 저장됩니다.", ""); }
    }
    return { init, panel, intro, watch, clearMessage: () => { state.message = ""; } };
  }
  window.KREI_ACCOUNT = { create };
})();
