/* 관리자: KREI 저널 원고 작성, 검수, 게시 요청. 초안은 DB에만 저장되고 권한은 서버가 다시 확인한다. */
(() => {
  "use strict";
  const box = document.getElementById("journal-admin"); if (!box) return;
  const SITE = "https://kreinstitute.github.io/journal/";
  const SECTIONS = { publisher: "발행인의 글", national: "전국 아파트 매매 동향", regional: "이달의 지역분석", news: "주요 부동산 뉴스", policy: "정책과 제도", history: "부동산과 역사", life: "생활과 관점", reference: "자료와 방법론" };
  const STAGES = { DRAFT: "작성 중", REVIEW: "검수 중", APPROVED: "승인" };
  const ERRORS = { JOURNAL_TABLE_MISSING: "원고를 저장할 표가 아직 없습니다. Supabase에서 journal.sql을 먼저 실행해 주세요.", JOURNAL_STORE_NOT_CONFIGURED: "서버에 Supabase 비밀키 설정이 필요합니다.", UNAUTHORIZED: "다시 로그인해 주세요.", ADMIN_FORBIDDEN: "이 계정은 관리자 권한이 없습니다.",
    DRAFT_CHANGED: "다른 창에서 먼저 저장한 판이 있습니다. 내용을 파일로 내려받아 둔 뒤 다시 열어 주세요.", DRAFT_INCOMPLETE: "아직 채워야 할 항목이 있어 저장하지 않았습니다. 작성 중 상태로는 저장할 수 있습니다.", DRAFT_NOT_APPROVED: "승인한 판만 보낼 수 있습니다.", DRAFT_TOO_LARGE: "원고가 저장 한도보다 큽니다.",
    ISSUE_TOO_LARGE_TO_SEND: "원고가 GitHub로 보낼 수 있는 크기를 넘습니다. 파일로 내려받아 올려 주세요.", ADMIN_DISPATCH_NOT_CONFIGURED: "서버에 GitHub 토큰이 없어 보낼 수 없습니다. 파일로 내려받아 올려 주세요.", WORKFLOW_DISPATCH_FAILED: "GitHub가 요청을 받지 않았습니다. 토큰 권한과 저장소의 워크플로를 확인해 주세요." };
  const el = (tag, attrs, ...kids) => { const n = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, x]) => { if (x === undefined || x === null || x === false) return; if (k.startsWith("on")) n.addEventListener(k.slice(2), x); else n.setAttribute(k, x === true ? "" : x); }); kids.flat().forEach((c) => { if (c !== null && c !== undefined && c !== false) n.append(c); }); return n; };
  const status = el("p", { class: "admin-message", role: "status" }), view = el("div", {}); box.append(view, status);
  const say = (t, k) => { status.textContent = t; status.className = "admin-message" + (k ? " " + k : ""); };
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const button = (label, onclick, secondary) => el("button", { type: "button", class: "admin-button" + (secondary ? " secondary" : ""), onclick }, label);
  let doc = null, version = 0, stage = "DRAFT", todo = [], dirty = false, busy = false;

  async function call(action, body) {
    const token = await window.KREI_ADMIN.token(); if (!token) throw new Error(ERRORS.UNAUTHORIZED);
    const r = await fetch("/api/admin?action=" + action, { cache: "no-store", method: body ? "POST" : "GET", headers: Object.assign({ Authorization: "Bearer " + token }, body && { "Content-Type": "application/json" }), body: body && JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(ERRORS[d.error] || (d.detail ? d.detail : "요청을 처리하지 못했습니다.")), { todo: d.todo });
    return d;
  }
  // 한 번에 한 작업만 하고, 실패하면 화면의 내용을 그대로 둔다.
  async function run(text, work) { if (busy) return; busy = true; say(text); try { await work(); } catch (e) { if (e.todo) { todo = e.todo; drawTodo(); } say(e.message || "요청을 처리하지 못했습니다.", "error"); } finally { busy = false; } }
  const leaveOk = () => !dirty || window.confirm("저장하지 않은 내용이 있습니다. 버리고 나갈까요?");
  window.addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });
  const touch = () => { dirty = true; const n = document.getElementById("journal-dirty"); if (n) n.textContent = "저장하지 않은 내용 있음"; };
  const site = async (path) => { const r = await fetch(SITE + path, { cache: "no-store" }); if (r.status === 404) return null; if (!r.ok) throw new Error("사이트에서 자료를 불러오지 못했습니다."); return r.json(); };

  /* ── 목록 ── */
  async function list() {
    if (!leaveOk()) return; doc = null; dirty = false; say("원고 목록을 불러오고 있습니다.");
    const month = el("input", { type: "month", "aria-label": "발행월", value: nextMonth() });
    const start = el("div", { class: "policy-edit" }, el("label", {}, "발행월", month), el("div", { class: "admin-actions" }, button("새 호 만들기", () => create(month.value)), button("사이트에 실린 호 불러오기", () => fromSite(month.value), true)));
    let drafts = [];
    try { drafts = (await call("journal-list")).drafts; say(""); } catch (e) { say(e.message, "error"); }
    const seen = new Set(), rows = drafts.filter((d) => !seen.has(d.issue) && seen.add(d.issue));
    view.replaceChildren(el("h3", {}, "원고 시작"), start, el("h3", {}, "저장한 원고"), rows.length ? el("div", { class: "policy-scroll" }, el("table", { class: "policy-table" }, el("thead", {}, el("tr", {}, ["호", "제목", "상태", "마지막 저장", ""].map((t) => el("th", { scope: "col" }, t)))),
      el("tbody", {}, rows.map((d) => el("tr", {}, el("td", {}, d.issue), el("td", {}, d.title || "(제목 없음)"), el("td", {}, STAGES[d.stage]), el("td", {}, new Date(d.created_at).toLocaleString("ko-KR"), el("small", {}, d.version + "판" + (d.note ? ", " + d.note : ""))), el("td", {}, el("button", { type: "button", onclick: () => open(d.issue) }, "열기"))))))) : el("p", {}, "저장한 원고가 없습니다."));
  }
  function nextMonth() { const [y, m] = today().split("-").map(Number); return m === 12 ? y + 1 + "-01" : y + "-" + String(m + 1).padStart(2, "0"); }
  const load = (content, v, s, list_) => { doc = content; version = v; stage = s; todo = list_ || []; dirty = false; draw(); };
  const open = (issue, v) => run("원고를 불러오고 있습니다.", async () => { if (!leaveOk()) return say(""); const d = await call("journal-draft&issue=" + issue + (v ? "&version=" + v : "")); load(d.draft.content, d.draft.version, d.draft.stage, d.todo); say(""); });
  async function saved(issue) { const d = (await call("journal-list")).drafts.find((x) => x.issue === issue); return d ? d.version : 0; }
  const valid = (m) => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return true; say("발행월을 골라 주세요.", "error"); return false; };
  const create = (month) => valid(month) && run("월간 수치를 불러오고 있습니다.", async () => {
    if (await saved(month)) throw new Error("이미 저장한 " + month + "호 원고가 있습니다. 목록에서 열어 주세요.");
    const [review, index] = await Promise.all([site("data/monthly-review/" + month + ".json"), site("data/journal-index.json")]);
    const last = index && index.articles.map((a) => a.issue).sort().pop(), previous = last ? await site("issues/" + last + "/issue.json") : null;
    const base = review ? review.base_month.slice(0, 4) + "년 " + Number(review.base_month.slice(4)) + "월" : "";
    load({ issue: { schema: 1, issue: month, edition: "", edition_label: "정기호", edition_label_en: "Monthly issue", status: "REVIEW", published_at: "", as_of: today(), title: "", title_lines: [], title_en: "", summary: "", summary_en: "", cover_story: "", key_figures: [], preface: "",
      disclaimer: previous ? previous.disclaimer.split("\n\n").filter((p) => !p.startsWith("편집 기준일")).join("\n\n") : "", articles: [], charts: review ? review.charts : {} }, sources: review ? review.sources.map((s) => ({ publisher: s.organization, title: s.title, url: s.url, published_at: "", reference_period: base, collected_at: review.generated_at })) : [], metrics: review ? review.metrics : {} }, 0, "DRAFT");
    touch(); say(review ? base + " 기준 월간 수치와 그래프를 넣었습니다." + (review.missing.length ? " 자료가 없는 항목: " + review.missing.join(", ") : "") : "이 호의 월간 수치가 아직 없어 빈 원고로 시작합니다.");
  });
  const fromSite = (month) => valid(month) && run("사이트에서 불러오고 있습니다.", async () => {
    const [issue, sources, metrics] = await Promise.all(["issue.json", "sources.json", "data/metrics.json"].map((f) => site("issues/" + month + "/" + f)));
    if (!issue || !sources || !metrics || issue.legacy_page) throw new Error("사이트에 고칠 수 있는 " + month + "호가 없습니다.");
    const v = await saved(month); if (v && !window.confirm("저장한 원고가 있습니다. 사이트에 실린 내용으로 새 판을 시작할까요? 저장한 판은 그대로 남습니다.")) return say("");
    load({ issue, sources: sources.sources, metrics }, v, "DRAFT"); touch(); say("사이트에 실린 내용을 불러왔습니다. 저장해야 원고로 남습니다.");
  });

  /* ── 입력란 ── */
  const labelled = (label, input, wide) => el("label", { class: wide ? "wide" : null }, label, input);
  function field(target, key, label, o = {}) {
    const n = el(o.rows ? "textarea" : "input", { rows: o.rows, type: o.rows ? null : o.type || "text", placeholder: o.placeholder }); n.value = o.get ? o.get(target[key]) : target[key] || "";
    n.addEventListener("input", () => { const x = o.set ? o.set(n.value) : n.value; if (x === undefined) { n.setCustomValidity("형식을 확인해 주세요."); n.setAttribute("aria-invalid", "true"); return; } n.setCustomValidity(""); n.removeAttribute("aria-invalid"); target[key] = x; touch(); if (o.then) o.then(); }); return labelled(label, n, o.rows || o.wide);
  }
  const words = { get: (x) => (x || []).join(", "), set: (t) => t.split(",").map((x) => x.trim()).filter(Boolean) };
  const numbers = { get: (x) => (x || []).join(", "), set: (t) => { const a = t.split(",").map((x) => x.trim()).filter(Boolean); return a.every((x) => /^\d{1,3}$/.test(x)) ? a.map(Number) : undefined; } };
  const lines = { get: (x) => (x || []).join("\n"), set: (t) => t.split("\n").map((x) => x.trim()).filter(Boolean) };
  const figures = { get: (x) => (x || []).map((f) => [f.value, f.label, f.basis].join(" | ")).join("\n"), set: (t) => t.split("\n").filter((x) => x.trim()).map((x) => { const p = x.split("|").map((y) => y.trim()); return { value: p[0] || "", label: p[1] || "", basis: p.slice(2).join(" | ") }; }) };
  const object = { get: (x) => JSON.stringify(x || {}, null, 1), set: (t) => { try { const x = JSON.parse(t); return x && typeof x === "object" && !Array.isArray(x) ? x : undefined; } catch (_) { return undefined; } } };
  const select = (options, value, onchange) => { const n = el("select", {}, Object.entries(options).map(([k, t]) => el("option", { value: k }, t))); n.value = value; n.addEventListener("change", () => { onchange(n.value); touch(); }); return n; };

  /* ── 편집 화면 ── */
  function draw() {
    const i = doc.issue, cover = () => Object.assign({ "": "고르지 않음" }, Object.fromEntries(i.articles.map((a) => [a.slug, a.title || a.slug])));
    const articles = el("div", { id: "journal-articles" }), sources = el("div", {}), todoBox = el("div", { id: "journal-todo" });
    view.replaceChildren(el("div", { class: "admin-top" }, el("h3", {}, i.issue + "호 원고"), button("목록으로", list, true)),
      el("p", {}, STAGES[stage] + (version ? ", " + version + "판. " : ", 아직 저장하지 않음. "), el("strong", { id: "journal-dirty" }, dirty ? "저장하지 않은 내용 있음" : "")),
      el("details", { open: !i.title }, el("summary", {}, "호 정보"), el("div", { class: "policy-edit" }, field(i, "edition", "권호", { placeholder: "예: VOL.02" }), field(i, "as_of", "자료 기준일", { type: "date" }), field(i, "edition_label", "호 구분"), field(i, "edition_label_en", "호 구분(영문)"),
        field(i, "title", "호 제목", { wide: true }), field(i, "title_en", "호 제목(영문)", { wide: true }), field(i, "title_lines", "표지 제목(줄마다 한 줄씩)", Object.assign({ rows: 2 }, lines)), field(i, "summary", "호 요약", { rows: 3 }), field(i, "summary_en", "호 요약(영문)", { rows: 3 }),
        labelled("표지 글", select(cover(), i.cover_story || "", (x) => { i.cover_story = x; })), field(i, "key_figures", "주요 수치(한 줄에 하나씩: 값 | 이름 | 기준)", Object.assign({ rows: 4 }, figures)), field(i, "preface", "일러두기", { rows: 5 }), field(i, "disclaimer", "면책 안내", { rows: 6 }))),
      el("h3", {}, "글 " + i.articles.length + "편"), articles, el("div", { class: "admin-actions" }, button("글 추가", () => { let n = i.articles.length + 1; while (i.articles.some((a) => a.slug === "article-" + n)) n += 1; i.articles.push({ slug: "article-" + n, section: "national", title: "", dek: "", title_en: "", summary: "", regions: [], keywords: [], sources: [], body: "" }); touch(); draw(); const d = document.querySelectorAll("#journal-articles details"); d[d.length - 1].open = true; d[d.length - 1].scrollIntoView({ block: "center" }); }, true)),
      el("details", {}, el("summary", {}, "출처 " + doc.sources.length + "개"), sources, el("div", { class: "admin-actions" }, button("출처 추가", () => { doc.sources.push({ publisher: "", title: "", url: "", published_at: "", reference_period: "", collected_at: today() }); touch(); drawSources(sources); }, true))),
      el("details", {}, el("summary", {}, "그래프와 수치(JSON)"), el("p", {}, "본문에 [[CHART:이름]]을 한 줄로 넣으면 그래프가 들어갑니다. 쓸 수 있는 이름: " + (Object.keys(i.charts).join(", ") || "없음")), el("div", { class: "policy-edit" }, field(i, "charts", "그래프 정의", Object.assign({ rows: 10 }, object)), field(doc, "metrics", "수치", Object.assign({ rows: 10 }, object)))),
      el("h3", {}, "저장과 게시"), todoBox, saveBox());
    i.articles.forEach((a, n) => articles.append(article(a, n))); drawSources(sources); drawTodo();
  }
  function article(a, n) {
    const i = doc.issue, title = el("summary", {}), extra = el("div", { class: "policy-edit" }), preview = el("div", { class: "journal-preview", hidden: true });
    const name = () => { title.textContent = SECTIONS[a.section] + ": " + (a.title || "(제목 없음)"); };
    const move = (step) => { const to = n + step; if (to < 0 || to >= i.articles.length) return; i.articles.splice(to, 0, i.articles.splice(n, 1)[0]); touch(); draw(); };
    const facts = () => { extra.replaceChildren(); const add = (key, rows) => { a[key] = a[key] || {}; extra.append(...rows.map(([k, label, o]) => field(a[key], k, label, o))); };
      if (a.section === "news") add("news", [["publisher", "보도 매체"], ["reported_at", "보도일", { type: "date" }], ["comment", "연구회 논평", { rows: 4 }]]);
      if (a.section === "policy") add("policy", [["announced", "발표일"], ["effective", "시행일"], ["status", "확정 여부", { placeholder: "예: 시행 예정" }], ["scope", "적용 범위", { rows: 2 }], ["pending", "아직 확정되지 않은 내용", { rows: 2 }], ["as_of", "확인 기준일", { type: "date" }]]); };
    const show = button("미리보기", () => { preview.hidden = !preview.hidden; show.textContent = preview.hidden ? "미리보기" : "미리보기 닫기"; if (!preview.hidden) preview.replaceChildren(el("h4", {}, a.title), el("p", {}, a.dek), ...render(a.body)); }, true);
    name(); facts();
    const slug = field(a, "slug", "글 주소(영문)", { set: (t) => { if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t) || t === "index" || i.articles.some((x) => x !== a && x.slug === t)) return undefined; if (i.cover_story === a.slug) i.cover_story = t; return t; } });
    return el("details", {}, title, el("div", { class: "policy-edit" }, labelled("섹션", select(SECTIONS, a.section, (x) => { a.section = x; name(); facts(); })), slug, field(a, "title", "제목", { wide: true, then: name }), field(a, "dek", "부제", { wide: true }), field(a, "title_en", "영문 제목", { wide: true }), field(a, "summary", "요약", { rows: 3 })), extra,
      el("div", { class: "policy-edit" }, field(a, "body", "본문", { rows: 16 }), field(a, "sources", "출처 번호", Object.assign({ placeholder: "예: 1, 4" }, numbers)), field(a, "regions", "지역", words), field(a, "keywords", "핵심어", words), field(a, "quote", "강조할 인용문(본문에 있는 문장)", { wide: true, set: (t) => t.trim() })), preview,
      el("div", { class: "admin-actions" }, show, n > 0 && button("위로", () => move(-1), true), n < i.articles.length - 1 && button("아래로", () => move(1), true), button("이 글 빼기", () => { if (window.confirm("「" + (a.title || a.slug) + "」을 이 원고에서 뺄까요? 저장한 이전 판에는 남아 있습니다.")) { i.articles.splice(n, 1); if (i.cover_story === a.slug) i.cover_story = ""; touch(); draw(); } }, true)));
  }
  function drawSources(target) {
    // 글이 번호로 출처를 가리키므로 중간의 출처는 빼지 않는다. 쓰지 않는 마지막 출처만 뺄 수 있다.
    const last = doc.sources.length, used = doc.issue.articles.some((a) => a.sources.includes(last));
    target.replaceChildren(...doc.sources.map((s, n) => el("fieldset", { class: "policy-edit" }, el("legend", {}, n + 1 + "번"), field(s, "publisher", "기관"), field(s, "title", "자료명"), field(s, "url", "주소(https)", { type: "url" }), field(s, "reference_period", "기준 기간"), field(s, "published_at", "발표일(없으면 비움)", { type: "date" }), field(s, "collected_at", "확인일", { type: "date" }),
      n + 1 === last && !used && el("div", { class: "admin-actions" }, button("이 출처 빼기", () => { doc.sources.pop(); touch(); drawSources(target); }, true)))));
  }
  function drawTodo() { const n = document.getElementById("journal-todo"); if (n) n.replaceChildren(todo.length ? el("details", { open: todo.length < 12 }, el("summary", {}, "검수 전에 채울 항목 " + todo.length + "개"), el("ul", {}, todo.map((t) => el("li", {}, t)))) : el("p", {}, version && !dirty ? "채워야 할 항목이 없습니다." : "저장하면 빠진 항목을 확인합니다.")); }
  function saveBox() {
    const note = el("input", { type: "text", maxlength: 500, placeholder: "예: 지역분석 수치 고침" }), sendable = stage === "APPROVED" && version > 0;
    return el("div", {}, el("div", { class: "policy-edit" }, labelled("저장 메모", note, true)), el("div", { class: "admin-actions" }, button("작성 중으로 저장", () => save("DRAFT", note.value)), button("검수 요청으로 저장", () => save("REVIEW", note.value), true), button("승인으로 저장", () => save("APPROVED", note.value), true), button("파일로 내려받기", download, true)),
      el("p", { class: "admin-note" }, "승인한 판을 보내면 GitHub가 웹 페이지와 PDF를 만들어 PR로 올립니다. 그 PR을 확인하고 병합해야 사이트에 실립니다."), el("div", { class: "admin-actions" }, sendable ? [button("편집 검토본으로 보내기", () => send("REVIEW"), true), button("정식 발행본으로 보내기", () => send("PUBLISHED"))] : el("p", {}, "승인으로 저장하면 보낼 수 있습니다.")));
  }
  function save(next, note) {
    const wrong = view.querySelector("[aria-invalid]"); if (wrong) { for (let d = wrong.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; wrong.focus(); return say("형식이 맞지 않는 입력란이 있습니다.", "error"); }
    if (next === "APPROVED" && !window.confirm("수치와 출처를 모두 확인했습니까? 이 판을 승인으로 저장합니다.")) return;
    run("저장하고 있습니다.", async () => { const d = await call("journal-save", { content: doc, stage: next, note, baseVersion: version }); load(doc, d.version, next, d.todo); say(d.version + "판으로 저장했습니다.", "success"); });
  }
  function send(mode) {
    if (dirty) return say("저장하지 않은 내용이 있습니다. 승인으로 다시 저장한 뒤 보내 주세요.", "error");
    if (!window.confirm(doc.issue.issue + "호 " + version + "판을 " + (mode === "REVIEW" ? "편집 검토본" : "정식 발행본") + "으로 보낼까요? 이 원고는 공개 저장소에 올라가 누구나 볼 수 있게 됩니다.")) return;
    run("GitHub로 보내고 있습니다.", async () => { await call("journal-send", { issue: doc.issue.issue, version, mode }); say("요청을 접수했습니다. 몇 분 뒤 GitHub의 PR 목록에서 확인해 주세요.", "success"); });
  }
  function download() { const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" })), download: "krei-journal-" + doc.issue.issue + ".json" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

  /* ── 미리보기. 글자로만 넣으므로 본문의 태그는 실행되지 않는다. ── */
  const inline = (text) => text.split(/(\*\*[^*]+\*\*)/).map((t) => (/^\*\*[^*]+\*\*$/.test(t) ? el("strong", {}, t.slice(2, -2)) : t));
  function render(body) {
    const out = [], rows = body.split("\n");
    for (let n = 0; n < rows.length; n += 1) {
      const line = rows[n].trim(), chart = line.match(/^\[\[CHART:([A-Z]+)\]\]$/); if (!line) continue;
      if (chart) { const c = doc.issue.charts[chart[1]]; out.push(el("p", { class: "admin-note" }, c ? "그래프: " + c.title + " (" + c.basis + ")" : "정의되지 않은 그래프: " + chart[1])); }
      else if (line.startsWith("### ")) out.push(el("h4", {}, inline(line.slice(4))));
      else if (line.startsWith("|")) { const t = []; while (n < rows.length && rows[n].trim().startsWith("|")) t.push(rows[n++].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())); n -= 1; out.push(el("div", { class: "policy-scroll" }, el("table", { class: "policy-table" }, el("thead", {}, el("tr", {}, t[0].map((c) => el("th", {}, inline(c))))), el("tbody", {}, t.slice(2).map((r) => el("tr", {}, r.map((c) => el("td", {}, inline(c))))))))); }
      else if (/^(- |\d+\. )/.test(line)) { const tag = line.startsWith("- ") ? "ul" : "ol", mark = tag === "ul" ? /^- / : /^\d+\. /, items = []; while (n < rows.length && mark.test(rows[n].trim())) items.push(el("li", {}, inline(rows[n++].trim().replace(mark, "")))); n -= 1; out.push(el(tag, {}, items)); }
      else out.push(el("p", {}, inline(line)));
    }
    return out;
  }
  window.KREI_JOURNAL_ADMIN = { load: list };
})();
