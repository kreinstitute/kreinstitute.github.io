/* 관리자: 내 집 마련 설계의 계산 기준 관리. 저장할 때마다 새 버전이 쌓이며 권한은 서버가 다시 확인한다. */
(() => {
  "use strict";
  const E = window.KREI_PLANNER, box = document.getElementById("policy-admin"); if (!box || !E) return;
  const el = (tag, attrs, ...kids) => { const n = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, x]) => { if (x === undefined || x === null || x === false) return; if (k.startsWith("on")) n.addEventListener(k.slice(2), x); else n.setAttribute(k, x === true ? "" : x); }); kids.flat().forEach((c) => { if (c !== null && c !== undefined && c !== false) n.append(c); }); return n; };
  const status = el("p", { class: "admin-message", role: "status" }), body = el("div", {}); box.append(body, status);
  const say = (t, k) => { status.textContent = t; status.className = "admin-message" + (k ? " " + k : ""); };
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()).slice(0, 10), copy = (x) => JSON.parse(JSON.stringify(x));
  const ERRORS = { POLICY_TABLE_MISSING: "저장할 표가 아직 없습니다. Supabase에서 home-planner.sql을 먼저 실행해 주세요.", POLICY_STORE_NOT_CONFIGURED: "서버에 Supabase 비밀키 설정이 필요합니다.", POLICY_CHANGED: "다른 창에서 먼저 저장한 기준이 있습니다. 새로 불러온 뒤 다시 고쳐 주세요.", UNAUTHORIZED: "다시 로그인해 주세요.", ADMIN_FORBIDDEN: "이 계정은 관리자 권한이 없습니다." };
  let base = null, live = null, draft = null, changes = [];
  const token = async () => { const t = await window.KREI_ADMIN.token(); if (!t) throw new Error("다시 로그인해 주세요."); return t; };
  async function call(action, init) { const r = await fetch("/api/admin?action=" + action, Object.assign({ cache: "no-store" }, init, { headers: Object.assign({ Authorization: "Bearer " + await token() }, init && init.headers) })), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(ERRORS[d.error] || (d.detail ? "저장하지 못했습니다. 확인할 항목: " + d.detail : "요청을 처리하지 못했습니다.")); return d; }
  async function load() {
    say("계산 기준을 불러오고 있습니다.");
    try {
      base = await (await fetch("./planner/policy.json", { cache: "no-store" })).json();
      const d = await fetch("/api/admin?action=planner-policy&t=" + Date.now(), { cache: "no-store" }).then((r) => (r.ok ? r.json() : { policy: null }));
      live = d.policy && d.policy.version > base.version && !E.policyProblem(d.policy, base) ? d.policy : base; draft = copy(live); changes = []; draw(); say("");
      history();
    } catch (e) { say("계산 기준을 불러오지 못했습니다.", "error"); }
  }
  const text = (x) => (typeof x === "number" ? x.toLocaleString("ko-KR") : JSON.stringify(x));
  function editor(rule, added) {
    const plain = typeof rule.value === "number", f = {}, wrap = el("div", { class: "policy-edit" });
    const input = (k, label, attrs, value) => { f[k] = el(attrs.rows ? "textarea" : "input", attrs); f[k].value = value === null || value === undefined ? "" : value; return el("label", {}, label, f[k]); };
    f.status = el("select", {}, el("option", { value: "confirmed" }, "공식 출처로 확인함"), el("option", { value: "needs_check" }, "확인 필요")); f.status.value = rule.status;
    wrap.append(input("value", "기준값" + (rule.unit ? "(" + rule.unit + ")" : ""), plain ? { type: "number", step: "any", min: "0" } : { rows: 6, spellcheck: "false" }, plain ? rule.value : JSON.stringify(rule.value, null, 1)),
      input("effectiveFrom", "시행일", { type: "date" }, added ? today() : rule.effectiveFrom), input("effectiveTo", "종료일(없으면 비움)", { type: "date" }, added ? "" : rule.effectiveTo), el("label", {}, "확인 상태", f.status),
      input("sourceName", "공식 출처", { type: "text", maxlength: 200 }, added ? "" : rule.sourceName), input("sourceUrl", "출처 주소(https)", { type: "url" }, added ? "" : rule.sourceUrl), input("note", "참고 사항", { type: "text", maxlength: 300 }, rule.note),
      el("div", { class: "admin-actions" }, el("button", { type: "button", class: "admin-button", onclick: apply }, "변경안에 넣기"), el("button", { type: "button", class: "admin-button secondary", onclick: () => wrap.remove() }, "취소")));
    function apply() {
      const next = copy(draft), at = draft.rules.indexOf(rule); let value;
      try { value = plain ? (f.value.value === "" ? NaN : Number(f.value.value)) : JSON.parse(f.value.value); } catch (_) { return say("기준값의 형식을 확인해 주세요.", "error"); }
      const row = Object.assign(copy(rule), { value, effectiveFrom: f.effectiveFrom.value, effectiveTo: f.effectiveTo.value || null, status: f.status.value, sourceName: f.sourceName.value.trim(), sourceUrl: f.sourceUrl.value.trim(), note: f.note.value.trim(), checkedAt: today() });
      if (!row.sourceName || !/^https:\/\/\S+$/.test(row.sourceUrl)) return say("공식 출처와 https 주소를 입력해 주세요.", "error");
      if (row.effectiveTo && row.effectiveTo < row.effectiveFrom) return say("종료일이 시행일보다 빠릅니다.", "error");
      if (added) { const old = next.rules[at]; if (row.effectiveFrom > old.effectiveFrom && (!old.effectiveTo || old.effectiveTo >= row.effectiveFrom)) { const d = new Date(row.effectiveFrom + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); old.effectiveTo = d.toISOString().slice(0, 10); } next.rules.splice(at + 1, 0, row); } else next.rules[at] = row;
      const bad = E.policyProblem(next, base); if (bad) return say(bad, "error");
      draft = next; changes.push(rule.name + (added ? ": " + row.effectiveFrom + "부터 새 기준" : " 수정")); draw(); say("변경안에 넣었습니다. 아래에서 저장해야 반영됩니다.");
    }
    return wrap;
  }
  function draw() {
    const rate = el("input", { type: "number", step: "0.01", min: "0", max: "20", id: "policy-rate" }), label = el("input", { type: "text", id: "policy-rate-label", maxlength: 100 }), rname = el("input", { type: "text", maxlength: 200, id: "policy-rate-source" }), rurl = el("input", { type: "url", id: "policy-rate-url" }), a = draft.assumptions.rate;
    rate.value = a.value; label.value = a.label; rname.value = a.sourceName; rurl.value = a.sourceUrl;
    const note = el("input", { type: "text", maxlength: 500, id: "policy-note", placeholder: "예: 2027년 상반기 스트레스 금리 고시 반영" });
    body.replaceChildren(el("p", { class: "admin-note" }, "현재 버전 " + live.version + (live === base ? " (사이트에 실린 기본 기준)" : " (관리자 저장본)") + ", 계산 엔진 " + E.VERSION + ". 저장하면 이전 버전은 이력으로 남고, 이미 만든 리포트의 수치는 바뀌지 않습니다."),
      el("h3", {}, "금리 초기값"), el("div", { class: "policy-edit" }, el("label", {}, "금리(%)", rate), el("label", {}, "설명", label), el("label", {}, "출처", rname), el("label", {}, "출처 주소(https)", rurl), el("div", { class: "admin-actions" }, el("button", { type: "button", class: "admin-button secondary", onclick: () => { const next = copy(draft); if (!label.value.trim() || !rname.value.trim() || !/^https:\/\/\S+$/.test(rurl.value.trim())) return say("설명과 출처를 입력해 주세요.", "error"); Object.assign(next.assumptions.rate, { value: rate.value === "" ? NaN : Number(rate.value), label: label.value.trim(), sourceName: rname.value.trim(), sourceUrl: rurl.value.trim(), checkedAt: today() }); const bad = E.policyProblem(next, base); if (bad) return say(bad, "error"); draft = next; changes.push("금리 초기값 수정"); draw(); say("변경안에 넣었습니다. 아래에서 저장해야 반영됩니다."); } }, "변경안에 넣기"))),
      el("h3", {}, "규제와 세금 기준 " + draft.rules.length + "개"), el("div", { class: "policy-scroll" }, el("table", { class: "policy-table" }, el("thead", {}, el("tr", {}, ["기준", "값", "적용 기간", "출처와 확인일", ""].map((t) => el("th", { scope: "col" }, t)))), el("tbody", {}, draft.rules.map((x) => { const slot = el("td", { colspan: 5 }), line = el("tr", { hidden: true }, slot), open = (added) => { slot.replaceChildren(editor(x, added)); line.hidden = false; slot.querySelector("input,textarea").focus(); }; return [el("tr", {}, el("th", { scope: "row" }, x.name, x.status === "confirmed" ? null : el("small", {}, "확인 필요")), el("td", {}, el("code", {}, text(x.value).slice(0, 80) + (text(x.value).length > 80 ? "…" : "")), x.unit ? " " + x.unit : ""), el("td", {}, x.effectiveFrom + (x.effectiveTo ? " ~ " + x.effectiveTo : " 이후")), el("td", {}, el("a", { href: x.sourceUrl, target: "_blank", rel: "noopener" }, x.sourceName), el("small", {}, x.checkedAt)), el("td", {}, el("button", { type: "button", onclick: () => open(false) }, "수정"), el("button", { type: "button", onclick: () => open(true) }, "새 기간 추가"))), line]; }).flat()))),
      el("h3", {}, "저장"), changes.length ? el("ul", {}, changes.map((c) => el("li", {}, c))) : el("p", {}, "바꾼 내용이 없습니다."), el("div", { class: "policy-edit" }, el("label", {}, "변경 사유", note)), el("div", { class: "admin-actions" }, el("button", { type: "button", class: "admin-button", disabled: !changes.length, onclick: () => save(note.value) }, "새 버전으로 저장"), el("button", { type: "button", class: "admin-button secondary", onclick: load }, "처음부터 다시 불러오기")),
      el("h3", {}, "변경 이력"), el("div", { id: "policy-history" }));
  }
  function nextVersion() { const d = today() > live.version.slice(0, 10) ? today() : live.version.slice(0, 10), n = live.version.slice(0, 10) === d ? Number(live.version.split(".")[1] || 0) + 1 : 1; return d + "." + String(n).padStart(2, "0"); }
  async function save(note) {
    if (!note.trim()) return say("변경 사유를 입력해 주세요.", "error"); if (!window.confirm("계산 기준을 새 버전으로 저장할까요? 모든 이용자의 계산에 적용됩니다.")) return;
    const policy = Object.assign(copy(draft), { version: nextVersion() }), bad = E.policyProblem(policy, base); if (bad) return say(bad, "error"); say("저장하고 있습니다.");
    try { const d = await call("planner-policy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ policy, note, baseVersion: live.version }) }); live = policy; draft = copy(policy); changes = []; draw(); history(); say(d.version + " 버전을 저장했습니다. 이용자 화면에는 1분 안에 반영됩니다.", "success"); } catch (e) { say(e.message, "error"); }
  }
  async function history() {
    const h = document.getElementById("policy-history"); if (!h) return;
    try { const d = await call("planner-policy-history"); h.replaceChildren(d.history.length ? el("ul", {}, d.history.map((x) => el("li", {}, x.version + ", " + new Date(x.created_at).toLocaleString("ko-KR") + ": " + x.note))) : el("p", {}, "관리자가 저장한 버전이 없습니다. 사이트의 기본 기준을 쓰고 있습니다.")); } catch (e) { h.replaceChildren(el("p", {}, e.message)); }
  }
  window.KREI_POLICY_ADMIN = { load };
})();
