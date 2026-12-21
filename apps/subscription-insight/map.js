(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const form = byId("map-search-form");
  const queryInput = byId("map-query");
  const searchButton = byId("map-search-button");
  const status = byId("map-status");
  const resultsBox = byId("map-results");
  let map = null;
  let markers = [];
  let infoWindow = null;
  let ready = false;

  function setStatus(message, kind) {
    status.textContent = message;
    status.dataset.kind = kind || "";
  }
  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }
  function clearMarkers() {
    markers.forEach((marker) => marker.setMap(null));
    markers = [];
  }
  function selectPlace(item, index) {
    const position = new naver.maps.LatLng(Number(item.y), Number(item.x));
    map.setCenter(position);
    map.setZoom(16);
    const marker = markers[index];
    if (marker) naver.maps.Event.trigger(marker, "click");
  }
  function renderResults(items) {
    resultsBox.replaceChildren();
    items.forEach((item, index) => {
      const address = item.roadAddress || item.address || item.jibunAddress || "주소 정보 없음";
      const name = item.title ? item.title.replace(/<[^>]*>/g, "") : address;
      const card = document.createElement("button");
      card.type = "button";
      card.className = "map-result-card";
      card.innerHTML = '<strong>' + escapeHtml(name) + '</strong><span>' + escapeHtml(address) + '</span><small>지도에서 위치 보기 →</small>';
      card.addEventListener("click", () => selectPlace(item, index));
      resultsBox.append(card);
    });
  }
  function addResults(items) {
    clearMarkers();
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
    setStatus(items.length + "개의 위치를 찾았습니다. 결과를 선택해 지도에서 확인하세요.", "success");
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