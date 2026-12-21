(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const form = byId("map-search-form");
  const queryInput = byId("map-query");
  const searchButton = byId("map-search-button");
  const status = byId("map-status");
  const resultsBox = byId("map-results");
  const marketPanel = byId("map-market-panel");
  let map = null;
  let markers = [];
  let infoWindow = null;
  let ready = false;
  let regionCodesPromise = null;

  function setStatus(message, kind) {
    status.textContent = message;
    status.dataset.kind = kind || "";
  }
  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }
  function normalize(value) {
    return String(value || "").normalize("NFKC").replace(/[\s\u00a0]/g, "").toLowerCase();
  }
  function clearMarkers() {
    markers.forEach((marker) => marker.setMap(null));
    markers = [];
  }
  async function getRegionCodes() {
    if (!regionCodesPromise) {
      regionCodesPromise = fetch("./region-codes.json", { cache: "force-cache" }).then((response) => {
        if (!response.ok) throw new Error("지역코드 목록을 불러오지 못했습니다.");
        return response.json();
      });
    }
    return regionCodesPromise;
  }
  async function resolveRegion(item) {
    const address = item.roadAddress || item.address || item.jibunAddress || "";
    const addressKey = normalize(address);
    const elements = (item.addressElements || []).map((element) => element.longName || "").filter(Boolean);
    const elementKey = normalize(elements.join(" "));
    const candidates = await getRegionCodes();
    const matches = candidates.filter((entry) => {
      const regionKey = normalize(entry.region_name);
      return addressKey.includes(regionKey) || elementKey.includes(regionKey);
    }).sort((a, b) => normalize(b.region_name).length - normalize(a.region_name).length);
    if (matches.length) return matches[0];
    const district = elements.find((name) => /[시군구]$/.test(name));
    if (!district) return null;
    const districtKey = normalize(district);
    const fallback = candidates.filter((entry) => normalize(entry.region_name).endsWith(districtKey));
    return fallback.length === 1 ? fallback[0] : null;
  }
  function selectPlace(item, index) {
    const position = new naver.maps.LatLng(Number(item.y), Number(item.x));
    map.setCenter(position);
    map.setZoom(16);
    const marker = markers[index];
    if (marker) naver.maps.Event.trigger(marker, "click");
  }
  async function showRegionalTransactions(item, button) {
    button.disabled = true;
    button.textContent = "거래자료 조회 중…";
    marketPanel.hidden = false;
    marketPanel.innerHTML = '<p class="map-market-loading">해당 지역의 최근 6개월 실거래 자료를 조회하고 있습니다.</p>';
    try {
      const region = await resolveRegion(item);
      if (!region) throw new Error("검색 주소에서 공식 시·군·구 코드를 찾지 못했습니다. 도로명 또는 지번 주소를 더 구체적으로 검색해 주세요.");
      const params = new URLSearchParams({
        market: "sale",
        lawdCode: region.lawd_cd,
        months: "6",
        regionName: region.region_name
      });
      const response = await fetch("/api/market-insight?" + params.toString(), { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "실거래 자료를 불러오지 못했습니다.");
      const rows = payload.rows || [];
      const format = (value) => value == null ? "자료 없음" : Math.round(value).toLocaleString("ko-KR") + "만원/㎡";
      const months = rows.map((row) => '<div class="map-market-month"><span>' + escapeHtml(row.month) + '</span><b>' + escapeHtml(String(row.count)) + '건</b><strong>' + escapeHtml(format(row.medianPricePerSqm)) + '</strong></div>').join("");
      const latest = rows.slice().reverse().find((row) => row.count > 0);
      const coverageWarning = payload.dataCoverage?.complete === false
        ? '<p class="map-market-warning">일부 월의 자료가 조회 한도에 도달했습니다. 해당 월 수치는 일부 표본일 수 있습니다.</p>'
        : "";
      marketPanel.innerHTML =
        '<div class="map-market-heading"><div><span>REGIONAL TRANSACTION SNAPSHOT</span><h3>' + escapeHtml(region.region_name) + '</h3></div><button type="button" class="map-market-close" aria-label="닫기">×</button></div>' +
        '<p class="map-market-summary">' + (latest ? '최근 거래월 ' + escapeHtml(latest.month) + ' · ' + latest.count.toLocaleString("ko-KR") + '건 · 중위 단가 ' + escapeHtml(format(latest.medianPricePerSqm) ) : "최근 6개월 조회된 매매 거래가 없습니다.") + '</p>' +
        '<div class="map-market-months">' + months + '</div>' + coverageWarning +
        '<p class="map-market-source">출처: 국토교통부 아파트 매매 실거래가 자료 · 월별 중위 단가(거래금액 ÷ 전용면적). 공식 시세지수나 개별 단지 평가가격이 아닙니다.</p>';
      marketPanel.querySelector(".map-market-close").addEventListener("click", () => { marketPanel.hidden = true; });
    } catch (error) {
      marketPanel.innerHTML = '<div class="map-market-heading"><h3>지역 실거래 자료</h3><button type="button" class="map-market-close" aria-label="닫기">×</button></div><p class="map-market-error">' + escapeHtml(error.message || "조회에 실패했습니다.") + '</p>';
      marketPanel.querySelector(".map-market-close").addEventListener("click", () => { marketPanel.hidden = true; });
    } finally {
      button.disabled = false;
      button.textContent = "이 지역 실거래 흐름 보기";
    }
  }
  function renderResults(items) {
    resultsBox.replaceChildren();
    items.forEach((item, index) => {
      const address = item.roadAddress || item.address || item.jibunAddress || "주소 정보 없음";
      const name = item.title ? item.title.replace(/<[^>]*>/g, "") : address;
      const card = document.createElement("article");
      card.className = "map-result-card";
      card.innerHTML = '<strong>' + escapeHtml(name) + '</strong><span>' + escapeHtml(address) + '</span><div class="map-result-actions"><button type="button" class="map-result-select">지도에서 위치 보기</button><button type="button" class="map-result-market">이 지역 실거래 흐름 보기</button></div>';
      card.querySelector(".map-result-select").addEventListener("click", () => selectPlace(item, index));
      card.querySelector(".map-result-market").addEventListener("click", (event) => showRegionalTransactions(item, event.currentTarget));
      resultsBox.append(card);
    });
  }
  function addResults(items) {
    clearMarkers();
    marketPanel.hidden = true;
    if (!items.length) {
      resultsBox.innerHTML = '<div class="map-empty">검색 결과가 없습니다. 단지명 대신 도로명 또는 지번 주소로 검색해 보세요.</div>';
      setStatus("검색 결과가 없습니다.", "error");
      return;
    }
    const bounds = new naver.maps.LatLngBounds();
    items.forEach((item) => {
      const position = new naver.maps.LatLng(Number(item.y), Number(item.x));
      bounds.extend(position);
      const marker = new naver.maps.Marker({ map, position, title: (item.title || item.address || "검색 위치").replace(/<[^>]*>/g, "") });
      const address = item.roadAddress || item.address || item.jibunAddress || "";
      const title = (item.title || address || "검색 위치").replace(/<[^>]*>/g, "");
      const content = '<div class="krei-map-info"><b>' + escapeHtml(title) + '</b><span>' + escapeHtml(address) + '</span></div>';
      naver.maps.Event.addListener(marker, "click", () => {
        infoWindow.setContent(content);
        infoWindow.open(map, marker);
      });
      markers.push(marker);
    });
    renderResults(items);
    if (items.length === 1) {
      map.setCenter(bounds.getCenter());
      map.setZoom(16);
      naver.maps.Event.trigger(markers[0], "click");
    } else {
      map.fitBounds(bounds, { top: 70, right: 50, bottom: 70, left: 50 });
    }
    setStatus(items.length + "개의 위치를 찾았습니다. 위치 또는 지역 실거래 흐름을 선택하세요.", "success");
  }
  function searchAddress(query) {
    if (!ready || !query.trim()) return;
    searchButton.disabled = true;
    setStatus("주소를 검색하고 있습니다.");
    naver.maps.Service.geocode({ query: query.trim() }, (resultStatus, response) => {
      searchButton.disabled = false;
      if (resultStatus !== naver.maps.Service.Status.OK) {
        setStatus("주소 검색에 실패했습니다. 잠시 후 다시 시도해 주세요.", "error");
        return;
      }
      const items = response.v2?.addresses || response.result?.items || [];
      addResults(items);
    });
  }
  async function initialize() {
    try {
      const response = await fetch("/api/map-config", { cache: "no-store" });
      const config = await response.json();
      if (!response.ok || !config.enabled || !config.clientId) {
        setStatus("네이버 지도 API 설정이 아직 필요합니다. 운영자가 Vercel에 NAVER_MAPS_CLIENT_ID를 등록하면 지도가 열립니다.", "error");
        byId("krei-map").innerHTML = '<div class="map-config-message"><b>지도 연결 준비 중</b><p>네이버 클라우드 플랫폼에서 Maps JavaScript API를 등록하고 Vercel 환경변수 NAVER_MAPS_CLIENT_ID를 설정해야 합니다.</p></div>';
        return;
      }
      const script = document.createElement("script");
      script.src = "https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=" + encodeURIComponent(config.clientId) + "&submodules=geocoder";
      script.onload = () => {
        map = new naver.maps.Map("krei-map", {
          center: new naver.maps.LatLng(36.5, 127.8),
          zoom: 7,
          minZoom: 6,
          maxZoom: 19,
          zoomControl: true,
          zoomControlOptions: { position: naver.maps.Position.TOP_RIGHT },
          mapTypeControl: true
        });
        infoWindow = new naver.maps.InfoWindow({ borderWidth: 0, backgroundColor: "#fff", anchorSize: new naver.maps.Size(10, 10), pixelOffset: new naver.maps.Point(0, -4) });
        ready = true;
        setStatus("전국 지도가 준비됐습니다. 아파트명이나 주소를 검색해 보세요.", "success");
        const initial = new URLSearchParams(location.search).get("q");
        if (initial) { queryInput.value = initial; searchAddress(initial); }
      };
      script.onerror = () => setStatus("네이버 지도 스크립트를 불러오지 못했습니다. Client ID와 웹 서비스 URL 등록을 확인해 주세요.", "error");
      document.head.append(script);
    } catch (error) {
      console.error("KREI map initialization failed:", error);
      setStatus("지도 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", "error");
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    searchAddress(queryInput.value);
  });
  initialize();
})();