(() => {
  "use strict";

  const PROFILE_FIELD_IDS = [
    "p-household", "p-children", "p-first", "p-income", "p-assets",
    "f-price", "f-contract", "f-interim", "f-balance", "f-options", "f-cash",
    "f-loan", "f-rate", "f-years",
    "s-date", "s-birth", "s-married", "s-history", "s-free-date", "s-housefree",
    "s-dependents", "s-account-date", "s-spouse-account-date", "s-nationality", "s-region",
    "s-residence-years", "s-head", "s-deposit", "s-won"
  ];

  const byId = (id) => document.getElementById(id);
  const authForms = byId("member-auth-forms");
  const accountPanel = byId("member-account-panel");
  const loginBox = byId("mypage-login");
  let renderedUser;
  const resetCompleteForm = byId("member-password-update-form");
  // Read before the auth library removes the recovery details from the address.
  let recovering = /type=recovery/.test(window.location.hash || "");
  const message = byId("member-message");
  const saveButton = byId("save-member-data");
  const loadButton = byId("load-member-data");
  const deleteDataButton = byId("delete-member-data");
  const dataStatus = byId("member-data-status");
  const isEnglish = document.documentElement.lang === "en";
  const DRAFT_KEY = "krei-profile-draft";
  const PROFILE_URL = window.location.pathname.replace(/[^/]*$/, "") + "index.html#my-profile";
  let savedNotices = [];
  const localize = (value) => window.KREI_I18N?.translateText ? window.KREI_I18N.translateText(String(value)) : String(value);

  // Shared by the main insight page, the sign-in page (member.html) and My Page (mypage.html).
  // Initialize before the main-page early-return branch uses these bindings.
  let client = null;
  let currentUser = null;
  let currentTier = "associate";
  let lawdCodesPromise = null;
  // Whose saved information this page already shows (or knows to be missing).
  let syncedUser = null;

  if (!authForms && !accountPanel) {
    // Main insight page: keep signup/login on member.html while preserving
    // authenticated profile save/load actions on the profile form.
    const loginLink = byId("member-login-link");
    // Keep what was typed so signing in does not wipe the form (this tab only).
    const keepDraft = () => {
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(collectProfile())); } catch (_) {}
    };
    const openMemberPage = (where) => {
      keepDraft();
      window.location.href = "./member.html?next=" + encodeURIComponent(typeof where === "string" ? PROFILE_URL.replace("#my-profile", where) : PROFILE_URL);
    };
    if (loginLink) loginLink.addEventListener("click", (event) => { event.preventDefault(); openMemberPage(); });
    restoreDraft();
    window.KREI_SAVED_NOTICES = { has: (ref) => savedNotices.some((item) => item.ref === ref), toggle: toggleNotice, signedIn: () => Boolean(currentUser), signIn: openMemberPage };
    const showSession = () => {
      if (loginLink) loginLink.hidden = Boolean(currentUser);
      loadSavedNotices();
      if (currentUser) loadProfile(true);
    };
    if (loadButton) {
      loadButton.disabled = false;
      loadButton.addEventListener("click", () => currentUser ? loadProfile(false) : openMemberPage());
    }
    if (saveButton) {
      saveButton.addEventListener("click", () => currentUser ? saveProfile() : openMemberPage());
    }
    if (deleteDataButton) deleteDataButton.addEventListener("click", deleteProfile);
    keepProfileInView();

    (async () => {
      try {
        const configResponse = await fetch("/api/member-config", { cache: "no-store" });
        if (!configResponse.ok) throw new Error("회원 설정을 확인하지 못했습니다.");
        const config = await configResponse.json();
        if (!config.enabled || !window.supabase?.createClient) {
          if (saveButton) saveButton.disabled = true;
          if (loadButton) loadButton.disabled = false;
          setDataStatus(config.enabled ? "인증 모듈을 불러오지 못했습니다." : "회원 저장 기능 준비 중 · 준회원 가입 페이지에서 이용 가능 여부를 확인하세요.", "error");
          return;
        }
        client = window.supabase.createClient(config.url, config.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        currentUser = data.session?.user || null;
        setDataButtonsEnabled(Boolean(currentUser));
        if (loadButton && !currentUser) loadButton.disabled = false;
        setDataStatus(currentUser
          ? "로그인 완료 · 저장된 정보 불러오기 또는 내 정보 저장을 이용하세요."
          : "저장된 정보를 불러오려면 준회원 로그인이 필요합니다. ‘저장된 정보 불러오기’를 눌러주세요.");
        showSession();
        client.auth.onAuthStateChange((_event, session) => {
          const before = currentUser?.id;
          currentUser = session?.user || null;
          if (before === currentUser?.id) return;
          setTimeout(showSession, 0);
          setDataButtonsEnabled(Boolean(currentUser));
          if (!currentUser && loadButton) loadButton.disabled = false;
          setDataStatus(currentUser
            ? "로그인 완료 · 저장된 정보 불러오기 또는 내 정보 저장을 이용하세요."
            : "저장된 정보를 불러오려면 준회원 로그인이 필요합니다. ‘저장된 정보 불러오기’를 눌러주세요.");
        });
      } catch (error) {
        console.error("KREI profile action initialization failed:", error);
        if (saveButton) saveButton.disabled = true;
        if (loadButton) loadButton.disabled = false;
        setDataStatus("회원 기능을 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.", "error");
      }
    })();
    return;
  }

  // The notice list above loads after the page has jumped to #my-profile and can push it out of view.
  function keepProfileInView() {
    const section = byId("my-profile"), above = byId("notices");
    if (window.location.hash !== "#my-profile" || !section || !above || !window.ResizeObserver) return;
    const observer = new ResizeObserver(() => section.scrollIntoView({ block: "start", behavior: "instant" }));
    const stop = () => observer.disconnect();
    observer.observe(above);
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((type) => window.addEventListener(type, stop, { once: true, passive: true }));
    setTimeout(stop, 10000);
  }

  function restoreDraft() {
    try {
      const draft = sessionStorage.getItem(DRAFT_KEY);
      sessionStorage.removeItem(DRAFT_KEY);
      if (draft) applyProfile(JSON.parse(draft));
    } catch (_) {}
  }

  function isoDate(value) {
    const text = String(value || "").trim().replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  }

  function savedListError(error) {
    if (/WATCHLIST_LIMIT/.test(error?.message || "")) return isEnglish ? "You can save up to 100 items. Remove some and try again." : "관심목록은 100건까지 저장할 수 있습니다. 쓰지 않는 항목을 지워 주세요.";
    if (["42P01", "42703", "PGRST204", "PGRST205"].includes(error?.code)) return isEnglish ? "Saving to your watchlist is not available yet." : "관심목록 저장 기능을 준비하고 있습니다.";
    return isEnglish ? "This could not be completed. Please try again shortly." : "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  }

  function noticeCard(item, onRemove) {
    const card = document.createElement("article");
    card.className = "watchlist-item";
    const title = document.createElement("strong");
    const link = document.createElement("a");
    link.href = "./index.html?notice=" + encodeURIComponent(item.ref) + "#notices";
    link.textContent = item.name;
    title.append(link);
    const place = document.createElement("span");
    place.textContent = [item.region, item.address].filter(Boolean).join(" · ");
    const period = document.createElement("span");
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    const state = !item.ends_on ? "" : item.ends_on < today ? (isEnglish ? "Closed" : "접수 마감") : item.starts_on && item.starts_on > today ? (isEnglish ? "Upcoming" : "접수 예정") : (isEnglish ? "Open" : "접수 중");
    period.textContent = (isEnglish ? "Applications: " : "청약접수 ") + (item.starts_on || (isEnglish ? "see notice" : "공고문 확인 필요")) + (item.ends_on ? " ~ " + item.ends_on : "") + (state ? " · " + state : "");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "watchlist-remove";
    remove.textContent = isEnglish ? "Remove" : "삭제";
    remove.addEventListener("click", onRemove);
    card.append(title, place, period, remove);
    return card;
  }

  // Main page only: saved notices under the profile storage bar.
  async function loadSavedNotices() {
    const box = byId("saved-notices");
    const list = byId("saved-notice-list");
    const user = currentUser?.id;
    let text = "";
    let rows = [];
    if (client && user) {
      try {
        const { data, error } = await client.from("member_watchlist")
          .select("id,name,region,address,ref,starts_on,ends_on")
          .eq("item_type", "notice").order("created_at", { ascending: false });
        if (error) throw error;
        rows = data || [];
        if (!rows.length) text = isEnglish ? "No saved notices yet. Open a notice and choose Save Notice." : "저장한 공고가 없습니다. 공고 상세에서 ‘관심 공고 저장’을 눌러 보세요.";
      } catch (error) {
        text = savedListError(error);
      }
    }
    if (user !== currentUser?.id) return;
    savedNotices = rows;
    if (box && list) {
      box.hidden = !user;
      list.replaceChildren(...rows.map((item) => noticeCard(item, () => toggleNotice({ ref: item.ref }))));
      byId("saved-notice-status").textContent = text;
    }
    document.dispatchEvent(new Event("krei:saved-notices"));
  }

  // Returns a message for the caller to show.
  async function toggleNotice(notice) {
    if (!client || !currentUser) return isEnglish ? "Please sign in first." : "먼저 로그인해 주세요.";
    const saved = savedNotices.find((item) => item.ref === notice.ref);
    try {
      const table = client.from("member_watchlist");
      const { error } = await (saved ? table.delete().eq("id", saved.id) : table.insert({
        user_id: currentUser.id, item_type: "notice", ref: notice.ref,
        name: String(notice.name || "").trim().slice(0, 100), region: String(notice.region || "").trim().slice(0, 100),
        address: String(notice.address || "").trim().slice(0, 200) || null,
        starts_on: isoDate(notice.start), ends_on: isoDate(notice.end)
      }));
      if (error && error.code !== "23505") throw error;
      await loadSavedNotices();
      return saved ? (isEnglish ? "Removed from saved notices." : "관심 공고에서 지웠습니다.") : (isEnglish ? "Saved. You can find it on My Page." : "관심 공고에 저장했습니다. ‘내 청약정보’와 마이페이지에서 볼 수 있습니다.");
    } catch (error) {
      const text = savedListError(error);
      if (byId("saved-notice-status")) byId("saved-notice-status").textContent = text;
      return text;
    }
  }

  function setMessage(text, kind = "") {
    message.textContent = localize(text);
    message.className = "member-message" + (kind ? " " + kind : "");
  }

  function setDataStatus(text, kind = "") {
    if (!dataStatus) return; // the member page has no profile form
    dataStatus.textContent = localize(text);
    dataStatus.dataset.kind = kind;
  }

  function setBusy(form, busy) {
    const submit = form.querySelector('button[type="submit"]');
    if (submit) {
      submit.disabled = busy;
      submit.textContent = busy ? localize("처리 중...") : localize(submit.dataset.defaultText);
    }
  }

  document.querySelectorAll("#member-signup-form button[type=submit],#member-login-form button[type=submit],#member-password-update-form button[type=submit]").forEach((button) => {
    button.dataset.defaultText = button.textContent;
  });

  function setDataButtonsEnabled(enabled) {
    if (saveButton) saveButton.disabled = !enabled;
    if (loadButton) loadButton.disabled = !enabled;
    // The member page shows its button only once saved information is found.
    if (deleteDataButton && !(enabled && accountPanel)) deleteDataButton.hidden = !enabled;
  }
  
  function safeNextUrl() {
    const candidate = new URLSearchParams(window.location.search).get("next");
    if (!candidate || candidate.startsWith("//")) return null;
    try {
      const target = new URL(candidate, window.location.origin);
      if (target.origin !== window.location.origin) return null;
      if (target.pathname === window.location.pathname) return null;
      return target.href;
    } catch (_) {
      return null;
    }
  }

  async function signInWithProvider(provider) {
    if (!client) return setMessage("회원 인증 연결을 확인하고 있습니다. 잠시 후 다시 시도해 주세요.", "error");
    const button = document.querySelector('[data-provider="' + provider + '"]');
    if (button) button.disabled = true;
    setMessage("소셜 로그인 페이지로 이동합니다.");
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: provider === "naver" ? "custom:naver" : provider,
        options: {
          redirectTo: window.location.origin + window.location.pathname + window.location.search
        }
      });
      if (error) throw error;
    } catch (error) {
      console.error("KREI social sign-in failed:", provider, error);
      setMessage("소셜 로그인을 시작하지 못했습니다. 공급자 설정과 Redirect URL을 확인해 주세요.", "error");
      if (button) button.disabled = false;
    }
  }

  function configureSocialButtons(config) {
    const wrap = byId("member-social-login");
    if (!wrap) return;
    const providers = {
      google: config.googleEnabled === true,
      naver: config.naverEnabled === true,
      kakao: config.kakaoEnabled === true
    };
    Object.entries(providers).forEach(([provider, enabled]) => {
      const button = wrap.querySelector('[data-provider="' + provider + '"]');
      if (button) {
        button.hidden = !enabled;
        button.addEventListener("click", () => signInWithProvider(provider));
      }
    });
    wrap.dataset.available = Object.values(providers).some(Boolean) ? "true" : "false";
    wrap.hidden = wrap.dataset.available !== "true" || Boolean(currentUser);
  }

  async function refreshTier() {
    if (!client || !currentUser) return;
    const { data, error } = await client
      .from("member_entitlements")
      .select("membership_tier")
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (error) {
      currentTier = "associate";
      byId("member-account-tier").textContent = isEnglish ? "Associate Member" : "준회원";
      return;
    }

    currentTier = data?.membership_tier === "regular" ? "regular" : "associate";
    byId("member-account-tier").textContent = currentTier === "regular" ? (isEnglish ? "Full Member" : "정회원") : (isEnglish ? "Associate Member" : "준회원");
  }

  function setCount(id, count) {
    const element = byId(id);
    if (element) element.textContent = count === null ? "–" : isEnglish ? String(count) : count + "건";
  }

  function emptyText(text) {
    return appendWatchlistText(document.createElement("div"), "p", "watchlist-empty", text);
  }

  function dayText(value) {
    return value ? new Date(value).toLocaleDateString(isEnglish ? "en-US" : "ko-KR", { year: "numeric", month: "long", day: "numeric" }) : "";
  }

  // One saved home purchase plan or report. It opens in the planner.
  function plannerCard(item, kind) {
    const card = document.createElement("article");
    card.className = "watchlist-item";
    const title = document.createElement("strong");
    const link = document.createElement("a");
    link.href = "/planner.html?" + kind + "=" + encodeURIComponent(item.id);
    link.textContent = item.title;
    title.append(link);
    card.append(title);
    const summary = item.summary || {};
    const details = [summary.place,
      summary.max ? (isEnglish ? "Affordable up to " : "구매 가능 ") + formatManWon(summary.max) : "",
      summary.high ? (isEnglish ? "Suggested up to " : "권장 상단 ") + formatManWon(summary.high) : ""].filter(Boolean).join(" · ");
    if (details) appendWatchlistText(card, "span", "", details);
    appendWatchlistText(card, "span", "", dayText(item.updated_at || item.created_at) + (isEnglish ? " saved" : " 저장"));
    const remove = appendWatchlistText(card, "button", "watchlist-remove", isEnglish ? "Remove" : "삭제");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      if (!window.confirm(isEnglish ? "Delete “" + item.title + "”? This cannot be undone." : "‘" + item.title + "’ 항목을 지울까요? 되돌릴 수 없습니다.")) return;
      const { error } = await client.from(kind === "plan" ? "home_planner_plans" : "home_planner_reports").delete().eq("id", item.id);
      await loadPlannerLists();
      setMessage(error ? savedListError(error) : isEnglish ? "Deleted." : "지웠습니다.", error ? "error" : "success");
    });
    return card;
  }

  async function loadPlannerLists() {
    const lists = [
      ["plan", "home_planner_plans", "id,title,summary,updated_at", "updated_at", isEnglish ? "No saved plans yet." : "저장한 계획이 없습니다."],
      ["report", "home_planner_reports", "id,title,created_at", "created_at", isEnglish ? "No saved reports yet." : "보관한 리포트가 없습니다."]
    ];
    await Promise.all(lists.map(async ([kind, table, columns, order, empty]) => {
      const list = byId("member-" + kind + "-list");
      if (!list) return;
      const { data, error } = await client.from(table).select(columns).order(order, { ascending: false });
      setCount("count-" + kind, error ? null : data.length);
      if (error) list.replaceChildren(emptyText(savedListError(error).replace("관심목록 ", "")));
      else list.replaceChildren(...(data.length ? data.map((item) => plannerCard(item, kind)) : [emptyText(empty)]));
    }));
  }

  async function refreshProfileStatus() {
    const state = byId("member-profile-state");
    const updated = byId("member-profile-updated");
    if (!client || !currentUser || !state || !updated) return;
    state.textContent = isEnglish ? "Checking" : "확인 중";
    if (deleteDataButton) deleteDataButton.hidden = true;
    try {
      const { data, error } = await client.from("member_profiles")
        .select("profile_data,updated_at")
        .eq("user_id", currentUser.id)
        .maybeSingle();
      if (error) throw error;
      if (!data?.profile_data?.values) {
        state.textContent = isEnglish ? "Not saved yet" : "아직 저장 전";
        updated.textContent = isEnglish ? "Select Manage My Profile below, enter your details and save them. They will then be filled in automatically." : "아래 ‘내 청약정보 관리’에서 조건을 입력하고 저장하면 다음부터 자동으로 채워집니다.";
        return;
      }
      state.textContent = isEnglish ? "Saved" : "저장 완료";
      if (deleteDataButton) deleteDataButton.hidden = false;
      const date = data.updated_at ? new Date(data.updated_at) : null;
      updated.textContent = date && !Number.isNaN(date.getTime())
        ? (isEnglish ? "Last saved: " : "마지막 저장: ") + date.toLocaleString(isEnglish ? "en-US" : "ko-KR")
        : (isEnglish ? "Your profile is stored in your account." : "회원 계정에 청약 프로필이 저장되어 있습니다.");
    } catch (error) {
      console.warn("KREI profile status lookup failed:", error);
      state.textContent = isEnglish ? "Unavailable" : "확인 불가";
      updated.textContent = isEnglish ? "Profile storage settings may need checking." : "프로필 저장 설정을 확인해 주세요.";
    }
  }


  function setWatchlistStatus(text, kind = "") {
    const el = byId("watchlist-status");
    if (!el) return;
    el.textContent = text;
    el.dataset.kind = kind;
  }


  async function getLawdCodes() {
    if (!lawdCodesPromise) {
      lawdCodesPromise = fetch("/region-codes.json", { cache: "force-cache" })
        .then(response => {
          if (!response.ok) throw new Error("지역 코드 목록을 불러오지 못했습니다.");
          return response.json();
        })
        .then(rows => Array.isArray(rows) ? rows : [])
        .catch(error => {
          lawdCodesPromise = null;
          throw error;
        });
    }
    return lawdCodesPromise;
  }

  function normalizeRegionName(value) {
    return String(value || "").normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[\s\u00a0]/g, "");
  }

  function resolveLawdCode(regionName, rows) {
    const target = normalizeRegionName(regionName);
    if (!target) return null;
    const exact = rows.find(row => normalizeRegionName(row.region_name) === target);
    if (exact) return exact;
    const partial = rows.filter(row => normalizeRegionName(row.region_name).endsWith(target));
    return partial.length === 1 ? partial[0] : null;
  }

  function formatManWon(value) {
    const amount = Math.round(Number(value) || 0);
    if (isEnglish) return "KRW " + (amount / 100).toLocaleString("en-US") + "M";
    const eok = Math.floor(amount / 10000);
    const remainder = amount % 10000;
    if (eok) return eok + "억" + (remainder ? " " + remainder.toLocaleString("ko-KR") + "만원" : "");
    return amount.toLocaleString("ko-KR") + "만원";
  }

  function appendWatchlistText(parent, tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  }

  function formatRate(value) {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    const number = Number(value);
    return (number > 0 ? "+" : "") + number.toFixed(1) + "%";
  }

  function appendPriceExtrema(results, label, stat) {
    const wrapper = document.createElement("div");
    wrapper.className = "watchlist-price-extreme";
    appendWatchlistText(wrapper, "strong", "", label);
    if (!stat) {
      appendWatchlistText(wrapper, "span", "", isEnglish ? "No matching transaction" : "일치 거래 없음");
      results.append(wrapper);
      return;
    }
    appendWatchlistText(wrapper, "span", "", stat.dealDate + " · " + formatManWon(stat.amount) +
      " · " + Number(stat.area).toFixed(2) + "㎡ · " +
      Number(stat.unitPricePerSqm).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) +
      (isEnglish ? " 10k KRW/㎡" : "만원/㎡") +
      (stat.floor ? " · " + stat.floor + (isEnglish ? "F" : "층") : ""));
    results.append(wrapper);
  }

  function renderApartmentComparison(results, payload, monthRows) {
    const stats = payload.apartmentStats || {};
    const benchmarkRows = Array.isArray(payload.regionBenchmarkRows) ? payload.regionBenchmarkRows : [];
    const benchmarkByMonth = new Map(benchmarkRows.map(row => [row.month, row]));
    const comparison = monthRows.map(row => ({
      apartment: row,
      region: benchmarkByMonth.get(row.month) || null
    }));
    const latestComparable = comparison.find(pair =>
      pair.apartment.medianPricePerSqm != null &&
      pair.region && pair.region.medianPricePerSqm != null
    );

    const panel = document.createElement("div");
    panel.className = "watchlist-comparison-panel";
    appendWatchlistText(panel, "strong", "", isEnglish ? "Apartment vs. regional market" : "단지와 지역 시장 비교");
    if (stats.medianPricePerSqm != null) {
      appendWatchlistText(panel, "p", "",
        (isEnglish ? "12-month apartment median: " : "최근 12개월 단지 중위가격: ") +
        Number(stats.medianPricePerSqm).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) +
        (isEnglish ? " 10k KRW/㎡" : "만원/㎡"));
    }
    if (latestComparable) {
      const apartmentValue = Number(latestComparable.apartment.medianPricePerSqm);
      const regionValue = Number(latestComparable.region.medianPricePerSqm);
      const premium = regionValue ? (apartmentValue / regionValue - 1) * 100 : null;
      appendWatchlistText(panel, "p", "",
        (isEnglish ? "Latest comparable month (" : "최근 비교 가능 월(") + latestComparable.apartment.month + "): " +
        (isEnglish ? "apartment " : "단지 ") + apartmentValue.toLocaleString("ko-KR", { maximumFractionDigits: 1 }) +
        (isEnglish ? " vs region " : "만원/㎡ · 지역 ") +
        regionValue.toLocaleString("ko-KR", { maximumFractionDigits: 1 }) +
        (isEnglish ? " 10k KRW/㎡" : "만원/㎡") +
        (premium == null ? "" : " · " + (isEnglish ? "premium/discount " : "지역 대비 ") + formatRate(premium)));
    } else {
      appendWatchlistText(panel, "p", "", isEnglish
        ? "There is not enough matching apartment and regional data for a comparison yet."
        : "단지와 지역의 동일 월 가격 표본이 없어 아직 비교할 수 없습니다.");
    }
    results.append(panel);

    if (stats.count > 0) {
      const extremes = document.createElement("div");
      extremes.className = "watchlist-price-extremes";
      appendPriceExtrema(extremes, isEnglish ? "Lowest price per ㎡" : "최저 ㎡당 신고가격", stats.lowestPricePerSqm);
      appendPriceExtrema(extremes, isEnglish ? "Highest price per ㎡" : "최고 ㎡당 신고가격", stats.highestPricePerSqm);
      results.append(extremes);
    }

    if (comparison.length) {
      const monthly = document.createElement("div");
      monthly.className = "watchlist-monthly-summary";
      appendWatchlistText(monthly, "strong", "", isEnglish ? "Monthly apartment / regional comparison" : "월별 단지·지역 가격 비교");
      const list = document.createElement("ul");
      comparison.forEach(pair => {
        const a = pair.apartment;
        const r = pair.region;
        const apartmentPrice = a.medianPricePerSqm == null ? "—" : Number(a.medianPricePerSqm).toLocaleString("ko-KR", {maximumFractionDigits:1});
        const regionPrice = !r || r.medianPricePerSqm == null ? "—" : Number(r.medianPricePerSqm).toLocaleString("ko-KR", {maximumFractionDigits:1});
        const premium = r && a.medianPricePerSqm != null && r.medianPricePerSqm != null && Number(r.medianPricePerSqm) > 0
          ? formatRate((Number(a.medianPricePerSqm) / Number(r.medianPricePerSqm) - 1) * 100)
          : "—";
        appendWatchlistText(list, "li", "", a.month + " · " +
          (isEnglish ? a.count + " apt deals" : "단지 " + a.count + "건") +
          " · " + (isEnglish ? "apt " : "단지 ") + apartmentPrice +
          " · " + (isEnglish ? "region " : "지역 ") + regionPrice +
          (isEnglish ? " 10k KRW/㎡" : "만원/㎡") + " · " + premium);
      });
      monthly.append(list);
      results.append(monthly);
    }
  }

  async function loadRegionMarket(item, results, trigger) {
    if (trigger.dataset.loading === "true") return;
    trigger.dataset.loading = "true";
    trigger.disabled = true;
    results.replaceChildren();
    appendWatchlistText(results, "p", "watchlist-transaction-loading",
      isEnglish ? "Loading regional market indicators..." : "지역별 거래량과 가격 흐름을 조회하고 있습니다.");
    try {
      const districts = await getLawdCodes();
      const district = resolveLawdCode(item.region, districts) || resolveLawdCode(item.name, districts);
      if (!district) throw new Error(isEnglish
        ? "The saved region does not match an official city/district code."
        : "등록된 지역을 공식 시·군·구 코드와 연결하지 못했습니다. 지역명을 확인해 주세요.");
      const params = new URLSearchParams({
        market: "sale",
        lawdCode: district.lawd_cd,
        regionName: district.region_name,
        months: "12"
      });
      const response = await fetch("/api/market-insight?" + params.toString(), {
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      let payload;
      try { payload = await response.json(); }
      catch (_) { throw new Error(isEnglish ? "The market service returned an unreadable response." : "지역시장 서비스에서 올바른 응답을 받지 못했습니다."); }
      if (!response.ok) throw new Error(payload.message || (isEnglish ? "Could not retrieve regional market data." : "지역시장 데이터를 조회하지 못했습니다."));
      results.replaceChildren();
      if (payload.dataCoverage && payload.dataCoverage.complete === false) {
        const months = (payload.dataCoverage.truncatedMonths || []).map(row => row.month).join(", ");
        appendWatchlistText(results, "p", "watchlist-data-warning", isEnglish
          ? "Partial source data: the API page limit was reached in " + months + ". Transaction counts and median prices may be understated."
          : "일부 자료 누락 가능성: " + months + "은 거래가 많아 일부만 불러왔습니다. 해당 월의 거래 건수와 중위가격이 실제와 다를 수 있습니다.");
      }

      const rows = Array.isArray(payload.rows) ? payload.rows.slice(-6).reverse() : [];
      const latest = (payload.rows || []).slice().reverse().find(row => row.count > 0);
      if (latest) {
        appendWatchlistText(results, "p", "watchlist-region-summary",
          (isEnglish ? "Latest month with transactions: " : "최근 거래 발생월: ") + latest.month +
          " · " + latest.count + (isEnglish ? " deals" : "건") +
          " · " + (latest.medianPricePerSqm == null ? (isEnglish ? "price n/a" : "가격 표본 없음") :
            Number(latest.medianPricePerSqm).toLocaleString("ko-KR", {maximumFractionDigits:1}) + (isEnglish ? " 10k KRW/㎡" : "만원/㎡")) +
          (latest.priceChangePct == null ? "" : " · " + (isEnglish ? "MoM " : "전월 대비 ") + formatRate(latest.priceChangePct)));
      } else {
        appendWatchlistText(results, "p", "watchlist-empty", isEnglish
          ? "No sale transactions were reported in the selected period."
          : "조회기간에 매매 신고 거래가 없습니다.");
      }

      if (rows.length) {
        const maxCount = Math.max(1, ...rows.map(row => Number(row.count) || 0));
        const chart = document.createElement("div");
        chart.className = "watchlist-region-months";
        rows.forEach(row => {
          const line = document.createElement("div");
          line.className = "watchlist-region-month";
          const label = document.createElement("div");
          label.className = "watchlist-region-month-label";
          appendWatchlistText(label, "strong", "", row.month);
          appendWatchlistText(label, "span", "", (row.count || 0) + (isEnglish ? " deals" : "건"));
          const track = document.createElement("div");
          track.className = "watchlist-volume-track";
          const bar = document.createElement("div");
          bar.className = "watchlist-volume-bar";
          const width = Math.max(0, Math.min(100, (Number(row.count) || 0) / maxCount * 100));
          bar.style.width = width.toFixed(1) + "%";
          track.append(bar);
          const detail = document.createElement("small");
          detail.textContent = row.medianPricePerSqm == null
            ? (isEnglish ? "Price n/a" : "가격 표본 없음")
            : Number(row.medianPricePerSqm).toLocaleString("ko-KR", {maximumFractionDigits:1}) +
              (isEnglish ? " 10k KRW/㎡" : "만원/㎡") +
              (row.priceChangePct == null ? "" : " · " + formatRate(row.priceChangePct));
          line.append(label, track, detail);
          chart.append(line);
        });
        results.append(chart);
      }
      const source = document.createElement("a");
      source.href = "https://www.data.go.kr/data/15126469/openapi.do";
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = isEnglish ? "Source: Ministry of Land apartment sale disclosures" : "출처: 국토교통부 아파트 매매 실거래가 자료";
      results.append(source);
      appendWatchlistText(results, "small", "watchlist-transaction-note", isEnglish
        ? "Monthly contract counts and median reported price per ㎡; not asking prices or an official price index."
        : "월별 계약 건수 및 신고가격의 ㎡당 중위값입니다. 호가나 공식 가격지수와는 다릅니다.");
      setWatchlistStatus(isEnglish ? "Regional market lookup completed." : "관심 지역 시장 흐름 조회를 완료했습니다.", "success");
    } catch (error) {
      console.error("KREI regional market lookup failed:", error);
      results.replaceChildren();
      appendWatchlistText(results, "p", "watchlist-transaction-error", error.message ||
        (isEnglish ? "Could not retrieve regional market data." : "지역시장 데이터를 조회하지 못했습니다."));
      setWatchlistStatus(error.message || (isEnglish ? "Regional market lookup failed." : "지역시장 조회에 실패했습니다."), "error");
    } finally {
      trigger.dataset.loading = "false";
      trigger.disabled = false;
    }
  }

  async function loadApartmentTransactions(item, results, trigger) {
    if (trigger.dataset.loading === "true") return;
    trigger.dataset.loading = "true";
    trigger.disabled = true;
    results.replaceChildren();
    appendWatchlistText(results, "p", "watchlist-transaction-loading",
      isEnglish ? "Loading official transaction records..." : "국토교통부 실거래 내역을 조회하고 있습니다.");
    try {
      const districts = await getLawdCodes();
      const district = resolveLawdCode(item.region, districts);
      if (!district) {
        throw new Error(isEnglish
          ? "Select the official city/district name from the region suggestions when saving this apartment."
          : "지역은 등록 시 공식 시·군·구 명칭을 선택해야 합니다. 예: 서울특별시 마포구");
      }
      const params = new URLSearchParams({
        market: "sale-detail",
        lawdCode: district.lawd_cd,
        regionName: item.region || district.region_name,
        aptName: item.name,
        months: "12"
      });
      const response = await fetch("/api/market-insight?" + params.toString(), {
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      let payload;
      try { payload = await response.json(); }
      catch (_) { throw new Error(isEnglish ? "The transaction service returned an unreadable response." : "실거래 조회 서비스에서 올바른 응답을 받지 못했습니다."); }
      if (!response.ok) throw new Error(payload.message || (isEnglish ? "Could not retrieve transactions." : "실거래 내역을 조회하지 못했습니다."));
      results.replaceChildren();

      const transactions = Array.isArray(payload.transactions) ? payload.transactions : [];
      const totalCount = Number(payload.matchedTransactionCount) ||
        (Array.isArray(payload.rows) ? payload.rows.reduce((sum, row) => sum + (Number(row.count) || 0), 0) : 0);
      const displayedTransactions = Math.min(transactions.length, 10);
      if (payload.dataCoverage && payload.dataCoverage.complete === false) {
        const months = (payload.dataCoverage.truncatedMonths || []).map(row => row.month).join(", ");
        appendWatchlistText(results, "p", "watchlist-data-warning", isEnglish
          ? "Partial source data: the API page limit was reached in " + months + ". Apartment and regional statistics may be incomplete."
          : "일부 자료 누락 가능성: " + months + "은 거래가 많아 일부만 불러왔습니다. 단지·지역 가격 통계가 일부 거래만 반영했을 수 있습니다.");
      }
      appendWatchlistText(results, "p", "watchlist-transaction-summary",
        isEnglish
          ? "Matched transactions in the last 12 months: " + totalCount + " (showing the latest " + displayedTransactions + ")."
          : "최근 12개월 단지명 일치 거래 " + totalCount.toLocaleString("ko-KR") + "건 · 최근 거래 " + displayedTransactions + "건 표시");
      const monthRows = (payload.rows || []).slice(-6).reverse();
      if (!transactions.length) {
        appendWatchlistText(results, "p", "watchlist-empty", isEnglish
          ? "No exact-name transaction records were found in the selected district for the last 12 months. Check the complex name or address."
          : "최근 12개월 동안 해당 지역에서 단지명이 정확히 일치하는 매매 신고 내역을 찾지 못했습니다. 단지명과 지역을 확인해 주세요.");
      } else {
        renderApartmentComparison(results, payload, monthRows);
        const list = document.createElement("ul");
        list.className = "watchlist-transactions-list";
        transactions.slice(0, 10).forEach(tx => {
          const area = Number(tx.area) ? Number(tx.area).toFixed(2) + "㎡" : "";
          const floor = tx.floor ? tx.floor + (isEnglish ? "F" : "층") : "";
          const pricePerSqm = Number(tx.unitPricePerSqm) ? Number(tx.unitPricePerSqm).toLocaleString("ko-KR", {maximumFractionDigits:1}) + (isEnglish ? " 10k KRW/㎡" : "만원/㎡") : "";
          const location = [tx.umdName, tx.jibun].filter(Boolean).join(" ");
          const details = [area, floor, pricePerSqm, location].filter(Boolean).join(" · ");
          appendWatchlistText(list, "li", "", tx.dealDate + " · " + formatManWon(tx.amount) + (details ? " · " + details : ""));
        });
        appendWatchlistText(results, "strong", "", isEnglish ? "Latest reported transactions" : "최근 신고 거래");
        results.append(list);
      }
      const source = document.createElement("a");
      source.href = "https://www.data.go.kr/data/15126468/openapi.do";
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = isEnglish ? "Source: Ministry of Land actual transaction API" : "출처: 국토교통부 아파트 매매 실거래가 상세 자료";
      results.append(source);
      appendWatchlistText(results, "small", "watchlist-transaction-note", isEnglish
        ? "Based on reported contract month; canceled contracts are excluded. Transaction prices are reported prices, not asking prices or an appraisal."
        : "계약월 기준 신고자료이며 취소 거래는 제외했습니다. 실거래 신고가격으로 호가나 감정평가액이 아닙니다.");
      setWatchlistStatus(isEnglish ? "Transaction lookup completed." : "실거래 조회를 완료했습니다.", "success");
    } catch (error) {
      console.error("KREI apartment transaction lookup failed:", error);
      results.replaceChildren();
      appendWatchlistText(results, "p", "watchlist-transaction-error", error.message ||
        (isEnglish ? "Could not retrieve transaction records." : "실거래 내역을 조회하지 못했습니다."));
      setWatchlistStatus(error.message || (isEnglish ? "Transaction lookup failed." : "실거래 조회에 실패했습니다."), "error");
    } finally {
      trigger.dataset.loading = "false";
      trigger.disabled = false;
    }
  }

  function watchlistCard(item, type) {
    const card = document.createElement("article");
    card.className = "watchlist-item";
    const title = document.createElement("strong");
    title.textContent = item.name;
    const subtitle = document.createElement("span");
    subtitle.textContent = type === "apartment"
      ? (item.region || "") + (item.address ? " · " + item.address : "")
      : (item.region || "");
    card.append(title, subtitle);
    if (item.memo) {
      const memo = document.createElement("p");
      memo.textContent = item.memo;
      card.append(memo);
    }
    if (type === "apartment" || type === "region") {
      const lookup = document.createElement("button");
      lookup.type = "button";
      lookup.className = "watchlist-transaction-button";
      lookup.textContent = type === "apartment"
        ? (isEnglish ? "View recent transactions & price comparison" : "실거래·지역 가격 비교")
        : (isEnglish ? "View regional market trend" : "지역 거래량·가격 흐름");
      const results = document.createElement("div");
      results.className = "watchlist-transaction-results";
      lookup.addEventListener("click", () => type === "apartment"
        ? loadApartmentTransactions(item, results, lookup)
        : loadRegionMarket(item, results, lookup));
      card.append(lookup, results);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "watchlist-remove";
    remove.textContent = isEnglish ? "Remove" : "삭제";
    remove.addEventListener("click", () => removeWatchlistItem(item.id));
    card.append(remove);
    return card;
  }

  async function loadWatchlist() {
    if (!client || !currentUser) return;
    const apartmentList = byId("watch-apartment-list");
    const regionList = byId("watch-region-list");
    if (!apartmentList || !regionList) return;
    setWatchlistStatus(isEnglish ? "Loading your watchlist..." : "관심 목록을 불러오고 있습니다.");
    try {
      const { data, error } = await client.from("member_watchlist")
        .select("*")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      const apartments = (data || []).filter(item => item.item_type === "apartment");
      const regions = (data || []).filter(item => item.item_type === "region");
      const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      const deadline = item => (item.ends_on && item.ends_on < today ? "2" : "1") + (item.ends_on || "9999");
      const notices = (data || []).filter(item => item.item_type === "notice").sort((a, b) => deadline(a).localeCompare(deadline(b)));
      const fill = (list, rows, card, empty) => list?.replaceChildren(...(rows.length ? rows.map(card) : [emptyText(empty)]));
      fill(byId("watch-notice-list"), notices, item => noticeCard(item, () => removeWatchlistItem(item.id)), isEnglish ? "No saved notices yet." : "저장한 공고가 없습니다.");
      fill(apartmentList, apartments, item => watchlistCard(item, "apartment"), isEnglish ? "No saved apartments yet." : "저장한 아파트가 없습니다.");
      fill(regionList, regions, item => watchlistCard(item, "region"), isEnglish ? "No saved regions yet." : "저장한 지역이 없습니다.");
      setCount("count-notice", notices.length);
      setCount("count-apartment", apartments.length);
      setCount("count-region", regions.length);
      setWatchlistStatus("");
    } catch (error) {
      console.error("KREI watchlist load failed:", error);
      ["notice", "apartment", "region"].forEach(kind => setCount("count-" + kind, null));
      setWatchlistStatus(savedListError(error), "error");
    }
  }

  async function addWatchlistItem(item) {
    if (!client || !currentUser) return setWatchlistStatus(isEnglish ? "Please sign in first." : "먼저 로그인해 주세요.", "error");
    try {
      if (item.item_type === "apartment" || item.item_type === "region") {
        const districts = await getLawdCodes();
        const district = resolveLawdCode(item.region, districts) || resolveLawdCode(item.name, districts);
        if (!district) throw new Error("INVALID_WATCHLIST_REGION");
        item = Object.assign({}, item, {
          region: district.region_name,
          name: item.item_type === "region" ? district.region_name : item.name
        });
      }
      const { error } = await client.from("member_watchlist").insert({
        user_id: currentUser.id,
        item_type: item.item_type,
        name: item.name,
        region: item.region,
        address: item.address || null,
        memo: item.memo || null
      });
      if (error) {
        if (error.code === "23505") throw new Error("DUPLICATE_WATCHLIST_ITEM");
        throw error;
      }
      setWatchlistStatus(isEnglish ? "Saved to your watchlist." : "관심 목록에 저장했습니다.", "success");
      await loadWatchlist();
      return true;
    } catch (error) {
      console.error("KREI watchlist save failed:", error);
      const statusText = error.message === "DUPLICATE_WATCHLIST_ITEM"
        ? (isEnglish ? "This item is already in your watchlist." : "이미 관심 목록에 등록된 항목입니다.")
        : error.message === "INVALID_WATCHLIST_REGION"
          ? (isEnglish ? "Choose an official city/district name from the region suggestions." : "지역은 자동완성 목록의 공식 시·군·구 명칭 중에서 선택해 주세요.")
          : savedListError(error);
      setWatchlistStatus(statusText, "error");
      return false;
    }
  }

  async function removeWatchlistItem(id) {
    if (!client || !currentUser || !id) return;
    try {
      const { error } = await client.from("member_watchlist").delete().eq("id", id).eq("user_id", currentUser.id);
      if (error) throw error;
      await loadWatchlist();
      setWatchlistStatus(isEnglish ? "Removed from your watchlist." : "관심 목록에서 삭제했습니다.", "success");
    } catch (error) {
      console.error("KREI watchlist delete failed:", error);
      setWatchlistStatus(isEnglish ? "Could not remove this item." : "삭제하지 못했습니다. 다시 시도해 주세요.", "error");
    }
  }

  function initializeWatchlistForms() {
    const apartmentForm = byId("watch-apartment-form");
    const regionForm = byId("watch-region-form");
    if (!apartmentForm || !regionForm) return;
    const regionOptions = byId("watch-apartment-region-options");
    const watchRegionOptions = byId("watch-region-options");
    if (regionOptions || watchRegionOptions) {
      getLawdCodes().then(rows => {
        [regionOptions, watchRegionOptions].filter(Boolean).forEach(list => {
          list.replaceChildren();
          rows.forEach(row => {
            const option = document.createElement("option");
            option.value = row.region_name;
            list.append(option);
          });
        });
      }).catch(error => console.warn("KREI district suggestions unavailable:", error));
    }
    apartmentForm.addEventListener("submit", event => {
      event.preventDefault();
      addWatchlistItem({
        item_type: "apartment",
        name: byId("watch-apartment-name").value.trim(),
        region: byId("watch-apartment-region").value.trim(),
        address: byId("watch-apartment-address").value.trim(),
        memo: byId("watch-apartment-memo").value.trim()
      }).then(saved => { if (saved) apartmentForm.reset(); });
    });
    regionForm.addEventListener("submit", event => {
      event.preventDefault();
      const province = byId("watch-region-province").value.trim();
      const districtName = byId("watch-region-district").value.trim();
      const combined = [province, districtName].filter(Boolean).join(" ");
      getLawdCodes().then(rows => {
        const district = resolveLawdCode(districtName, rows) || resolveLawdCode(combined, rows);
        if (!district) {
          setWatchlistStatus(isEnglish
            ? "Choose an official city/district from the suggestions."
            : "자동완성 목록에서 공식 시·군·구 명칭을 선택해 주세요.", "error");
          return false;
        }
        return addWatchlistItem({
          item_type: "region",
          name: district.region_name,
          region: district.region_name,
          memo: byId("watch-region-memo").value.trim()
        });
      }).then(saved => { if (saved) regionForm.reset(); })
        .catch(error => setWatchlistStatus(error.message || (isEnglish ? "Could not validate the selected region." : "지역을 확인하지 못했습니다."), "error"));
    });
  }

  async function renderSession(session) {
    currentUser = session?.user || null;
    const signedIn = Boolean(currentUser);
    if (!accountPanel && signedIn) {
      // The sign-in page has nothing to show a member, except while a password is being reset.
      if (!recovering) window.location.replace(safeNextUrl() || "./mypage.html");
      return;
    }
    // Token refreshes and returning to the tab report the same member again.
    if (renderedUser === (currentUser?.id || null)) return;
    renderedUser = currentUser?.id || null;
    if (authForms) authForms.hidden = signedIn;
    if (loginBox) loginBox.hidden = signedIn;
    if (accountPanel) accountPanel.hidden = !signedIn;
    const socialLogin = byId("member-social-login");
    if (socialLogin) socialLogin.hidden = signedIn || socialLogin.dataset.available !== "true";
    setDataButtonsEnabled(signedIn);

    if (!signedIn) {
      currentTier = "associate";
      ["watch-notice-list", "watch-apartment-list", "watch-region-list", "member-plan-list", "member-report-list"].forEach((id) => byId(id)?.replaceChildren());
      return;
    }

    const displayName = String(currentUser.user_metadata?.display_name || (isEnglish ? "Member" : "회원")).slice(0, 40);
    byId("member-account-name").textContent = displayName + (isEnglish ? "" : "님");
    byId("member-account-email").textContent = currentUser.email || "";
    setMessage("");
    await Promise.all([refreshTier(), refreshProfileStatus(), loadPlannerLists(), loadWatchlist()]);
  }

  function collectProfile() {
    const values = {};
    PROFILE_FIELD_IDS.forEach((id) => {
      const element = byId(id);
      if (element && typeof element.value === "string") values[id] = element.value;
    });
    return {
      schemaVersion: 1,
      savedAt: new Date().toISOString(),
      values
    };
  }

  function applyProfile(profile) {
    const values = profile && typeof profile.values === "object" ? { ...profile.values } : {};
    // 예전에는 거주지역과 거주기간을 두 곳에 입력했다. 한쪽만 저장된 자료도 불러온다.
    if (!values["s-region"] && values["p-region"]) {
      values["s-region"] = values["p-region"];
      values["s-residence-years"] = values["p-residence"] || "0";
    }
    let applied = 0;
    PROFILE_FIELD_IDS.forEach((id) => {
      const element = byId(id);
      if (!element || !Object.prototype.hasOwnProperty.call(values, id)) return;
      const value = values[id];
      if (typeof value !== "string" || value.length > 500) return;
      element.value = value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      applied += 1;
    });
    return applied;
  }

  // True when nothing has been entered. The score date is filled in by the page itself.
  function isBlankForm(values) {
    return PROFILE_FIELD_IDS.every((id) => {
      const element = byId(id);
      if (!element || id === "s-date" || typeof values[id] !== "string") return true;
      const first = element.options
        ? (Array.from(element.options).find((option) => option.defaultSelected) || element.options[0])?.value
        : element.defaultValue;
      return values[id] === first;
    });
  }

  // The home purchase plan asks for some of the same things. Only answers with the same meaning are used.
  function planToValues(input) {
    const number = (key) => Number(String(input?.[key] ?? "").replace(/,/g, "")) || 0;
    const values = {};
    if (["0", "1", "2", "3"].includes(String(input?.homes))) values["s-housefree"] = String(input.homes) === "0" ? "yes" : "no";
    if (String(input?.homes) === "0" && input.firstTime) {
      values["p-first"] = "yes";
      values["s-history"] = "no";
    }
    const income = number("incomeSelf") + number("incomeSpouse") + number("incomeRegular");
    if (income > 0) values["p-income"] = String(Math.round(income / 12));
    // Same rule as the plan's own "money available" figure (planner/engine.js, equity).
    const ratio = input?.sellRatio === undefined || input.sellRatio === "" ? 100 : number("sellRatio");
    const repaid = (Array.isArray(input?.debts) ? input.debts : []).reduce((sum, debt) => sum + (debt?.repaid ? Number(debt.balance) || 0 : 0), 0);
    const cash = number("cash") + number("deposit") + number("otherFinancial") + (number("stocks") + number("funds")) * ratio / 100
      + number("leaseDeposit") + (String(input?.homes) === "1" && input.disposal ? number("homeSaleNet") : 0) - number("emergency") - repaid;
    if (cash > 0) values["f-cash"] = String(Math.round(cash));
    if (number("rate") > 0) values["f-rate"] = String(number("rate"));
    if (number("years") > 0) values["f-years"] = String(number("years"));
    return values;
  }

  // Saved subscription information first; if there is none, the latest home purchase plan.
  async function readSaved() {
    const { data, error } = await client.from("member_profiles")
      .select("profile_data,updated_at")
      .eq("user_id", currentUser.id)
      .maybeSingle();
    if (error) throw error;
    const values = data?.profile_data?.values;
    if (values && !isBlankForm(values)) return { profile: data.profile_data, updatedAt: data.updated_at };
    const plans = await client.from("home_planner_plans").select("title,input").order("updated_at", { ascending: false }).limit(1);
    const plan = plans.error ? null : plans.data?.[0];
    return plan ? { planTitle: plan.title, profile: { values: planToValues(plan.input) } } : null;
  }

  // Calculates the score right away when everything it needs is filled in.
  function refreshScore() {
    const ready = byId("s-nationality")?.value === "kr" && ["s-birth", "s-account-date", "s-date"].every((id) => byId(id)?.value)
      && (byId("s-history")?.value !== "yes" || byId("s-free-date")?.value);
    if (ready) byId("score-calc")?.click();
    return Boolean(ready);
  }

  function profileError(error, fallback) {
    if (error?.status === 401 || error?.code === "PGRST301" || /JWT|expired/i.test(error?.message || "")) {
      return isEnglish ? "Your sign-in has expired. Please sign in again." : "로그인이 만료되었습니다. 다시 로그인해 주세요.";
    }
    return fallback;
  }

  async function saveProfile() {
    if (!client || !currentUser) {
      setDataStatus("먼저 준회원 로그인을 해주세요.", "error");
      return;
    }
    const profileData = collectProfile();
    if (isBlankForm(profileData.values)) {
      setDataStatus(isEnglish ? "Nothing has been entered yet. Enter your details, then save." : "아직 입력한 내용이 없습니다. 조건을 입력한 뒤 저장해 주세요.", "error");
      return;
    }
    saveButton.disabled = true;
    setDataStatus("내 정보를 안전하게 저장하고 있습니다.");
    try {
      const payloadSize = new TextEncoder().encode(JSON.stringify(profileData)).length;
      if (payloadSize > 32768) throw new Error("저장 가능한 데이터 크기를 초과했습니다.");
      // Do not silently replace earlier information that was never shown on this page.
      if (syncedUser !== currentUser.id) {
        const saved = await readSaved();
        if (saved && !saved.planTitle && !window.confirm(isEnglish
          ? "You already have saved information. Replace it with what is entered now?"
          : "이미 저장한 청약정보가 있습니다. 지금 입력한 내용으로 바꿀까요?")) {
          setDataStatus(isEnglish ? "Not saved. Your earlier information is unchanged." : "저장하지 않았습니다. 전에 저장한 정보는 그대로 있습니다.");
          return;
        }
      }
      const displayName = String(currentUser.user_metadata?.display_name || "").slice(0, 40);
      const { error } = await client.from("member_profiles").upsert({
        user_id: currentUser.id,
        display_name: displayName,
        profile_data: profileData
      }, { onConflict: "user_id" });
      if (error) throw error;
      syncedUser = currentUser.id;
      setDataStatus(isEnglish
        ? "Saved · Your details will be filled in automatically the next time you sign in."
        : "저장했습니다 · 다음에 로그인하고 들어오면 자동으로 채워집니다.", "success");
    } catch (error) {
      console.error("KREI profile save failed:", error);
      setDataStatus(profileError(error, "저장에 실패했습니다. 데이터베이스 설정과 인터넷 연결을 확인해 주세요."), "error");
    } finally {
      saveButton.disabled = !currentUser;
    }
  }

  // automatic: called once after sign-in. It never replaces something the visitor has typed.
  async function loadProfile(automatic) {
    if (!client || !currentUser) {
      setDataStatus("먼저 준회원 로그인을 해주세요.", "error");
      return;
    }
    const user = currentUser.id;
    loadButton.disabled = true;
    setDataStatus("저장된 정보를 불러오고 있습니다.");
    try {
      const saved = await readSaved();
      if (user !== currentUser?.id) return;
      if (!saved) {
        syncedUser = user;
        setDataStatus(isEnglish
          ? "No saved information yet. Enter your details and select “Save My Information”."
          : "저장된 정보가 없습니다. 조건을 입력한 뒤 '내 정보 저장'을 눌러주세요.");
        return;
      }
      const current = collectProfile().values;
      const same = Object.entries(saved.profile.values).every(([id, value]) => !(id in current) || current[id] === value);
      if (!same && !isBlankForm(current)) {
        if (automatic) {
          setDataStatus(isEnglish
            ? "What you entered was kept. Select “Load Saved Information” to replace it with your saved details."
            : "지금 입력한 내용을 그대로 두었습니다. 저장된 정보로 바꾸려면 ‘저장된 정보 불러오기’를 눌러 주세요.");
          return;
        }
        if (!window.confirm(localize("저장된 청약정보를 현재 입력칸에 불러올까요? 현재 입력된 값은 덮어써집니다."))) {
          setDataStatus(isEnglish ? "Your entries were kept." : "입력한 내용을 그대로 두었습니다.");
          return;
        }
      }
      const count = applyProfile(saved.profile);
      syncedUser = user;
      const scored = refreshScore();
      if (saved.planTitle) {
        setDataStatus(isEnglish
          ? count + " fields were filled in from your home purchase plan “" + saved.planTitle + "”. Check them, complete the rest and save."
          : "내 집 마련 계획 ‘" + saved.planTitle + "’에서 " + count + "개 항목을 채웠습니다. 내용을 확인하고 나머지를 입력한 뒤 저장해 주세요.", "success");
        return;
      }
      const date = saved.updatedAt ? new Date(saved.updatedAt).toLocaleString(isEnglish ? "en-US" : "ko-KR") : "";
      setDataStatus(isEnglish
        ? "Your saved information was filled in" + (date ? " · Last saved: " + date : "") + (scored ? "" : " · Complete the empty fields to calculate your score.")
        : "저장한 정보를 불러왔습니다" + (date ? " · 마지막 저장 " + date : "") + (scored ? "" : " · 빈칸을 채우면 가점을 계산할 수 있습니다."), "success");
    } catch (error) {
      console.error("KREI profile load failed:", error);
      setDataStatus(profileError(error, "정보를 불러오지 못했습니다. 데이터베이스 설정과 계정 권한을 확인해 주세요."), "error");
    } finally {
      loadButton.disabled = !currentUser;
    }
  }

  // Removes only the saved subscription information. The account, saved list,
  // plans and the values currently typed on screen are left as they are.
  async function deleteProfile() {
    const report = accountPanel ? setMessage : setDataStatus;
    if (!client || !currentUser) {
      report("먼저 준회원 로그인을 해주세요.", "error");
      return;
    }
    if (!window.confirm(isEnglish
      ? "Delete your saved subscription information? This cannot be undone. Your account, saved list and home purchase plans will be kept."
      : "저장한 청약정보를 삭제할까요? 삭제하면 되돌릴 수 없습니다. 회원 계정, 관심목록, 내 집 마련 계획은 그대로 유지됩니다.")) return;
    deleteDataButton.disabled = true;
    report(isEnglish ? "Deleting your saved subscription information." : "저장한 청약정보를 삭제하고 있습니다.");
    try {
      const { data, error } = await client.from("member_profiles")
        .delete()
        .eq("user_id", currentUser.id)
        .select("user_id");
      if (error) throw error;
      if (accountPanel) await refreshProfileStatus();
      report(data?.length
        ? (isEnglish ? "Your saved subscription information has been deleted." : "저장한 청약정보를 삭제했습니다.")
        : (isEnglish ? "There is no saved subscription information to delete." : "삭제할 청약정보가 없습니다."), data?.length ? "success" : "");
    } catch (error) {
      console.error("KREI profile deletion failed:", error);
      report(isEnglish
        ? "Could not delete your saved information. Please check your connection and try again."
        : "저장한 청약정보를 삭제하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.", "error");
    } finally {
      deleteDataButton.disabled = false;
    }
  }

  async function initialize() {
    try {
      const configResponse = await fetch("/api/member-config", { cache: "no-store" });
      if (!configResponse.ok) throw new Error("회원 설정을 확인하지 못했습니다.");
      const config = await configResponse.json();

      if (!config.enabled) {
        if (authForms) authForms.hidden = true;
        if (loginBox) loginBox.hidden = true;
        if (accountPanel) accountPanel.hidden = true;
        setDataButtonsEnabled(false);
        setMessage("회원가입은 운영자 설정이 완료된 뒤 열립니다. 현재는 청약 도구를 무료로 이용할 수 있습니다.");
        setDataStatus("회원 저장 기능 준비 중");
        return;
      }

      configureSocialButtons(config);

      const signupForm = byId("member-signup-form");
      if (signupForm) signupForm.hidden = config.signupEnabled !== true;
      if (config.signupEnabled !== true && signupForm) {
        setMessage("신규 회원가입은 현재 준비 중입니다. 기존 회원은 로그인할 수 있습니다.");
      } else {
        setMessage("");
      }

      if (!window.supabase?.createClient) throw new Error("인증 모듈을 불러오지 못했습니다.");
      client = window.supabase.createClient(config.url, config.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });

      client.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY" && resetCompleteForm) {
          recovering = true;
          currentUser = session?.user || null;
          authForms.hidden = true;
          resetCompleteForm.hidden = false;
          setDataButtonsEnabled(false);
          setMessage("새 비밀번호를 설정해 주세요.", "success");
          return;
        }
        Promise.resolve().then(() => renderSession(session));
      });

      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (recovering && data.session && resetCompleteForm) {
        resetCompleteForm.hidden = false;
        authForms.hidden = true;
        setDataButtonsEnabled(false);
        setMessage("새 비밀번호를 설정해 주세요.", "success");
      } else {
        await renderSession(data.session);
      }
    } catch (error) {
      console.error("KREI member initialization failed:", error);
      if (authForms) authForms.hidden = true;
      if (loginBox) loginBox.hidden = true;
      setDataButtonsEnabled(false);
      setMessage("회원 기능을 연결하지 못했습니다. 잠시 후 다시 시도하거나 운영자에게 문의해 주세요.", "error");
      setDataStatus("회원 인증 설정 확인 필요", "error");
    }
  }

  // Supabase 비밀번호 규칙(10자, 대문자·소문자·숫자·특수문자)과 같게 유지한다.
  const PASSWORD_RULE = "비밀번호는 10자 이상이며 영문 대문자, 소문자, 숫자, 특수문자를 모두 포함해야 합니다.";
  function isStrongPassword(value) {
    return value.length >= 10 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) &&
      /[!@#$%^&*()_+\-=\[\]{};'\\:"|<>?,./`~]/.test(value);
  }

  byId("member-signup-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = byId("member-signup-name").value.trim();
    const email = byId("member-signup-email").value.trim().toLowerCase();
    const password = byId("member-signup-password").value;
    const confirmPassword = byId("member-signup-password-confirm").value;
    if (!isStrongPassword(password)) return setMessage(PASSWORD_RULE, "error");
    if (password !== confirmPassword) return setMessage("비밀번호 확인이 일치하지 않습니다.", "error");
    if (!byId("member-privacy-consent").checked) return setMessage("개인정보 처리방침과 이용약관 동의가 필요합니다.", "error");
    setBusy(form, true);
    try {
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: name,
            privacy_policy_version: "1.1",
            terms_version: "1.0",
            consented_at: new Date().toISOString()
          },
          emailRedirectTo: window.location.origin + window.location.pathname
        }
      });
      if (error) throw error;
      if (data.session) {
        setMessage("가입이 완료되었습니다. 이메일 주소를 확인해 주세요.", "success");
        await renderSession(data.session);
      } else {
        setMessage("가입 요청이 접수되었습니다. 이메일로 발송된 인증 링크를 눌러 가입을 완료한 뒤 로그인해 주세요.", "success");
      }
      form.reset();
    } catch (error) {
      console.error("KREI signup failed:", error);
      const text = /already registered|already been registered/i.test(error.message || "")
        ? "이미 가입된 이메일입니다. 로그인 또는 비밀번호 재설정을 이용해 주세요."
        : error.code === "weak_password"
          ? PASSWORD_RULE
          : "가입에 실패했습니다. 이메일 주소와 비밀번호를 확인하고 잠시 후 다시 시도해 주세요.";
      setMessage(text, "error");
    } finally {
      setBusy(form, false);
    }
  });

  byId("member-login-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = byId("member-login-email").value.trim().toLowerCase();
    const password = byId("member-login-password").value;
    setBusy(form, true);
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await renderSession(data.session);
      form.reset();
    } catch (error) {
      console.error("KREI login failed:", error);
      setMessage("로그인에 실패했습니다. 이메일 인증 여부와 로그인 정보를 확인해 주세요.", "error");
    } finally {
      setBusy(form, false);
    }
  });

  byId("member-reset-password")?.addEventListener("click", async () => {
    const email = byId("member-login-email").value.trim().toLowerCase();
    if (!email) return setMessage("비밀번호 재설정 메일을 받을 이메일을 먼저 입력해 주세요.", "error");
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (error) throw error;
      setMessage("비밀번호 재설정 안내 메일을 요청했습니다. 받은편지함을 확인해 주세요.", "success");
    } catch (error) {
      console.error("KREI password reset failed:", error);
      setMessage("재설정 메일을 보내지 못했습니다. 이메일과 인증 메일 설정을 확인해 주세요.", "error");
    }
  });


  resetCompleteForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const password = byId("member-new-password").value;
    const confirmation = byId("member-new-password-confirm").value;
    if (!isStrongPassword(password)) return setMessage(PASSWORD_RULE, "error");
    if (password !== confirmation) return setMessage("새 비밀번호 확인이 일치하지 않습니다.", "error");
    setBusy(form, true);
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      form.reset();
      form.hidden = true;
      setMessage("비밀번호가 변경되었습니다.", "success");
      const { data } = await client.auth.getSession();
      recovering = false;
      setTimeout(() => renderSession(data.session), 1500);
    } catch (error) {
      console.error("KREI password update failed:", error);
      setMessage(error.code === "weak_password"
        ? PASSWORD_RULE
        : "비밀번호를 변경하지 못했습니다. 재설정 링크가 만료되었는지 확인하고 다시 요청해 주세요.", "error");
    } finally {
      setBusy(form, false);
    }
  });

  byId("member-delete-account")?.addEventListener("click", async () => {
    if (!client || !currentUser) return;
    const confirmed = window.confirm(localize("회원 탈퇴를 진행할까요? 계정과 저장된 청약 프로필이 영구 삭제되며 복구할 수 없습니다."));
    if (!confirmed) return;
    const button = byId("member-delete-account");
    button.disabled = true;
    setMessage("회원 계정과 저장 정보를 삭제하고 있습니다.");
    try {
      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error("인증 세션을 확인할 수 없습니다.");
      const response = await fetch("/api/member-delete", {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken }
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 503) throw new Error("ACCOUNT_DELETION_NOT_CONFIGURED");
        throw new Error("ACCOUNT_DELETION_FAILED");
      }
      await client.auth.signOut();
      window.location.replace("./");
    } catch (error) {
      console.error("KREI account deletion failed:", error);
      setMessage(error.message === "ACCOUNT_DELETION_NOT_CONFIGURED"
        ? "회원 탈퇴 기능을 아직 설정 중입니다. 운영자에게 문의해 주세요."
        : "회원 탈퇴를 완료하지 못했습니다. 다시 시도하거나 운영자에게 문의해 주세요.", "error");
      button.disabled = false;
    }
  });

  byId("member-logout")?.addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) {
      setMessage("로그아웃하지 못했습니다. 다시 시도해 주세요.", "error");
      return;
    }
    await renderSession(null);
    setMessage("로그아웃했습니다.", "success");
  });

  if (saveButton) saveButton.addEventListener("click", saveProfile);
  if (loadButton) loadButton.addEventListener("click", () => loadProfile(false));
  if (deleteDataButton) deleteDataButton.addEventListener("click", deleteProfile);

  initializeWatchlistForms();
  initialize();
})();
