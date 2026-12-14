const menuButton = document.querySelector(".menu-toggle");
const nav = document.querySelector(".main-nav");

if (menuButton && nav) {
  menuButton.addEventListener("click", () => {
    const isOpen = nav.classList.toggle("open");
    menuButton.setAttribute("aria-expanded", String(isOpen));
    menuButton.setAttribute("aria-label", isOpen ? "메뉴 닫기" : "메뉴 열기");
  });

  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      nav.classList.remove("open");
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.setAttribute("aria-label", "메뉴 열기");
    });
  });
}

const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();


// KRI 콘텐츠 데이터: 새 글은 data.js의 배열에 추가합니다.
const safeText = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

function renderEmpty(container, title, description) {
  if (!container) return;
  container.innerHTML = `<div class="empty-state"><span class="empty-mark">KRI</span><strong>${safeText(title)}</strong><p>${safeText(description)}</p></div>`;
}

function renderNotices(query = "") {
  const list = document.getElementById("notice-list");
  const count = document.getElementById("notice-count");
  const items = (window.KRI_CONTENT?.notices || []).filter(item =>
    [item.title, item.date, item.category, item.summary].join(" ").toLowerCase().includes(query.toLowerCase())
  ).sort((a,b) => String(b.date).localeCompare(String(a.date)));
  if (count) count.textContent = `${items.length}건`;
  if (!items.length) return renderEmpty(list, "등록된 공지사항이 없습니다.", "새로운 공지사항이 등록되면 이곳에서 확인하실 수 있습니다.");
  list.innerHTML = items.map(item => `
    <article class="notice-item">
      <span class="notice-category">${safeText(item.category || "안내")}</span>
      <div class="notice-main"><h3>${safeText(item.title)}</h3><p>${safeText(item.summary || "")}</p></div>
      <time datetime="${safeText(item.date)}">${safeText(item.date)}</time>
      ${item.url ? `<a class="item-link" href="${safeText(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="${safeText(item.title)} 자세히 보기">↗</a>` : ""}
    </article>`).join("");
}

function renderResources(query = "", category = "all") {
  const list = document.getElementById("resource-list");
  const count = document.getElementById("resource-count");
  const items = (window.KRI_CONTENT?.resources || []).filter(item =>
    (category === "all" || item.category === category) &&
    [item.title, item.category, item.summary, item.date].join(" ").toLowerCase().includes(query.toLowerCase())
  ).sort((a,b) => String(b.date).localeCompare(String(a.date)));
  if (count) count.textContent = `${items.length}건`;
  if (!items.length) return renderEmpty(list, "등록된 연구자료가 없습니다.", "연구보고서와 참고자료가 등록되면 이곳에서 열람할 수 있습니다.");
  list.innerHTML = items.map(item => `
    <article class="resource-card"><span class="resource-type">${safeText(item.category || "자료")}</span>
      <h3>${safeText(item.title)}</h3><p>${safeText(item.summary || "")}</p>
      <div class="resource-meta"><time datetime="${safeText(item.date)}">${safeText(item.date)}</time>
      ${item.url ? `<a href="${safeText(item.url)}" target="_blank" rel="noopener noreferrer">자료 열기 ↗</a>` : '<span class="not-ready">자료 준비 중</span>'}</div>
    </article>`).join("");
}

function renderColumns(query = "") {
  const list = document.getElementById("column-list");
  const count = document.getElementById("column-count");
  const items = (window.KRI_CONTENT?.columns || []).filter(item =>
    [item.title, item.author, item.summary, item.date, item.category].join(" ").toLowerCase().includes(query.toLowerCase())
  ).sort((a,b) => String(b.date).localeCompare(String(a.date)));
  if (count) count.textContent = `${items.length}건`;
  if (!items.length) return renderEmpty(list, "공개된 칼럼이 없습니다.", "연구회 인사이트와 기고 콘텐츠를 순차적으로 공개할 예정입니다.");
  list.innerHTML = items.map(item => `
    <article class="column-card"><span class="column-category">${safeText(item.category || "INSIGHT")}</span>
      <h3>${safeText(item.title)}</h3><p>${safeText(item.summary || "")}</p>
      <div class="column-meta"><span>${safeText(item.author || "한국부동산투자연구회")}</span><time datetime="${safeText(item.date)}">${safeText(item.date)}</time></div>
      ${item.url ? `<a class="column-open" href="${safeText(item.url)}" target="_blank" rel="noopener noreferrer">칼럼 읽기 ↗</a>` : ""}
    </article>`).join("");
}

document.getElementById("notice-search")?.addEventListener("input", event => renderNotices(event.target.value));
document.getElementById("resource-search")?.addEventListener("input", event => renderResources(event.target.value, document.getElementById("resource-category")?.value || "all"));
document.getElementById("resource-category")?.addEventListener("change", () => renderResources(document.getElementById("resource-search")?.value || "", document.getElementById("resource-category").value));
document.getElementById("column-search")?.addEventListener("input", event => renderColumns(event.target.value));

// Google Forms 주소를 준비한 뒤 아래 빈 문자열에 신청서 URL을 입력하면 신청 버튼이 활성화됩니다.
const MEMBERSHIP_FORM_URL = "";
const membershipApply = document.getElementById("membership-apply");
const membershipStatus = document.getElementById("membership-form-status");
if (MEMBERSHIP_FORM_URL && membershipApply) {
  membershipApply.href = MEMBERSHIP_FORM_URL;
  membershipApply.target = "_blank";
  membershipApply.rel = "noopener noreferrer";
  if (membershipStatus) membershipStatus.textContent = "신청 버튼을 누르면 회원가입 신청서가 새 창에서 열립니다.";
}

renderNotices();
renderResources();
renderColumns();
