"use strict";
// 연구회 홈페이지 메뉴와 청약 인사이트 메뉴가 같은 페이지를 가리키는지, 모든 앱 페이지가 메뉴를 불러오는지 확인한다.
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const menu = (f) => { const m = read(f).match(/const MENU = (\{[\s\S]*?\n {2}\});/); if (!m) throw new Error("메뉴 목록 없음: " + f); return JSON.parse(m[1]); };
const APP = "https://krei-subscription-insight.vercel.app", HOME = "https://kreinstitute.github.io";
const site = menu("navigation.js"), app = menu("apps/subscription-insight/site-menu.js");
const errors = [];
for (const lang of ["ko", "en"]) {
  const pages = site[lang].flatMap(([, x]) => (typeof x === "string" ? [x] : x.map((i) => i[1]))).filter((h) => !h.includes("#")).map((h) => (h.startsWith("http") ? h : HOME + h));
  const inApp = app[lang].map(([, h]) => (h.startsWith("http") ? h : APP + h));
  pages.filter((h) => !inApp.includes(h)).forEach((h) => errors.push(lang + " 앱 메뉴에 없음: " + h));
  pages.concat(inApp).forEach((h) => { const base = h.startsWith(APP) ? "apps/subscription-insight" : "", p = new URL(h).pathname; const f = path.join(root, base, p.endsWith("/") ? p + "index.html" : p); if (!fs.existsSync(f)) errors.push("없는 페이지: " + h); });
}
for (const dir of ["", "en/"]) for (const f of fs.readdirSync(path.join(root, "apps/subscription-insight", dir)).filter((x) => x.endsWith(".html"))) {
  // index.html은 별도 변경에서 메뉴를 연결한다.
  if (f !== "index.html" && !read("apps/subscription-insight/" + dir + f).includes("site-menu.js")) errors.push("메뉴 스크립트 없음: " + dir + f);
}
if (errors.length) { errors.forEach((e) => console.error(e)); process.exitCode = 1; } else console.log("메뉴 확인 완료");
