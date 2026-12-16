const ALLOWED_HOSTS = new Set(["www.applyhome.co.kr", "applyhome.co.kr", "static.applyhome.co.kr"]);
const MAX_PDF_BYTES = 25 * 1024 * 1024;

function jsonError(res, status, code, message) {
  return res.status(status).json({ error: code, message });
}

function cleanText(html) {
  return String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function attachmentLinks(html) {
  const tags = String(html || "").match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
  const found = [];
  for (const tag of tags) {
    const match = tag.match(/\bhref\s*=\s*(["'])(.*?)\1/i);
    if (!match) continue;
    const href = match[2].replace(/&amp;/gi, "&").replace(/\\u0026/gi, "&").trim();
    if (!/getAtchmnfl\.do/i.test(href)) continue;
    let target;
    try {
      target = new URL(href, "https://static.applyhome.co.kr/ai/aia/");
    } catch {
      continue;
    }
    if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) continue;
    if (!/\/getAtchmnfl\.do$/i.test(target.pathname)) continue;
    if (!target.searchParams.get("houseManageNo") || !target.searchParams.get("pblancNo") ||
        !target.searchParams.get("atchmnflSeqNo") || !target.searchParams.get("atchmnflSn")) continue;
    const label = cleanText(tag);
    const score = (/모집공고문|입주자모집|공고문/i.test(label) ? 20 : 0) +
      (/pdf/i.test(label + " " + target.href) ? 5 : 0);
    found.push({ url: target, label, score });
  }
  return [...new Map(found.map(item => [item.url.href, item])).values()]
    .sort((a, b) => b.score - a.score);
}

async function fetchApplyhome(url, options = {}, maxRedirects = 4) {
  let current = new URL(url);
  let method = options.method || "GET";
  let body = options.body;
  let headers = new Headers(options.headers || {});
  for (let i = 0; i <= maxRedirects; i++) {
    if (current.protocol !== "https:" || !ALLOWED_HOSTS.has(current.hostname)) {
      throw new Error("청약홈에서 허용되지 않은 주소로 연결하려 해 요청을 중단했습니다.");
    }
    const response = await fetch(current, { method, body, headers, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    if (!location) throw new Error("청약홈 첨부파일 주소가 올바르지 않습니다.");
    current = new URL(location, current);
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
      method = "GET";
      body = undefined;
      headers = new Headers(headers);
      headers.delete("content-type");
    }
  }
  throw new Error("청약홈 주소 이동이 너무 많아 요청을 중단했습니다.");
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return jsonError(res, 405, "METHOD_NOT_ALLOWED", "GET 요청만 지원합니다.");
  }

  const houseManageNo = String(req.query.houseManageNo || "").trim();
  const pblancNo = String(req.query.pblancNo || "").trim();
  const houseNm = String(req.query.houseNm || "").trim().slice(0, 160);
  if (!/^\d{3,30}$/.test(houseManageNo) || !/^\d{3,30}$/.test(pblancNo)) {
    return jsonError(res, 400, "INVALID_NOTICE_ID", "올바른 주택관리번호와 공고번호가 필요합니다.");
  }

  try {
    const form = new URLSearchParams({ houseManageNo, pblancNo, houseNm });
    const detailResponse = await fetchApplyhome(
      "https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do",
      {
        method: "POST",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "Referer": "https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancListView.do"
        },
        body: form.toString()
      }
    );
    if (!detailResponse.ok) {
      return jsonError(res, 502, "APPLYHOME_DETAIL_FAILED", "청약홈 공고 상세 페이지에 연결하지 못했습니다. 청약홈에서 원문을 직접 열어주세요.");
    }
    const html = await detailResponse.text();
    if (html.length > 8 * 1024 * 1024) {
      return jsonError(res, 502, "DETAIL_PAGE_TOO_LARGE", "청약홈 상세 페이지 응답이 예상보다 큽니다.");
    }
    const attachments = attachmentLinks(html);
    if (!attachments.length) {
      return jsonError(res, 404, "PDF_ATTACHMENT_NOT_FOUND", "이 공고의 자동 PDF 첨부 링크를 찾지 못했습니다. 청약홈 상세 페이지에서 원문을 직접 열거나 PDF를 첨부해주세요.");
    }

    let lastError = null;
    for (const attachment of attachments.slice(0, 5)) {
      try {
        const fileResponse = await fetchApplyhome(attachment.url.href, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
            "Accept": "application/pdf,application/octet-stream,*/*",
            "Referer": "https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do"
          }
        });
        if (!fileResponse.ok) {
          lastError = new Error("첨부 PDF 다운로드에 실패했습니다.");
          continue;
        }
        const declaredLength = Number(fileResponse.headers.get("content-length") || 0);
        if (declaredLength > MAX_PDF_BYTES) {
          return jsonError(res, 413, "PDF_TOO_LARGE", "공고문 PDF가 25MB를 초과해 자동 분석할 수 없습니다.");
        }
        const buffer = Buffer.from(await fileResponse.arrayBuffer());
        if (buffer.length > MAX_PDF_BYTES) {
          return jsonError(res, 413, "PDF_TOO_LARGE", "공고문 PDF가 25MB를 초과해 자동 분석할 수 없습니다.");
        }
        if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
          lastError = new Error("첨부파일이 PDF가 아니거나 PDF 형식이 아닙니다.");
          continue;
        }

        const safeName = (houseNm || "청약공고").replace(/[\\/:*?"<>|]/g, "_").slice(0, 70);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", "inline; filename*=UTF-8''" + encodeURIComponent(safeName + "_모집공고문.pdf"));
        res.setHeader("Content-Length", String(buffer.length));
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-KREI-PDF-Source", "Applyhome attachment");
        return res.status(200).send(buffer);
      } catch (error) {
        lastError = error;
      }
    }
    return jsonError(res, 502, "PDF_DOWNLOAD_FAILED", lastError?.message || "청약홈 첨부 PDF를 가져오지 못했습니다. 원문 페이지에서 직접 다운로드해주세요.");
  } catch (error) {
    return jsonError(res, 502, "APPLYHOME_FETCH_FAILED", error.message || "청약홈 원문 자동 확보에 실패했습니다.");
  }
}
