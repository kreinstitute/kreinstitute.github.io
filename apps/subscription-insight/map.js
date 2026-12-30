(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const form = byId("map-search-form"), queryInput = byId("map-query"), searchButton = byId("map-search-button");
  const status = byId("map-status"), resultsBox = byId("map-results"), marketPanel = byId("map-market-panel");
  const regionSelect = byId("map-apartment-region"), loadApartmentButton = byId("load-apartment-markers");
  const watchlistButton = byId("load-watchlist-apartments"), watchlistStatus = byId("map-watchlist-status");
  const heatmapProvinceSelect=byId("heatmap-province"),heatmapButton=byId("load-region-heatmap"),heatmapLegend=byId("map-heatmap-legend");
  const COMPLEX_LIST_STEP = 10;
  // 지도를 이 정도까지 확대하면 화면 가운데 시·군·구의 단지를 자동으로 불러온다. 동시에 띄우는 지역은 네 곳까지다.
  const AUTO_REGION_LEVEL=6,MAX_SHOWN_REGIONS=4,COMPLEX_LIST_VERSION="20261225-2";
  let map = null, markers = [], ready = false, geocoder = null, places = null, regionCodesPromise = null;
  let memberClient = null, currentMember = null;
  let heatmapCircles=[];
  let pricePins=[],activePricePin=null,pinTimer=0;
  const complexLayers=new Map(),complexFiles=new Map(),shownRegions=new Set();
  let activeLayer=null,showToken=0,autoRegion=true,complexListOpen=false,skipFollow=false,followTimer=0;
  const geocodeCache = new Map();
  const complexDetailCache = new Map();
  let activeInfoRequest = 0;

  // 카카오맵: 숫자가 클수록 더 넓게 보인다.
  const LEVEL={country:13,province:9,district:8,area:7,place:3,complex:2};
  const infoBox=byId("map-info"),infoBody=byId("map-info-body");
  function latLng(item) { return new kakao.maps.LatLng(Number(item.y),Number(item.x)); }
  function hasPosition(item) { return Boolean(item)&&item.x!==""&&item.y!==""&&Number.isFinite(Number(item.x))&&Number.isFinite(Number(item.y)); }
  function moveTo(position,level) { map.setLevel(level);map.setCenter(position); }
  function showMapOnPhone() { if(!workspace.classList.contains("is-full")&&window.matchMedia("(max-width:640px)").matches)byId("krei-map").scrollIntoView({block:"center"}); }
  function setInfo(content) { infoBody.innerHTML=content;infoBox.hidden=false;infoBox.scrollTop=0; }
  function closeInfo() { activeInfoRequest++;infoBox.hidden=true;infoBody.replaceChildren(); }
  byId("map-info-close").addEventListener("click",closeInfo);
  // 아이폰은 브라우저 전체화면 기능을 쓸 수 없어, 지도가 창을 꽉 채우는 방식으로 넓힌다.
  const fullButton=byId("map-full"),workspace=byId("map-workspace");
  let scrollBeforeFull=0;
  function setFullMap(full) {
    if(!map||workspace.classList.contains("is-full")===full)return;
    const center=map.getCenter();
    if(full)scrollBeforeFull=window.scrollY;
    workspace.classList.toggle("is-full",full);
    document.documentElement.classList.toggle("map-is-full",full);
    fullButton.textContent=full?"전체화면 닫기":"전체화면";fullButton.setAttribute("aria-pressed",String(full));
    map.relayout();map.setCenter(center);layoutPricePins();
    if(!full)window.scrollTo({top:scrollBeforeFull,behavior:"instant"});
  }
  fullButton.addEventListener("click",()=>setFullMap(!workspace.classList.contains("is-full")));
  document.addEventListener("keydown",(event)=>{if(event.key==="Escape")setFullMap(false);});
  // 이름표가 붙은 마커(content)와 기본 마커를 같은 방식으로 다룬다.
  function createPin(position,title,content) {
    const pin={position,open(){}};
    if(content) {
      const button=document.createElement("button");
      button.type="button";button.className="krei-pin";button.setAttribute("aria-label",title);button.innerHTML=content;
      button.addEventListener("click",()=>pin.open());
      pin.shape=new kakao.maps.CustomOverlay({map,position,content:button,clickable:true,xAnchor:0.5,yAnchor:1});
    } else {
      pin.shape=new kakao.maps.Marker({map,position,title,clickable:true});
      kakao.maps.event.addListener(pin.shape,"click",()=>pin.open());
    }
    pin.setMap=(target)=>pin.shape.setMap(target);
    return pin;
  }
  // 큰 단지와 거래가 있는 단지부터 겹치지 않는 만큼만 이름표로 보이고 나머지는 점으로 보인다.
  function complexScore(complex) { const deal=dealOf(complex);return (complex.households||0)+(deal.latest?300:0)+deal.count*5; }
  // 평형 구간은 전용면적(㎡, 반올림) 기준이고 complexes 파일의 구간 값과 같다.
  const AREA_BANDS=[{bit:1,name:"10평대 이하",range:"전용 40㎡ 이하"},{bit:2,name:"20평대",range:"전용 40~60㎡"},{bit:4,name:"30평대",range:"전용 60~85㎡"},{bit:8,name:"40평대",range:"전용 85~120㎡"},{bit:16,name:"50평 이상",range:"전용 120㎡ 초과"}];
  function areaBand(area) { return 1<<[40,60,85,120].filter(limit=>Math.round(area)>limit).length; }
  // 평형을 고르면 그 평형의 거래만, 아니면 단지 전체의 거래를 쓴다.
  function dealOf(complex) {
    const band=Number(filterInputs.area.value);
    return band?complex.deals?.get(band)||{count:0,latest:null}:complex;
  }
  function householdText(complex) { return complex.households?complex.households.toLocaleString("ko-KR")+"세대":"세대수 미확인"; }
  function createPricePin(complex,position) {
    const pin={position,score:0,shown:false,open(){}},button=document.createElement("button");
    button.type="button";button.className="krei-pin krei-price-pin is-dot";
    pin.update=()=>{
      const area=filterInputs.area.value;
      if(pin.area===area)return;
      const latest=dealOf(complex).latest,main=latest?formatPrice(latest.amount):householdText(complex);
      const label=[complex.name,householdText(complex),latest?"최근 거래 "+main:"최근 6개월 거래 없음"].join(" · ");
      pin.area=area;pin.score=complexScore(complex);
      button.classList.toggle("no-deal",!latest);button.setAttribute("aria-label",label);button.title=label;
      button.innerHTML='<div class="krei-price-marker"><b>'+escapeHtml(main)+'</b><span>'+escapeHtml(complex.name)+'</span></div>';
    };
    pin.update();
    button.addEventListener("click",()=>pin.open());
    pin.button=button;
    pin.shape=new kakao.maps.CustomOverlay({position,content:button,clickable:true,xAnchor:0,yAnchor:0});
    pin.show=(visible)=>{if(visible!==pin.shown){pin.shown=visible;pin.shape.setMap(visible?map:null);}};
    return pin;
  }
  function layoutPricePins() {
    if(!pricePins.length)return;
    const canvas=byId("krei-map"),projection=map.getProjection(),placed=[],halfWidth=66,height=48;
    const ordered=activePricePin?[activePricePin].concat(pricePins.filter(pin=>pin!==activePricePin)):pricePins;
    ordered.forEach((pin)=>{
      const point=projection.containerPointFromCoords(pin.position);
      const inView=point.x>=0&&point.y>=0&&point.x<=canvas.clientWidth&&point.y<=canvas.clientHeight+height;
      const labelled=inView&&!placed.some(other=>Math.abs(other.x-point.x)<halfWidth*2&&Math.abs(other.y-point.y)<height);
      if(labelled)placed.push(point);
      pin.button.classList.toggle("is-dot",!labelled);
      pin.shape.setZIndex(pin===activePricePin?3:labelled?2:1);
    });
  }
  // 주소 검색 결과의 법정동코드 앞 5자리가 실거래 조회에 쓰는 시·군·구 코드다.
  function addressItem(row) {
    const address=row.address||{},road=row.road_address||null;
    return {x:row.x,y:row.y,title:road?.building_name||"",roadAddress:road?.address_name||"",jibunAddress:address.address_name||"",address:row.address_name||"",
      lawdCode:String(address.b_code||"").slice(0,5)};
  }
  function placeItem(row) { return {x:row.x,y:row.y,title:row.place_name||"",roadAddress:row.road_address_name||"",jibunAddress:row.address_name||"",address:row.address_name||""}; }
  // "수원시영통구"처럼 붙어 있는 이름과 세종시 중복 표기를 주소 검색이 알아듣는 형태로 바꾼다.
  function searchableAddress(value) {
    return String(value||"").trim().replace(/^세종특별자치시 세종시/,"세종특별자치시").replace(/([가-힣]시)([가-힣]+구)(?=\s|$)/,"$1 $2");
  }
  function searchBy(call) {
    return new Promise((resolve,reject)=>call((rows,state)=>{
      const Status=kakao.maps.services.Status;
      if(state===Status.OK)resolve(rows);
      else if(state===Status.ZERO_RESULT)resolve([]);
      else reject(new Error("위치 검색에 실패했습니다. 잠시 후 다시 시도해 주세요."));
    }));
  }

  function setStatus(message, kind) { status.textContent = message; status.dataset.kind = kind || ""; }

  function setWatchlistStatus(message,kind) {
    watchlistStatus.textContent=message;
    watchlistStatus.dataset.kind=kind||"";
  }
  async function initializeMemberSession() {
    try {
      const response=await fetch("/api/member-config",{cache:"no-store"});
      const config=await response.json();
      if(!response.ok||!config.enabled||!window.supabase?.createClient) {
        setWatchlistStatus(config.message||"회원 기능 설정 후 관심목록을 이용할 수 있습니다.","error");
        watchlistButton.disabled=true;
        return;
      }
      memberClient=window.supabase.createClient(config.url,config.anonKey,{
        auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
      });
      const {data,error}=await memberClient.auth.getSession();
      if(error)throw error;
      currentMember=data.session?.user||null;
      watchlistButton.disabled=!currentMember;
      setWatchlistStatus(currentMember
        ?"로그인된 회원의 관심 아파트·지역을 불러올 수 있습니다."
        :"관심 아파트·지역을 보려면 준회원 로그인이 필요합니다.");
      memberClient.auth.onAuthStateChange((_event,session)=>{
        currentMember=session?.user||null;
        watchlistButton.disabled=!currentMember;
        setWatchlistStatus(currentMember
          ?"로그인된 회원의 관심 아파트를 불러올 수 있습니다."
          :"관심 아파트를 보려면 준회원 로그인이 필요합니다.");
      });
    } catch(error) {
      console.error("KREI map member session initialization failed:",error);
      setWatchlistStatus("회원 로그인 정보를 확인하지 못했습니다. 다시 접속해 주세요.","error");
      watchlistButton.disabled=true;
    }
  }
  async function loadWatchlistPins() {
    if(!memberClient||!currentMember) {
      setWatchlistStatus("관심 아파트·지역을 보려면 먼저 로그인해 주세요.","error");
      return;
    }
    if(!ready) {
      setWatchlistStatus("지도가 준비된 뒤 다시 시도해 주세요.","error");
      return;
    }
    watchlistButton.disabled=true;
    watchlistButton.textContent="관심목록 불러오는 중…";
    clearMarkers();autoRegion=false;
    marketPanel.hidden=true;
    resultsBox.innerHTML='<div class="map-empty">회원 관심목록과 주소 위치를 확인하고 있습니다.</div>';
    setStatus("나의 관심 아파트와 지역을 불러오고 있습니다.");
    try {
      const {data,error}=await memberClient.from("member_watchlist")
        .select("id,item_type,name,region,address,memo,created_at")
        .eq("user_id",currentMember.id)
        .order("created_at",{ascending:false})
        .limit(100);
      if(error) {
        if(error.code==="42P01"||/member_watchlist|relation .* does not exist/i.test(error.message||""))
          throw new Error("관심목록 DB 설정이 필요합니다. 저장소의 supabase/watchlist.sql을 Supabase에서 실행해 주세요.");
        throw error;
      }
      const items=data||[];
      const apartments=items.filter(item=>item.item_type==="apartment");
      const regions=items.filter(item=>item.item_type==="region");
      if(!items.length) {
        resultsBox.innerHTML='<div class="map-empty">저장된 관심 아파트·지역이 없습니다. 회원 페이지에서 먼저 등록해 주세요.</div>';
        setWatchlistStatus("저장된 관심 아파트·지역이 없습니다.");
        setStatus("표시할 관심목록이 없습니다.");
        return;
      }
      const bounds=new kakao.maps.LatLngBounds();
      const rendered=[];
      let apartmentLocated=0,regionLocated=0,missingAddress=0,apartmentNotFound=0,regionNotFound=0;
      for(const item of items) {
        const isRegion=item.item_type==="region";
        if(!isRegion&&!item.address) {
          missingAddress++;
          rendered.push({item,marker:null,reason:"주소 미등록"});
          continue;
        }
        const query=isRegion?item.name:[item.region,item.address].filter(Boolean).join(" ");
        const geo=await geocodeAddress(query);
        if(!hasPosition(geo)) {
          if(isRegion)regionNotFound++;else apartmentNotFound++;
          rendered.push({item,marker:null,reason:isRegion?"지역 대표 위치 검색 실패":"주소 좌표 검색 실패"});
          continue;
        }
        const position=latLng(geo);
        bounds.extend(position);
        const markerClass=isRegion?"krei-region-watchlist-marker":"krei-watchlist-marker";
        const label=isRegion?"관심 지역":"관심 아파트";
        const markerContent='<div class="'+markerClass+'"><b>★ '+label+'</b><span>'+escapeHtml(item.name)+'</span></div>';
        const marker=createPin(position,label+" · "+item.name,markerContent);
        const locationText=isRegion
          ?'<small>시·군·구의 대표 위치입니다. 행정구역 경계와 정확히 일치하지 않습니다.</small>'
          :'<small>회원 관심목록에 저장된 주소 위치입니다.</small>';
        const info='<div class="krei-map-info krei-watchlist-info"><b>'+escapeHtml(item.name)+'</b>'+
          '<span>'+escapeHtml(item.region||"")+'</span>'+
          (item.address?'<span>'+escapeHtml(item.address)+'</span>':"")+
          (item.memo?'<small>'+escapeHtml(item.memo)+'</small>':"")+
          locationText+'</div>';
        showInfo(marker,info);
        markers.push(marker);
        rendered.push({item,marker,reason:""});
        if(isRegion)regionLocated++;else apartmentLocated++;
      }
      resultsBox.replaceChildren();
      rendered.forEach(({item,marker,reason})=>{
        const isRegion=item.item_type==="region";
        const card=document.createElement("article");
        card.className="map-result-card map-watchlist-card";
        const title=document.createElement("strong");title.textContent=item.name;card.append(title);
        const subtitle=document.createElement("span");
        subtitle.textContent=isRegion?"관심 지역 · "+(item.region||item.name):[item.region,item.address].filter(Boolean).join(" ");
        card.append(subtitle);
        if(item.memo){const memo=document.createElement("small");memo.textContent=item.memo;card.append(memo);}
        if(marker) {
          const focus=document.createElement("button");
          focus.type="button";focus.className="map-watchlist-focus";
          focus.textContent=isRegion?"지도에서 대표 위치 보기":"지도에서 위치 보기";
          focus.addEventListener("click",()=>{moveTo(marker.position,isRegion?LEVEL.area:LEVEL.complex);marker.open();showMapOnPhone();});
          card.append(focus);
        } else {
          const note=document.createElement("small");note.className="map-watchlist-missing";
          note.textContent=reason+(isRegion?" · 지역명을 확인해 주세요.":" · 회원 페이지에서 주소를 추가해 주세요.");
          card.append(note);
        }
        if(isRegion) {
          const marketButton=document.createElement("button");
          marketButton.type="button";marketButton.className="map-watchlist-market";
          marketButton.textContent="지역 실거래 흐름 보기";
          marketButton.addEventListener("click",()=>showRegionalTransactions({address:item.name},marketButton));
          card.append(marketButton);
        }
        resultsBox.append(card);
      });
      const located=apartmentLocated+regionLocated;
      if(located===1) {
        const onlyRegion=regionLocated===1;
        moveTo(markers[0].position,onlyRegion?LEVEL.area:LEVEL.place);
      } else if(located>1) {
        map.setBounds(bounds,90,60,40,60);
      }
      const summary="아파트 "+apartmentLocated+"/"+apartments.length+"개 · 지역 "+regionLocated+"/"+regions.length+"개를 지도에 표시했습니다.";
      const warnings=[];
      if(missingAddress)warnings.push("주소 미등록 아파트 "+missingAddress+"개");
      if(apartmentNotFound)warnings.push("아파트 좌표 검색 실패 "+apartmentNotFound+"개");
      if(regionNotFound)warnings.push("지역 대표 위치 검색 실패 "+regionNotFound+"개");
      setWatchlistStatus(summary+(warnings.length?" "+warnings.join(" · ")+".":""),located?"success":"error");
      setStatus(summary,located?"success":"error");
    } catch(error) {
      console.error("KREI map watchlist load failed:",error);
      resultsBox.innerHTML='<div class="map-empty">'+escapeHtml(error.message||"관심목록을 불러오지 못했습니다.")+'</div>';
      setWatchlistStatus(error.message||"관심목록을 불러오지 못했습니다.","error");
      setStatus("관심목록을 지도에 표시하지 못했습니다.","error");
    } finally {
      watchlistButton.disabled=!currentMember;
      watchlistButton.textContent="관심목록 지도에 표시";
    }
  }
  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  }
  function normalize(value) { return String(value || "").normalize("NFKC").replace(/[\s\u00a0]/g, "").toLowerCase(); }
  function clearHeatmapCircles() {
    heatmapCircles.forEach(circle=>circle.setMap(null));
    heatmapCircles=[];
    if(heatmapLegend)heatmapLegend.hidden=true;
  }
  function clearMarkers() {
    markers.forEach((marker) => marker.setMap(null)); markers = [];
    showToken++;shownRegions.clear();activeLayer=null;activePricePin=null;autoRegion=true;complexListOpen=false;
    refreshPins();updateComplexCount();clearHeatmapCircles();closeInfo();
  }
  function formatPrice(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return "가격 자료 없음";
    if (value >= 10000) return (Math.round(value / 1000) / 10).toLocaleString("ko-KR", {maximumFractionDigits:1}) + "억원";
    return Math.round(value).toLocaleString("ko-KR") + "만원";
  }
  function formatUnitPrice(value) { return value == null ? "자료 없음" : Math.round(value).toLocaleString("ko-KR") + "만원/㎡"; }
  async function getRegionCodes() {
    if (!regionCodesPromise) regionCodesPromise = fetch("./region-codes.json", {cache:"force-cache"}).then((response) => {
      if (!response.ok) throw new Error("지역코드 목록을 불러오지 못했습니다.");
      return response.json();
    });
    return regionCodesPromise;
  }
  async function populateRegionSelect() {
    try {
      const rows = await getRegionCodes(), fragment = document.createDocumentFragment();
      rows.forEach((row) => { const option=document.createElement("option"); option.value=row.lawd_cd; option.textContent=row.region_name; fragment.append(option); });
      regionSelect.append(fragment);
    } catch (error) { console.error(error); setStatus("지역 목록을 불러오지 못했습니다. 페이지를 새로고침해 주세요.","error"); }
  }
  async function populateHeatmapProvince() {
    try {
      const rows=await getRegionCodes();
      const provinces=Array.from(new Set(rows.map(row=>String(row.region_name||"").split(/\s+/)[0]).filter(Boolean))).sort((a,b)=>a.localeCompare(b,"ko"));
      const fragment=document.createDocumentFragment();
      provinces.forEach(name=>{
        const option=document.createElement("option");option.value=name;option.textContent=name;fragment.append(option);
      });
      heatmapProvinceSelect.append(fragment);
    } catch(error) {
      console.error("KREI heatmap region list failed:",error);
    }
  }
  async function resolveRegion(item) {
    const address=item.roadAddress||item.address||item.jibunAddress||"", addressKey=normalize(address);
    const elements=(item.addressElements||[]).map((element)=>element.longName||"").filter(Boolean), elementKey=normalize(elements.join(" "));
    const candidates=await getRegionCodes();
    const exact=candidates.find((entry)=>normalize(entry.region_name)===addressKey);
    if(exact)return exact;
    const code=item.lawdCode||(address?(await geocodeAddress(address))?.lawdCode:"");
    const byLawdCode=code&&candidates.find((entry)=>entry.lawd_cd===code);
    if(byLawdCode)return byLawdCode;
    const matches=candidates.filter((entry)=>{const key=normalize(entry.region_name);return addressKey.includes(key)||elementKey.includes(key);}).sort((a,b)=>normalize(b.region_name).length-normalize(a.region_name).length);
    if(matches.length)return matches[0];
    const district=elements.find((name)=>/[시군구]$/.test(name));
    if(!district)return null;
    const fallback=candidates.filter((entry)=>normalize(entry.region_name).endsWith(normalize(district)));
    return fallback.length===1?fallback[0]:null;
  }
  function showInfo(marker, content) {
    marker.open=()=>{activeInfoRequest++;setInfo(content);};
  }
  function fetchComplexDetail(complex, regionCode, regionName) {
    const cacheKey=[regionCode,normalize(complex.name),normalize(complex.umdName),normalize(complex.jibun)].join("|");
    if(complexDetailCache.has(cacheKey))return complexDetailCache.get(cacheKey);
    const common={lawdCode:regionCode,months:"12",regionName,aptName:complex.name,umdName:complex.umdName,jibun:complex.jibun};
    // 최근 거래가 없던 단지는 거래자료의 단지명을 모르므로, 그 지번에 단지가 하나뿐이면 지번으로 찾는다.
    if(!complex.latest&&complex.onlyOnLot)common.lotMatch="true";
    const saleParams=new URLSearchParams(Object.assign({market:"sale-detail"},common));
    const rentParams=new URLSearchParams(Object.assign({market:"rent"},common));
    const load=async params=>{
      const response=await fetch("/api/market-insight?"+params.toString(),{cache:"no-store"});
      const payload=await response.json();
      if(!response.ok)throw new Error(payload.message||"거래자료를 불러오지 못했습니다.");
      return payload;
    };
    const request=Promise.all([
      load(saleParams),
      load(rentParams).then(payload=>({payload,error:null})).catch(error=>({payload:null,error}))
    ]).then(([sale,rentResult])=>({
      sale,
      rent:rentResult.payload,
      rentError:rentResult.error
    }));
    complexDetailCache.set(cacheKey,request);
    request.catch(()=>complexDetailCache.delete(cacheKey));
    return request;
  }
  function calculateInvestmentMetrics(data,params) {
    const price=Number(data.price)||0;
    const mode=params.mode;
    const hasJeonse=Number(data.jeonseCount)>0&&Number(data.jeonseDeposit)>0;
    const hasMonthly=Number(data.monthlyCount)>0&&Number(data.monthlyRent)>0;
    const hasRent=mode==="jeonse"?hasJeonse:hasMonthly;
    if(price<=0||!hasRent)return {valid:false,reason:"해당 평형의 매매·임대 신고 표본이 부족해 계산할 수 없습니다."};
    const ltv=Math.max(0,Math.min(90,Number(params.ltv)||0));
    const rate=Math.max(0,Math.min(30,Number(params.rate)||0));
    const costs=Math.max(0,Number(params.cost)||0);
    const monthlyExpense=Math.max(0,Number(params.expense)||0);
    const loan=price*ltv/100;
    const tenantDeposit=mode==="jeonse"?Number(data.jeonseDeposit):Number(data.monthlyDeposit);
    const monthlyRent=mode==="monthly"?Number(data.monthlyRent):0;
    const equity=price+costs-loan-tenantDeposit;
    const monthlyInterest=loan*rate/1200;
    const monthlyCashflow=monthlyRent-monthlyInterest-monthlyExpense;
    const annualYield=equity>0?monthlyCashflow*12/equity*100:null;
    const downsideBuffer=equity>0?equity/price*100:null;
    return {valid:true,price,tenantDeposit,loan,equity,monthlyRent,monthlyInterest,monthlyExpense,monthlyCashflow,annualYield,downsideBuffer,mode};
  }
  function formatSignedPrice(amount) {
    const absolute=formatPrice(Math.abs(amount));
    return amount>0?"+"+absolute:amount<0?"-"+absolute:absolute;
  }
  function renderInvestmentCalculator(areaKeys,saleByArea,rentByArea) {
    const usable=areaKeys.map(areaKey=>{
      const sale=saleByArea.get(areaKey),rent=rentByArea.get(areaKey)||{};
      return {areaKey,price:Number(sale?.medianDealAmount)||0,
        jeonseDeposit:Number(rent.jeonseMedianDeposit)||0,jeonseCount:Number(rent.jeonseCount)||0,
        monthlyDeposit:Number(rent.monthlyMedianDeposit)||0,monthlyRent:Number(rent.monthlyMedianRent)||0,
        monthlyCount:Number(rent.monthlyCount)||0,transactionCount:Number(sale?.transactionCount)||0};
    }).filter(row=>row.price>0&&(row.jeonseCount>0||row.monthlyCount>0))
      .sort((a,b)=>b.transactionCount-a.transactionCount||a.areaKey-b.areaKey);
    if(!usable.length) return '<section class="krei-roi-calculator"><h4>투자금·임대 현금흐름 계산기</h4><p class="krei-detail-empty">계산에 사용할 동일 면적의 매매·전월세 신고 표본이 아직 없습니다.</p></section>';
    const first=usable[0],defaultMode=first.jeonseCount>0?"jeonse":"monthly";
    const hasAnyJeonse=usable.some(row=>row.jeonseCount>0&&row.jeonseDeposit>0);
    const hasAnyMonthly=usable.some(row=>row.monthlyCount>0&&row.monthlyRent>0);
    const options=usable.map(row=>{
      const hasJeonse=row.jeonseCount>0&&row.jeonseDeposit>0;
      const hasMonthly=row.monthlyCount>0&&row.monthlyRent>0;
      return '<option value="'+row.areaKey+'" data-price="'+row.price+'" data-jeonse-deposit="'+row.jeonseDeposit+
        '" data-jeonse-count="'+row.jeonseCount+'" data-monthly-deposit="'+row.monthlyDeposit+
        '" data-monthly-rent="'+row.monthlyRent+'" data-monthly-count="'+row.monthlyCount+
        '" data-has-jeonse="'+hasJeonse+'" data-has-monthly="'+hasMonthly+'"'+(row.areaKey===first.areaKey?" selected":"")+
        '>전용 '+row.areaKey+'㎡ · 매매 '+escapeHtml(formatPrice(row.price))+'</option>';
    }).join("");
    const initial=calculateInvestmentMetrics(first,{mode:defaultMode,ltv:50,rate:4,cost:0,expense:0});
    const output=(key,value)=>'<div><small>'+key+'</small><strong data-roi-result="'+key+'">'+value+'</strong></div>';
    const monthlyCash=initial.valid?formatSignedPrice(initial.monthlyCashflow):"자료 부족";
    const yieldText=initial.valid&&initial.annualYield!=null?initial.annualYield.toFixed(2)+"%":"계산 불가";
    const bufferText=initial.valid&&initial.downsideBuffer!=null?initial.downsideBuffer.toFixed(1)+"%":"계산 불가";
    const equityText=initial.valid&&initial.equity>0?formatPrice(initial.equity):"조달구조 확인";
    const depositText=initial.valid?formatPrice(initial.tenantDeposit):"자료 부족";
    const note=initial.valid&&initial.equity<=0
      ?"계산상 대출과 임차보증금이 매입원가를 충당합니다. 임차보증금 반환 의무와 만기 유동성을 별도로 점검하세요."
      :"대출 원리금 중 이자만 반영했습니다. 세금·공실·수선비·원금상환은 별도 입력 또는 별도 검토가 필요합니다.";
    return '<section class="krei-roi-calculator" data-roi-calculator><div class="krei-roi-heading"><h4>투자금·임대 현금흐름 계산기</h4><span>간편 시뮬레이션</span></div>'+
      '<div class="krei-roi-inputs"><label>전용면적<select data-roi-area>'+options+'</select></label>'+
      '<label>임대 방식<select data-roi-mode><option value="jeonse"'+(defaultMode==="jeonse"?" selected":"")+(hasAnyJeonse?"":" disabled")+'>전세</option><option value="monthly"'+(defaultMode==="monthly"?" selected":"")+(hasAnyMonthly?"":" disabled")+'>월세</option></select></label>'+
      '<label>대출비율 (%)<input type="number" data-roi-ltv min="0" max="90" step="1" value="50" inputmode="decimal"></label>'+
      '<label>연 대출금리 (%)<input type="number" data-roi-rate min="0" max="30" step="0.1" value="4.0" inputmode="decimal"></label>'+
      '<label>취득·중개·수리비 (만원)<input type="number" data-roi-cost min="0" step="100" value="0" inputmode="numeric"></label>'+
      '<label>월 보유·관리비 (만원)<input type="number" data-roi-expense min="0" step="1" value="0" inputmode="numeric"></label></div>'+
      '<div class="krei-roi-results">'+output("매매 중위가",formatPrice(first.price))+
      output("임차보증금",depositText)+output("예상 대출금",initial.valid?formatPrice(initial.loan):"계산 불가")+
      output("필요 자기자본",equityText)+output("월 순현금흐름",monthlyCash)+
      output("자기자본 현금수익률(연)",yieldText)+output("매매가 하락 여력",bufferText)+'</div>'+
      '<p class="krei-roi-note" data-roi-note>'+escapeHtml(note)+'</p>'+
      '<p class="krei-roi-footnote">초기 가정: 대출비율 50%, 연이율 4.0% (수정 가능). 단위: 만원. 최근 12개월 동일 면적 구간의 신고 중위값을 사용합니다. 전세·월세 보증금은 반환 의무가 있는 부채 성격의 자금이며, 이 계산은 이를 투입자금 차감으로 단순 반영합니다. 실제 대출 가능액·세금·거래비용·수익을 보장하지 않습니다.</p></section>';
  }
  function updateInvestmentCalculator(root) {
    const areaSelect=root.querySelector("[data-roi-area]"),option=areaSelect?.selectedOptions?.[0];
    if(!option)return;
    const data={price:Number(option.dataset.price),jeonseDeposit:Number(option.dataset.jeonseDeposit),
      jeonseCount:Number(option.dataset.jeonseCount),monthlyDeposit:Number(option.dataset.monthlyDeposit),
      monthlyRent:Number(option.dataset.monthlyRent),monthlyCount:Number(option.dataset.monthlyCount)};
    const modeSelect=root.querySelector("[data-roi-mode]");
    const hasJeonse=data.jeonseCount>0&&data.jeonseDeposit>0;
    const hasMonthly=data.monthlyCount>0&&data.monthlyRent>0;
    const jeonseOption=modeSelect?.querySelector('option[value="jeonse"]');
    const monthlyOption=modeSelect?.querySelector('option[value="monthly"]');
    if(jeonseOption)jeonseOption.disabled=!hasJeonse;
    if(monthlyOption)monthlyOption.disabled=!hasMonthly;
    if(modeSelect&&modeSelect.value==="jeonse"&&!hasJeonse&&hasMonthly)modeSelect.value="monthly";
    if(modeSelect&&modeSelect.value==="monthly"&&!hasMonthly&&hasJeonse)modeSelect.value="jeonse";
    const params={mode:modeSelect?.value||"jeonse",
      ltv:root.querySelector("[data-roi-ltv]")?.value,rate:root.querySelector("[data-roi-rate]")?.value,
      cost:root.querySelector("[data-roi-cost]")?.value,expense:root.querySelector("[data-roi-expense]")?.value};
    const result=calculateInvestmentMetrics(data,params);
    const put=(key,value)=>{const node=root.querySelector('[data-roi-result="'+key+'"]');if(node)node.textContent=value;};
    if(!result.valid) {
      put("임차보증금","자료 부족");put("예상 대출금","계산 불가");put("필요 자기자본","계산 불가");
      put("월 순현금흐름","계산 불가");put("자기자본 현금수익률(연)","계산 불가");put("매매가 하락 여력","계산 불가");
      const note=root.querySelector("[data-roi-note]");if(note)note.textContent=result.reason;
      return;
    }
    put("매매 중위가",formatPrice(result.price));put("임차보증금",formatPrice(result.tenantDeposit));
    put("예상 대출금",formatPrice(result.loan));
    put("필요 자기자본",result.equity>0?formatPrice(result.equity):"0원 이하 · 조달구조 확인");
    put("월 순현금흐름",formatSignedPrice(result.monthlyCashflow));
    put("자기자본 현금수익률(연)",result.annualYield==null?"계산 불가":result.annualYield.toFixed(2)+"%");
    put("매매가 하락 여력",result.downsideBuffer==null?"계산 불가":result.downsideBuffer.toFixed(1)+"%");
    const note=root.querySelector("[data-roi-note]");
    if(note)note.textContent=result.equity<=0
      ?"계산상 대출과 임차보증금이 매입원가를 충당합니다. 임차보증금 반환 의무와 만기 유동성을 별도로 점검하세요."
      :"대출 이자만 반영했습니다. 세금·공실·수선비·원금상환은 별도 입력 또는 별도 검토가 필요합니다.";
  }
  function renderComplexDetail(complex,payload,rentPayload,rentError) {
    const stats=payload.apartmentStats||{};
    const rows=payload.rows||[];
    const available=rows.filter((row)=>row.count>0&&row.medianPricePerSqm!=null);
    const maxPrice=Math.max(1,...available.map((row)=>Number(row.medianPricePerSqm)||0));
    const trend=available.length?available.map((row)=>{
      const width=Math.max(3,Math.min(100,Math.round(Number(row.medianPricePerSqm)/maxPrice*100)));
      return '<div class="krei-detail-trend-row"><span>'+escapeHtml(row.month)+'</span><div class="krei-detail-trend-track"><i style="width:'+width+'%"></i></div><b>'+escapeHtml(formatUnitPrice(row.medianPricePerSqm))+'</b><small>'+row.count+'건</small></div>';
    }).join(""):'<p class="krei-detail-empty">최근 12개월 월별 가격 표본이 충분하지 않습니다.</p>';
    const areaStats=Array.isArray(payload.areaStats)?payload.areaStats:[];
    const rentAreaStats=Array.isArray(rentPayload?.rentAreaStats)?rentPayload.rentAreaStats:[];
    const saleByArea=new Map(areaStats.map(row=>[row.areaKey,row]));
    const rentByArea=new Map(rentAreaStats.map(row=>[row.areaKey,row]));
    const areaKeys=Array.from(new Set([...saleByArea.keys(),...rentByArea.keys()])).sort((a,b)=>a-b);
    const tenureComparison=areaKeys.length
      ?'<h4>평형별 매매·전세·월세 비교</h4><div class="krei-tenure-comparison">'+areaKeys.map(areaKey=>{
        const sale=saleByArea.get(areaKey),rent=rentByArea.get(areaKey);
        const salePrice=sale?.medianDealAmount;
        const jeonseDeposit=rent?.jeonseMedianDeposit;
        const jeonseRatio=salePrice>0&&jeonseDeposit!=null?(jeonseDeposit/salePrice*100):null;
        const saleText=sale?formatPrice(salePrice)+" · "+sale.transactionCount+"건":"자료 없음";
        const jeonseText=rent?.jeonseCount?formatPrice(jeonseDeposit)+" · "+rent.jeonseCount+"건":"자료 없음";
        const monthlyText=rent?.monthlyCount
          ?formatPrice(rent.monthlyMedianDeposit)+" / 월 "+formatPrice(rent.monthlyMedianRent)+" · "+rent.monthlyCount+"건"
          :"자료 없음";
        return '<article class="krei-tenure-area"><div class="krei-tenure-heading"><b>전용 '+areaKey+'㎡</b><span>매매·전월세 계약 신고 기준</span></div>'+
          '<div class="krei-tenure-row"><span>매매 중위가</span><strong>'+escapeHtml(saleText)+'</strong></div>'+
          '<div class="krei-tenure-row"><span>전세 보증금</span><strong>'+escapeHtml(jeonseText)+'</strong></div>'+
          '<div class="krei-tenure-row"><span>전세가율</span><strong>'+(jeonseRatio==null?"비교 자료 부족":jeonseRatio.toFixed(1)+"%")+'</strong></div>'+
          '<div class="krei-tenure-row"><span>월세 보증금 / 월세</span><strong>'+escapeHtml(monthlyText)+'</strong></div></article>';
      }).join("")+'</div><p class="krei-detail-area-note">전용면적을 1㎡ 단위로 반올림한 최근 12개월 신고자료의 중위값입니다. 전세가율은 같은 면적 구간의 매매·전세 중위값을 나눈 참고치로, 동일 세대의 담보가치나 보증금 안전성을 뜻하지 않습니다.</p>'
      :'<h4>평형별 매매·전세·월세 비교</h4><p class="krei-detail-empty">비교할 거래 표본이 없습니다.</p>';
    const investmentCalculator=renderInvestmentCalculator(areaKeys,saleByArea,rentByArea);
    const rentStats=rentPayload?.rentStats||{};
    const rentRows=Array.isArray(rentPayload?.rows)?rentPayload.rows:[];
    const availableRentMonths=rentRows.filter(row=>row.count>0);
    const rentTrend=availableRentMonths.length?availableRentMonths.map(row=>
      '<div class="krei-rent-trend-row"><span>'+escapeHtml(row.month)+'</span><b>전세 '+Number(row.jeonseCount||0)+'건</b><b>월세 '+Number(row.monthlyCount||0)+'건</b><small>보증금 중위 '+escapeHtml(formatPrice(row.medianJeonseDeposit))+" / 월세보증금 "+escapeHtml(formatPrice(row.medianMonthlyDeposit))+' · 월세 중위 '+escapeHtml(formatPrice(row.medianMonthlyRent))+'</small></div>'
    ).join(""):'<p class="krei-detail-empty">최근 12개월 매칭 전월세 신고자료가 없습니다.</p>';
    const rentTransactions=(rentPayload?.transactions||[]).slice(0,4);
    const rentTransactionList=rentTransactions.length?rentTransactions.map(tx=>{
      const isJeonse=Number(tx.monthlyRent)===0;
      const amountText=isJeonse?"전세 "+formatPrice(tx.deposit):"월세 "+formatPrice(tx.deposit)+" / "+formatPrice(tx.monthlyRent);
      const contractExtra=[tx.contractType,tx.contractTerm,tx.useRRRight==="Y"?"갱신요구권 사용":""].filter(Boolean).join(" · ");
      return '<div class="krei-detail-transaction"><span>'+escapeHtml(tx.dealDate)+'</span><b>'+escapeHtml(amountText)+'</b><small>전용 '+escapeHtml(String(tx.area))+'㎡ · '+escapeHtml(String(tx.floor||"-"))+'층'+(contractExtra?" · "+escapeHtml(contractExtra):"")+'</small></div>';
    }).join(""):'<p class="krei-detail-empty">표시할 전월세 거래내역이 없습니다.</p>';
    const rentNotice=rentError
      ?'<p class="krei-detail-warning">전월세 자료를 불러오지 못했습니다. 전월세 API 이용 신청 및 MOLIT_RENT_SERVICE_KEY 설정을 확인해 주세요. ('+escapeHtml(rentError.message||"조회 오류")+')</p>'
      :(rentPayload?.dataCoverage?.complete===false?'<p class="krei-detail-warning">일부 월은 전월세 API 조회 한도에 도달해 거래가 누락됐을 수 있습니다.</p>':"");
    const rentSummary=rentPayload
      ?'<div class="krei-rent-kpis"><div><small>전세 신고</small><strong>'+Number(rentStats.jeonseCount||0).toLocaleString("ko-KR")+'건</strong><span>'+escapeHtml(formatPrice(rentStats.medianJeonseDeposit))+'</span></div><div><small>월세 신고</small><strong>'+Number(rentStats.monthlyCount||0).toLocaleString("ko-KR")+'건</strong><span>'+escapeHtml(formatPrice(rentStats.medianMonthlyRent))+' / 월</span></div></div>'
      :'<p class="krei-detail-empty">전월세 통계를 표시할 수 없습니다.</p>';
    const transactions=(payload.transactions||[]).slice(0,6);
    const transactionList=transactions.length?transactions.map((tx)=>
      '<div class="krei-detail-transaction"><span>'+escapeHtml(tx.dealDate)+'</span><b>'+escapeHtml(formatPrice(tx.amount))+'</b><small>전용 '+escapeHtml(String(tx.area))+'㎡ · '+escapeHtml(String(tx.floor||"-"))+'층</small></div>'
    ).join(""):'<p class="krei-detail-empty">조회된 거래내역이 없습니다.</p>';
    const lowest=stats.lowestPricePerSqm,highest=stats.highestPricePerSqm;
    const range=lowest&&highest
      ?'<div class="krei-detail-range"><span>최저 '+escapeHtml(formatUnitPrice(lowest.unitPricePerSqm))+'</span><span>최고 '+escapeHtml(formatUnitPrice(highest.unitPricePerSqm))+'</span></div>':"";
    const coverage=payload.dataCoverage?.complete===false
      ?'<p class="krei-detail-warning">일부 월은 국토부 API 조회 한도에 도달해 거래가 누락됐을 수 있습니다.</p>':"";
    return '<div class="krei-complex-detail"><div class="krei-detail-title"><b>'+escapeHtml(complex.name)+'</b><span>'+escapeHtml(complex.address)+'</span><span>'+escapeHtml(complexFacts(complex))+'</span></div>'+
      '<div class="krei-detail-kpis"><div><small>최근 12개월 조회 거래</small><strong>'+Number(stats.count||0).toLocaleString("ko-KR")+'건</strong></div><div><small>㎡당 중위 단가</small><strong>'+escapeHtml(formatUnitPrice(stats.medianPricePerSqm))+'</strong></div></div>'+
      range+tenureComparison+investmentCalculator+'<h4>월별 매매 단가 흐름</h4><div class="krei-detail-trend">'+trend+'</div>'+
      '<h4>최근 매매 거래</h4><div class="krei-detail-transactions">'+transactionList+'</div>'+coverage+
      '<h4>최근 12개월 전월세 현황</h4>'+rentSummary+
      '<h4>월별 전월세 흐름</h4><div class="krei-rent-trend">'+rentTrend+'</div>'+
      '<h4>최근 전월세 거래</h4><div class="krei-detail-transactions">'+rentTransactionList+'</div>'+rentNotice+
      '<p class="krei-detail-footnote">매매·전월세 신고자료는 같은 단지명·읍면동·지번으로 매칭한 최근 12개월 자료입니다. 면적 구간은 1㎡ 단위 반올림이며, 전세가율은 동일 면적 구간 중위값의 단순 비교입니다. 시세·감정평가·보증금 반환 가능성을 보장하지 않습니다.</p></div>';
  }
  // 내 집 마련 설계에서 계산한 예산(이 브라우저에만 저장)과 같은 지역일 때 단지 가격을 견준다.
  function renderBudget(sale,regionCode) {
    let saved=null;try{saved=JSON.parse(localStorage.getItem("krei.homeplanner.budget.v1")||"null");}catch(_){/* 저장소를 쓸 수 없는 브라우저 */}
    const areas=(sale?.areaStats||[]).filter(row=>Number(row.medianDealAmount)>0);
    const link='<p class="krei-detail-footnote"><a href="./planner.html">내 집 마련 설계</a>에서 이 지역의 예산을 계산하면 여기에서 바로 비교할 수 있습니다.</p>';
    const max=Number(saved?.max)||0;
    if(!areas.length)return "";
    if(!max||saved.code!==regionCode)return link;
    const low=Number(saved.low)||null,high=Number(saved.high)||null;
    const judge=price=>price>max?"예산 범위 초과":high&&price>high?"추가 자금 확보 필요":low&&price>low?"예산 상단에 가까움":"예산 내 구매 검토 가능";
    return '<div class="krei-complex-detail"><h4>내 예산과 비교</h4>'+areas.map(row=>'<div class="krei-tenure-row"><span>전용 '+Number(row.areaKey)+'㎡ 중위 '+escapeHtml(formatPrice(row.medianDealAmount))+'</span><strong>'+judge(Number(row.medianDealAmount))+'</strong></div>').join("")+
      '<p class="krei-detail-footnote">'+escapeHtml(String(saved.date||""))+' 계산 기준. 구매 가능 금액 '+escapeHtml(formatPrice(max))+(high?', 권장 예산 상단 '+escapeHtml(formatPrice(high)):"")+'. 대출 승인을 뜻하지 않습니다.</p></div>';
  }
  function showComplexInfo(complex,marker,regionCode,regionName) {
    marker.open=()=>{
      const requestId=++activeInfoRequest;
      activePricePin=marker;layoutPricePins();
      setInfo('<div class="krei-complex-loading"><b>'+escapeHtml(complex.name)+'</b><span>최근 12개월 실거래 상세를 조회하고 있습니다…</span></div>');
      fetchComplexDetail(complex,regionCode,regionName).then((payload)=>{
        if(requestId!==activeInfoRequest)return;
        setInfo(renderComplexDetail(complex,payload.sale,payload.rent,payload.rentError)+renderBudget(payload.sale,regionCode));
      }).catch((error)=>{
        if(requestId!==activeInfoRequest)return;
        setInfo('<div class="krei-complex-loading"><b>'+escapeHtml(complex.name)+'</b><span class="krei-detail-warning">'+escapeHtml(error.message||"상세자료 조회에 실패했습니다.")+'</span></div>');
      });
    };
  }
  function selectPlace(item,index) {
    moveTo(latLng(item),LEVEL.place);
    if(markers[index])markers[index].open();
    showMapOnPhone();
  }
  function geocodeAddress(query) {
    const key=normalize(query);
    if(geocodeCache.has(key))return Promise.resolve(geocodeCache.get(key));
    return searchBy((done)=>geocoder.addressSearch(searchableAddress(query),done,{size:1})).then((rows)=>{
      const first=rows[0]?addressItem(rows[0]):null; if(first)geocodeCache.set(key,first); return first;
    }).catch(()=>null);
  }
  async function placeComplex(complex,layer) {
    if(complex.marker)return;
    // 도로명으로 못 찾으면 지번으로 찾는다. 지번이 확정되지 않은 단지는 도로명만 쓴다.
    const lot=/^산?\d+(-\d+)?$/.test(complex.jibun||"")?layer.regionName+" "+complex.umdName+" "+complex.jibun:"";
    let geo=await geocodeAddress(complex.road?layer.regionName+" "+complex.road:complex.address);
    if(!hasPosition(geo)&&complex.road&&lot)geo=await geocodeAddress(lot);
    if(!hasPosition(geo)||complex.marker)return;
    complex.position=latLng(geo);
    complex.marker=createPricePin(complex,complex.position);
    showComplexInfo(complex,complex.marker,layer.code,layer.regionName);
  }
  // 조건에 맞는 단지의 주소만 여러 건씩 나눠 찾고, 실패한 주소는 한 번 더 찾는다. 다시 부르면 앞선 작업은 멈춘다.
  async function locateLayer(layer,limit) {
    const run=++layer.run,isCurrent=()=>layer.run===run&&shownRegions.has(layer.code);
    const pass=async(items,size)=>{
      let next=0;
      await Promise.all(Array.from({length:Math.min(size,items.length)},async()=>{
        while(next<items.length&&isCurrent()){await placeComplex(items[next++],layer);schedulePins();}
      }));
    };
    // 화면 가운데 동네의 단지부터 찾는다.
    const nearby=(complex)=>layer.nearUmd&&complex.umdName.startsWith(layer.nearUmd)?0:1;
    const waiting=()=>layer.complexes.filter(complex=>!complex.marker&&!complex.missed&&passesFilter(complex)).sort((a,b)=>nearby(a)-nearby(b));
    layer.locating=true;
    await pass(limit?waiting().slice(0,limit):waiting(),8);
    if(limit||!isCurrent())return;
    const missed=waiting();
    if(missed.length){await new Promise(resolve=>setTimeout(resolve,500));await pass(missed,2);}
    if(!isCurrent())return;
    waiting().forEach(complex=>{complex.missed=true;});
    layer.locating=false;refreshPins();updateComplexCount();
  }
  async function showRegionalTransactions(item,button) {
    const originalButtonText=button.textContent||"이 지역 실거래 흐름 보기";
    button.disabled=true; button.textContent="거래자료 조회 중…"; marketPanel.hidden=false;
    marketPanel.innerHTML='<p class="map-market-loading">해당 지역의 최근 6개월 실거래 자료를 조회하고 있습니다.</p>';
    try {
      const region=await resolveRegion(item);
      if(!region)throw new Error("검색 주소에서 공식 시·군·구 코드를 찾지 못했습니다. 더 구체적인 주소로 검색해 주세요.");
      const params=new URLSearchParams({market:"sale",lawdCode:region.lawd_cd,months:"6",regionName:region.region_name});
      const response=await fetch("/api/market-insight?"+params.toString(),{cache:"no-store"}),payload=await response.json();
      if(!response.ok)throw new Error(payload.message||"실거래 자료를 불러오지 못했습니다.");
      const rows=payload.rows||[];
      const months=rows.map((row)=>'<div class="map-market-month"><span>'+escapeHtml(row.month)+'</span><b>'+escapeHtml(String(row.count))+'건</b><strong>'+escapeHtml(formatUnitPrice(row.medianPricePerSqm))+'</strong></div>').join("");
      const latest=rows.slice().reverse().find((row)=>row.count>0);
      const warning=payload.dataCoverage?.complete===false?'<p class="map-market-warning">일부 월은 조회 한도에 도달했습니다. 해당 월 수치는 일부 표본일 수 있습니다.</p>':"";
      marketPanel.innerHTML='<div class="map-market-heading"><div><span>지역 거래 현황</span><h3>'+escapeHtml(region.region_name)+'</h3></div><button type="button" class="map-market-close" aria-label="닫기">×</button></div>'+
        '<p class="map-market-summary">'+(latest?'최근 거래월 '+escapeHtml(latest.month)+' · '+latest.count.toLocaleString("ko-KR")+'건 · 중위 단가 '+escapeHtml(formatUnitPrice(latest.medianPricePerSqm)):"최근 6개월 조회된 매매 거래가 없습니다.")+'</p>'+
        '<div class="map-market-months">'+months+'</div>'+warning+
        '<p class="map-market-source">출처: 국토교통부 아파트 매매 실거래가 자료 · 월별 중위 단가. 공식 시세지수나 개별 단지 평가가격이 아닙니다.</p>';
      marketPanel.querySelector(".map-market-close").addEventListener("click",()=>{marketPanel.hidden=true;});
    } catch(error) {
      marketPanel.innerHTML='<div class="map-market-heading"><h3>지역 실거래 자료</h3><button type="button" class="map-market-close" aria-label="닫기">×</button></div><p class="map-market-error">'+escapeHtml(error.message||"조회에 실패했습니다.")+'</p>';
      marketPanel.querySelector(".map-market-close").addEventListener("click",()=>{marketPanel.hidden=true;});
    } finally {button.disabled=false;button.textContent=originalButtonText;}
  }
  function renderSearchResults(items) {
    resultsBox.replaceChildren();
    items.forEach((item,index)=>{
      const address=item.roadAddress||item.address||item.jibunAddress||"주소 정보 없음",name=item.title?item.title.replace(/<[^>]*>/g,""):address;
      const card=document.createElement("article");card.className="map-result-card";
      card.innerHTML='<strong>'+escapeHtml(name)+'</strong><span>'+escapeHtml(address)+'</span><div class="map-result-actions"><button type="button" class="map-result-select">지도에서 위치 보기</button><button type="button" class="map-result-market">이 지역 실거래 흐름 보기</button></div>';
      card.querySelector(".map-result-select").addEventListener("click",()=>selectPlace(item,index));
      card.querySelector(".map-result-market").addEventListener("click",(event)=>showRegionalTransactions(item,event.currentTarget));
      resultsBox.append(card);
    });
  }
  function addSearchResults(items) {
    clearMarkers();marketPanel.hidden=true;
    if(!items.length){resultsBox.innerHTML='<div class="map-empty">검색 결과가 없습니다. 단지명 대신 도로명 또는 지번 주소로 검색해 보세요.</div>';setStatus("검색 결과가 없습니다.","error");return;}
    const bounds=new kakao.maps.LatLngBounds();
    items.forEach((item)=>{
      const position=latLng(item);bounds.extend(position);
      const address=item.roadAddress||item.address||item.jibunAddress||"",title=(item.title||address||"검색 위치").replace(/<[^>]*>/g,"");
      const marker=createPin(position,title);
      showInfo(marker,'<div class="krei-map-info"><b>'+escapeHtml(title)+'</b><span>'+escapeHtml(address)+'</span></div>');markers.push(marker);
    });
    renderSearchResults(items);
    if(items.length===1){moveTo(markers[0].position,LEVEL.place);markers[0].open();}
    else map.setBounds(bounds,70,50,40,50);
    setStatus(items.length+"개의 위치를 찾았습니다. 위치 또는 지역 실거래 흐름을 선택하세요.","success");
  }
  async function searchAddress(query) {
    if(!ready||!query.trim())return;
    searchButton.disabled=true;setStatus("주소를 검색하고 있습니다.");
    try {
      const text=searchableAddress(query);
      let items=(await searchBy((done)=>geocoder.addressSearch(text,done,{size:10}))).map(addressItem);
      if(!items.length)items=(await searchBy((done)=>places.keywordSearch(text,done,{size:10}))).map(placeItem);
      addSearchResults(items.filter(hasPosition));
    } catch(error) {setStatus(error.message||"위치 검색에 실패했습니다.","error");}
    finally {searchButton.disabled=false;}
  }
  // 서버는 단지·면적별로 한 줄씩 보내므로 단지 단위로 합친다.
  function groupComplexRows(rows) {
    const groups=new Map();
    rows.forEach((row)=>{
      if(!row.aptName||!row.umdName||!row.jibun)return;
      const key=[normalize(row.aptName),normalize(row.umdName),normalize(row.jibun)].join("|");
      if(!groups.has(key))groups.set(key,{name:row.aptName,umdName:row.umdName,jibun:row.jibun,count:0,latest:null,areas:0,deals:new Map(),medianUnitPrice:row.complexMedianUnitPrice});
      const group=groups.get(key),band=areaBand(row.area);
      if(!group.deals.has(band))group.deals.set(band,{count:0,latest:null});
      group.areas|=band;
      [group,group.deals.get(band)].forEach((deal)=>{
        deal.count+=Number(row.count)||0;
        if(!deal.latest||String(row.latestDate)>deal.latest.dealDate)deal.latest={dealDate:String(row.latestDate),amount:row.latestAmount,area:row.area};
      });
    });
    return Array.from(groups.values()).sort((a,b)=>b.latest.dealDate.localeCompare(a.latest.dealDate)||b.count-a.count);
  }
  function complexFacts(complex) {
    const year=complex.approved.slice(0,4),month=Number(complex.approved.slice(4,6));
    return [householdText(complex),complex.buildings?complex.buildings+"개 동":"",year?year+"년"+(month?" "+month+"월 사용승인":" 준공"):""].filter(Boolean).join(" · ");
  }
  // 전국 단지 목록(한국부동산원, K-apt)에 최근 거래를 지번과 단지명으로 붙인다. 목록에 없는 새 단지는 거래자료만으로 보여준다.
  function mergeComplexes(master,traded) {
    const list=(master?.rows||[]).map(([name,umd,jibun,households,buildings,approved,road,areas])=>({
      name,umdName:master.umds[umd],jibun,households,buildings,approved,road:road||"",areas:areas||0,count:0,latest:null}));
    const byLot=new Map(),byName=new Map(),push=(index,key,item)=>{if(index.has(key))index.get(key).push(item);else index.set(key,[item]);};
    const nameKey=(value)=>normalize(value).replace(/아파트|[()（）,.·-]/g,"");
    list.forEach((item)=>{
      if(item.jibun)push(byLot,normalize(item.umdName)+"|"+normalize(item.jibun),item);
      push(byName,normalize(item.umdName)+"|"+nameKey(item.name),item);
    });
    const choose=(items,trade)=>{
      if(!items?.length)return null;
      const key=nameKey(trade.name),same=items.filter(item=>nameKey(item.name)===key);
      if(same.length)return same[0];
      if(items.length===1)return items[0];
      const similar=items.filter(item=>{const other=nameKey(item.name);return other&&key&&(other.includes(key)||key.includes(other));});
      if(similar.length)return similar[0];
      return items.find(item=>item.approved.slice(0,4)===String(trade.buildYear))||null;
    };
    const extra=[];
    traded.forEach((trade)=>{
      const umd=normalize(trade.umdName),found=choose(byLot.get(umd+"|"+normalize(trade.jibun)),trade)||
        (()=>{const named=byName.get(umd+"|"+nameKey(trade.name));return named?.length===1?named[0]:null;})();
      if(!found||found.latest){extra.push(Object.assign({households:null,buildings:null,approved:trade.buildYear?String(trade.buildYear):"",road:""},trade));return;}
      // 상세 조회는 거래자료의 단지명과 지번으로 찾으므로 그 값을 쓴다.
      Object.assign(found,{name:trade.name,jibun:trade.jibun,road:"",count:trade.count,latest:trade.latest,deals:trade.deals,areas:found.areas|trade.areas,medianUnitPrice:trade.medianUnitPrice});
    });
    return list.concat(extra);
  }
  const filterInputs={area:byId("filter-area"),households:byId("filter-households"),age:byId("filter-age"),price:byId("filter-price"),deal:byId("filter-deal")};
  function passesFilter(complex) {
    const households=Number(filterInputs.households.value),age=filterInputs.age.value,price=filterInputs.price.value;
    const area=Number(filterInputs.area.value),latest=dealOf(complex).latest;
    if(area&&!(complex.areas&area))return false;
    if(households&&!(complex.households>=households))return false;
    if(age) {
      const years=new Date().getFullYear()-Number(complex.approved.slice(0,4)||NaN);
      if(!(age==="30+"?years>=30:years<=Number(age)))return false;
    }
    if(price) {
      if(!latest)return false;
      const [low,high]=price.split("-").map(Number);
      if(latest.amount<=low||(high&&latest.amount>high))return false;
    }
    return !(filterInputs.deal.value&&!latest);
  }
  function hasFilter() { return Object.values(filterInputs).some(input=>input.value); }
  function schedulePins() { if(!pinTimer)pinTimer=setTimeout(()=>{pinTimer=0;refreshPins();updateComplexCount();},250); }
  function refreshPins() {
    const visible=[];
    complexLayers.forEach((layer)=>layer.complexes.forEach((complex)=>{
      if(!complex.marker)return;
      const show=shownRegions.has(layer.code)&&passesFilter(complex);
      if(show){complex.marker.update();visible.push(complex.marker);}
      complex.marker.show(show);
    }));
    if(activePricePin&&!activePricePin.shown){activePricePin=null;closeInfo();}
    pricePins=visible.sort((a,b)=>b.score-a.score);
    layoutPricePins();
  }
  function updateComplexCount() {
    const box=byId("map-count"),layer=activeLayer;
    if(!layer){box.textContent="지도를 확대하면 그 지역의 아파트가 모두 나옵니다.";return;}
    if(!layer.complexes.length){box.textContent=layer.regionName+" 단지를 불러오고 있습니다.";return;}
    const matched=layer.complexes.filter(passesFilter),placed=matched.filter(complex=>complex.marker).length,number=(value)=>value.toLocaleString("ko-KR");
    const missed=matched.filter(complex=>complex.missed).length;
    box.textContent=layer.regionName+" "+(hasFilter()?number(matched.length)+"곳 / 전체 "+number(layer.complexes.length)+"곳":number(matched.length)+"곳")+
      (layer.locating&&placed+missed<matched.length?" · 표시 중 "+number(placed):missed?" · 위치 미확인 "+number(missed)+"곳":"");
    if(!complexListOpen)return;
    const band=AREA_BANDS.find(item=>item.bit===Number(filterInputs.area.value));
    const unknown=Number(filterInputs.households.value)?layer.complexes.filter(complex=>!complex.households).length:0,noArea=band?layer.complexes.filter(complex=>!complex.areas).length:0;
    setStatus((band?band.name+"("+band.range+") 집이 있는 단지입니다. 가격은 그 면적의 최근 거래금액입니다.":"지도를 확대하거나 점을 누르면 단지 이름과 가격이 나옵니다.")+
      (noArea?" 면적 자료가 없는 단지 "+noArea+"곳은 빠져 있습니다.":"")+(unknown?" 세대수 자료가 없는 단지 "+unknown+"곳은 빠져 있습니다.":""),"success");
  }
  function complexCard(complex,layer) {
    const card=document.createElement("article"),deal=dealOf(complex),area=filterInputs.area.value;card.className="map-result-card map-complex-card";
    card.innerHTML='<strong>'+escapeHtml(complex.name)+'</strong><span>'+escapeHtml(complex.address)+'</span><span>'+escapeHtml(complexFacts(complex))+'</span>'+
      (deal.latest?'<div class="map-complex-meta"><b>'+escapeHtml(formatPrice(deal.latest.amount))+'</b><span>전용 '+Math.round(deal.latest.area)+'㎡ · '+escapeHtml(deal.latest.dealDate)+' · 6개월 '+deal.count+'건</span></div>'+
        '<small>'+(area?'단지 전체 ':'')+'중위 단가 '+escapeHtml(formatUnitPrice(complex.medianUnitPrice))+'</small>':'<small>최근 6개월 '+(area?'이 평형의 ':'')+'매매 신고가 없습니다.</small>')+
      '<button type="button" class="map-complex-focus">지도에서 단지 위치 보기</button>';
    card.querySelector(".map-complex-focus").addEventListener("click",async(event)=>{
      const button=event.currentTarget;
      await placeComplex(complex,layer);
      if(!complex.marker){button.replaceWith(Object.assign(document.createElement("small"),{textContent:"지도에서 위치를 찾지 못한 단지입니다."}));return;}
      refreshPins();moveTo(complex.marker.position,LEVEL.complex);complex.marker.open();showMapOnPhone();
    });
    return card;
  }
  function renderComplexList(layer) {
    const complexes=layer.complexes.filter(passesFilter).sort((a,b)=>complexScore(b)-complexScore(a));
    resultsBox.replaceChildren();
    if(!complexes.length){resultsBox.innerHTML='<div class="map-empty">조건에 맞는 단지가 없습니다. 지도 위의 조건을 바꿔 보세요.</div>';return;}
    const more=document.createElement("button");more.type="button";more.className="map-complex-more";
    let shown=0;
    const showMore=()=>{
      complexes.slice(shown,shown+COMPLEX_LIST_STEP).forEach(complex=>more.before(complexCard(complex,layer)));
      shown=Math.min(shown+COMPLEX_LIST_STEP,complexes.length);
      more.hidden=shown>=complexes.length;more.textContent="단지 더 보기 ("+shown+"/"+complexes.length+")";
    };
    more.addEventListener("click",showMore);resultsBox.append(more);showMore();
  }
  function renderComplexPanel(layer) {
    renderComplexList(layer);
    marketPanel.hidden=false;
    marketPanel.innerHTML='<p class="map-market-source">단지·세대수: 한국부동산원 공동주택 단지 식별정보('+escapeHtml(layer.asOf||"자료 없음")+' 기준)'+(layer.addedAsOf?', 새 단지는 국토교통부 K-apt 단지 기본정보('+escapeHtml(layer.addedAsOf)+' 기준)':'')+'. 가격: 국토교통부 아파트 매매 실거래가의 최근 6개월 신고분(취소 거래 제외) 중 가장 최근 거래금액입니다. 공식 시세가 아니며, 주소로 찾은 위치라 단지 중심과 다를 수 있습니다.</p>'+
      (layer.masterMissing?'<p class="map-market-warning">전국 단지 목록을 불러오지 못해 최근 거래가 있는 단지만 표시합니다.</p>':"")+
      (layer.dealError?'<p class="map-market-warning">실거래 자료를 불러오지 못해 단지 위치와 세대수만 표시합니다. 잠시 후 다시 시도해 주세요.</p>':"")+
      (layer.partial?'<p class="map-market-warning">거래가 많아 일부 월의 자료가 조회 한도를 넘었습니다. 빠진 거래가 있을 수 있습니다.</p>':"");
  }
  function fetchComplexFile(prefix) {
    if(!complexFiles.has(prefix)) {
      const request=fetch("./complexes/"+prefix+".json?v="+COMPLEX_LIST_VERSION).then((response)=>{if(!response.ok)throw new Error("전국 단지 목록을 불러오지 못했습니다.");return response.json();});
      complexFiles.set(prefix,request);request.catch(()=>complexFiles.delete(prefix));
    }
    return complexFiles.get(prefix);
  }
  async function fetchRegionDeals(code,regionName) {
    const params=new URLSearchParams({market:"sale-detail",lawdCode:code,months:"6",regionName,complexBreakdown:"true"});
    const response=await fetch("/api/market-insight?"+params.toString(),{cache:"no-store"}),payload=await response.json();
    if(!response.ok)throw new Error(payload.message||"실거래 자료를 불러오지 못했습니다.");
    return payload;
  }
  function getLayer(code,regionName) {
    // 거래자료를 못 받았던 지역은 다시 열 때 새로 받는다.
    const known=complexLayers.get(code);
    if(known&&!(known.dealError&&!shownRegions.has(code)))return known;
    const layer={code,regionName,complexes:[],run:0,locating:false,partial:false,masterMissing:false,dealError:false,asOf:"",addedAsOf:""};
    layer.ready=Promise.allSettled([fetchComplexFile(code.slice(0,2)),fetchRegionDeals(code,regionName)]).then(([file,deals])=>{
      const master=file.value?.regions?.[code]||null;
      if(!master&&deals.status==="rejected")throw deals.reason;
      layer.asOf=file.value?.asOf||"";layer.addedAsOf=file.value?.addedAsOf||"";layer.masterMissing=!master;layer.dealError=deals.status==="rejected";
      layer.partial=deals.value?.dataCoverage?.complete===false;
      layer.complexes=mergeComplexes(master,groupComplexRows(deals.value?.complexes||[]));
      const lots=new Map(),lotOf=(complex)=>complex.umdName+"|"+complex.jibun;
      layer.complexes.forEach(complex=>lots.set(lotOf(complex),(lots.get(lotOf(complex))||0)+1));
      layer.complexes.forEach((complex)=>{
        complex.address=[regionName,complex.umdName,complex.road||complex.jibun].filter(Boolean).join(" ");
        complex.onlyOnLot=Boolean(complex.jibun)&&lots.get(lotOf(complex))===1;
      });
      layer.complexes.sort((a,b)=>complexScore(b)-complexScore(a));
    });
    complexLayers.set(code,layer);
    layer.ready.catch(()=>complexLayers.delete(code));
    return layer;
  }
  async function showRegion(code,regionName,fit,nearUmd) {
    const token=++showToken,isCurrent=()=>token===showToken,layer=getLayer(code,regionName);
    shownRegions.delete(code);shownRegions.add(code);
    while(shownRegions.size>MAX_SHOWN_REGIONS)shownRegions.delete(shownRegions.values().next().value);
    layer.nearUmd=nearUmd||"";activeLayer=layer;updateComplexCount();
    await layer.ready;
    if(!shownRegions.has(code))return;
    refreshPins();
    if(isCurrent()) {
      updateComplexCount();
      if(complexListOpen){regionSelect.value=code;renderComplexPanel(layer);}
      if(fit) {
        await locateLayer(layer,24);
        const located=layer.complexes.filter(complex=>complex.marker&&passesFilter(complex));
        if(isCurrent()&&located.length) {
          skipFollow=true;
          if(located.length===1)moveTo(located[0].marker.position,LEVEL.place);
          else{const bounds=new kakao.maps.LatLngBounds();located.forEach(complex=>bounds.extend(complex.marker.position));map.setBounds(bounds,60,40,40,40);}
        }
      }
    }
    if(shownRegions.has(code))await locateLayer(layer);
  }
  function followMap() {
    clearTimeout(followTimer);
    if(skipFollow){skipFollow=false;return;}
    if(!ready||!autoRegion||map.getLevel()>AUTO_REGION_LEVEL)return;
    followTimer=setTimeout(async()=>{
      try {
        const token=showToken,center=map.getCenter();
        const rows=await searchBy((done)=>geocoder.coord2RegionCode(center.getLng(),center.getLat(),done));
        const legal=rows.find(row=>row.region_type==="B"),code=String(legal?.code||"").slice(0,5);
        const region=code&&(await getRegionCodes()).find(row=>row.lawd_cd===code);
        if(!region||token!==showToken||!autoRegion||(activeLayer?.code===code&&shownRegions.has(code)))return;
        await showRegion(code,region.region_name,false,legal.region_3depth_name);
      } catch(error) {
        console.error("KREI map region follow failed:",error);
        activeLayer=null;byId("map-count").textContent="이 지역의 단지를 불러오지 못했습니다. 지도를 움직이면 다시 시도합니다.";
      }
    },500);
  }
  function applyFilter() {
    Object.values(filterInputs).forEach(input=>input.classList.toggle("is-on",Boolean(input.value)));
    refreshPins();updateComplexCount();
    if(activeLayer?.complexes.length&&complexListOpen)renderComplexList(activeLayer);
    shownRegions.forEach((code)=>{const layer=complexLayers.get(code);if(layer?.complexes.length)locateLayer(layer);});
  }
  async function loadApartmentMarkers() {
    if(!ready)return;
    const code=regionSelect.value,regionName=regionSelect.options[regionSelect.selectedIndex]?.textContent||"";
    if(!code){setStatus("먼저 시·군·구를 선택해 주세요.","error");regionSelect.focus();return;}
    clearMarkers();complexListOpen=true;marketPanel.hidden=true;
    loadApartmentButton.disabled=true;
    resultsBox.innerHTML='<div class="map-empty">단지 목록과 최근 실거래 자료를 불러오고 있습니다.</div>';
    setStatus(regionName+"의 아파트를 불러오고 있습니다.");
    const done=()=>{loadApartmentButton.disabled=false;};
    try {
      const work=showRegion(code,regionName,true);
      complexLayers.get(code)?.ready.then(done,done);
      await work;
    } catch(error) {
      resultsBox.innerHTML='<div class="map-empty">'+escapeHtml(error.message||"단지 자료 조회에 실패했습니다.")+'</div>';
      setStatus(error.message||"단지 자료 조회에 실패했습니다.","error");
    } finally {done();}
  }
  function heatmapColorForValue(value,thresholds) {
    const palette=["#9fb6c8","#6f91aa","#b7ab79","#bf8859","#a95f50"];
    for(let i=0;i<thresholds.length;i++)if(value<=thresholds[i])return palette[i];
    return palette[palette.length-1];
  }
  function heatmapMoney(value) {
    if(value==null||!Number.isFinite(Number(value)))return "자료 없음";
    return Math.round(Number(value)).toLocaleString("ko-KR")+"만원/㎡";
  }
  async function loadRegionHeatmap() {
    if(!ready)return;
    const province=heatmapProvinceSelect.value;
    if(!province){setStatus("먼저 시·도를 선택해 주세요.","error");heatmapProvinceSelect.focus();return;}
    heatmapButton.disabled=true;
    loadApartmentButton.disabled=true;
    searchButton.disabled=true;
    heatmapButton.textContent="가격 분포 분석 중…";
    marketPanel.hidden=true;
    clearMarkers();
    resultsBox.innerHTML='<div class="map-empty">선택한 시·도의 최근 6개월 거래자료를 시·군·구별로 집계하고 있습니다.</div>';
    setStatus(province+" 아파트 가격 분포를 분석하고 있습니다.");
    try {
      const allRegions=await getRegionCodes();
      const selected=allRegions.filter(row=>String(row.region_name||"").split(/\s+/)[0]===province);
      if(!selected.length)throw new Error("선택한 시·도의 행정구역 코드가 없습니다.");
      const batches=[];
      for(let i=0;i<selected.length;i+=50)batches.push(selected.slice(i,i+50));
      const stats=[];
      for(let i=0;i<batches.length;i++) {
        heatmapButton.textContent="거래자료 조회 중… ("+(i+1)+"/"+batches.length+")";
        const params=new URLSearchParams({
          market:"sale",
          lawdCodes:batches[i].map(row=>row.lawd_cd).join(","),
          months:"6",
          regionBreakdown:"true"
        });
        const response=await fetch("/api/market-insight?"+params.toString(),{cache:"no-store"});
        const payload=await response.json();
        if(!response.ok)throw new Error(payload.message||"시·군·구별 거래자료를 불러오지 못했습니다.");
        stats.push(...(payload.regionStats||[]));
      }
      const byCode=new Map(selected.map(row=>[row.lawd_cd,row]));
      const enriched=stats.map(stat=>Object.assign({},stat,{region:byCode.get(stat.lawdCode)})).filter(row=>row.region);
      const withPrice=enriched.filter(row=>row.transactionCount>0&&row.medianPricePerSqm!=null);
      if(!withPrice.length) {
        resultsBox.innerHTML='<div class="map-empty">최근 6개월 동안 가격을 계산할 수 있는 신고 거래가 없습니다.</div>';
        setStatus(province+"의 조회기간 내 매매 신고자료가 없습니다.","error");
        return;
      }
      const reliable=withPrice.filter(row=>row.transactionCount>=5);
      const sortedPrices=reliable.map(row=>Number(row.medianPricePerSqm)).sort((a,b)=>a-b);
      const thresholds=Array.from({length:5},(_,index)=>{
        if(!sortedPrices.length)return 0;
        const position=Math.min(sortedPrices.length-1,Math.ceil(sortedPrices.length*(index+1)/5)-1);
        return sortedPrices[position];
      });
      const maxCount=Math.max(1,...withPrice.map(row=>row.transactionCount));
      const bounds=new kakao.maps.LatLngBounds();
      const mapped=[];
      let geocodeMisses=0,lowSample=0,incomplete=0;
      for(let i=0;i<withPrice.length;i++) {
        const row=withPrice[i];
        heatmapButton.textContent="지도 위치 확인 중… ("+(i+1)+"/"+withPrice.length+")";
        if(!row.complete)incomplete++;
        if(row.transactionCount<5)lowSample++;
        const geo=await geocodeAddress(row.region.region_name);
        if(!hasPosition(geo)) {
          geocodeMisses++;
          mapped.push({row,circle:null,reason:"대표 위치 검색 실패"});
          continue;
        }
        const center=latLng(geo);
        bounds.extend(center);
        const color=row.transactionCount<5?"#9da7ad":heatmapColorForValue(Number(row.medianPricePerSqm),thresholds);
        const radius=Math.min(5200,Math.max(1300,900+Math.sqrt(row.transactionCount/maxCount)*3000));
        const circle=new kakao.maps.Circle({
          map,center,radius,
          strokeColor:color,strokeOpacity:0.82,strokeWeight:1.3,
          fillColor:color,fillOpacity:row.transactionCount<5?0.16:0.34
        });
        heatmapCircles.push(circle);
        mapped.push({row,circle,center,reason:""});
      }
      resultsBox.replaceChildren();
      mapped.sort((a,b)=>Number(b.row.medianPricePerSqm||0)-Number(a.row.medianPricePerSqm||0));
      mapped.forEach(({row,circle,center,reason})=>{
        const card=document.createElement("article");card.className="map-result-card map-heatmap-card";
        const title=document.createElement("strong");title.textContent=row.region.region_name;card.append(title);
        const price=document.createElement("span");
        price.textContent=heatmapMoney(row.medianPricePerSqm)+" · "+Number(row.transactionCount).toLocaleString("ko-KR")+"건";
        card.append(price);
        const note=document.createElement("small");
        note.textContent=row.transactionCount<5?"표본 5건 미만 · 가격 해석에 주의":(!row.complete?"일부 월 조회 한도에 따른 누락 가능":"최근 6개월 신고 거래 집계");
        if(reason)note.textContent=reason;
        card.append(note);
        if(circle) {
          const focus=document.createElement("button");focus.type="button";focus.className="map-watchlist-focus";focus.textContent="지도에서 위치 보기";
          focus.addEventListener("click",()=>{moveTo(center,LEVEL.district);showMapOnPhone();});
          card.append(focus);
        }
        const marketButton=document.createElement("button");marketButton.type="button";marketButton.className="map-watchlist-market";marketButton.textContent="월별 거래 흐름 보기";
        marketButton.addEventListener("click",()=>showRegionalTransactions({address:row.region.region_name},marketButton));
        card.append(marketButton);
        resultsBox.append(card);
      });
      const validCoords=mapped.filter(row=>row.circle);
      if(validCoords.length===1){moveTo(validCoords[0].center,LEVEL.province);}
      else if(validCoords.length>1)map.setBounds(bounds,60,60,60,60);
      const rangeMin=reliable.length?Math.min(...reliable.map(row=>Number(row.medianPricePerSqm))):null;
      const rangeMax=reliable.length?Math.max(...reliable.map(row=>Number(row.medianPricePerSqm))):null;
      if(heatmapLegend) {
        const colors=["#9fb6c8","#6f91aa","#b7ab79","#bf8859","#a95f50"];
        heatmapLegend.innerHTML='<span class="map-heatmap-legend-title">6개월 중위 단가 · 낮음 → 높음</span>'+
          '<div class="map-heatmap-swatches">'+colors.map(color=>'<i style="background:'+color+'"></i>').join("")+'</div>'+
          '<small>표본 5건 미만은 회색 · 분석 가능 지역 '+reliable.length+'곳 · '+(reliable.length?heatmapMoney(rangeMin)+" ~ "+heatmapMoney(rangeMax):"신뢰 가능한 표본 없음")+'</small>';
        heatmapLegend.hidden=false;
      }
      const summary=province+" · "+validCoords.length+"/"+withPrice.length+"개 시·군·구 표시 · 최근 6개월 신고자료";
      const warnings=[];
      if(lowSample)warnings.push("표본 5건 미만 "+lowSample+"곳");
      if(incomplete)warnings.push("조회 한도 누락 가능 "+incomplete+"곳");
      if(geocodeMisses)warnings.push("위치 확인 실패 "+geocodeMisses+"곳");
      if(enriched.length>withPrice.length)warnings.push("거래 없음 "+(enriched.length-withPrice.length)+"곳");
      setStatus(summary+(warnings.length?" · "+warnings.join(" · "):""),"success");
    } catch(error) {
      console.error("KREI regional price heatmap failed:",error);
      resultsBox.innerHTML='<div class="map-empty">'+escapeHtml(error.message||"가격 분포를 불러오지 못했습니다.")+'</div>';
      setStatus(error.message||"가격 분포를 불러오지 못했습니다.","error");
    } finally {
      heatmapButton.disabled=false;
      loadApartmentButton.disabled=false;
      searchButton.disabled=false;
      heatmapButton.textContent="시·군·구 가격 비교";
    }
  }
  function loadKakao(appKey) {
    return new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&libraries=services&appkey="+encodeURIComponent(appKey);
      script.onload=()=>window.kakao?.maps?.load?kakao.maps.load(resolve):reject(new Error("KAKAO_MAP_UNAVAILABLE"));
      script.onerror=()=>reject(new Error("KAKAO_MAP_LOAD_FAILED"));
      document.head.append(script);
    });
  }
  async function initialize() {
    try {
      await Promise.all([populateRegionSelect(),populateHeatmapProvince(),initializeMemberSession()]);
      const response=await fetch("/api/map-config",{cache:"no-store"}),config=await response.json();
      // 지도 키(KAKAO_MAP_JS_KEY)가 없으면 눌러도 반응하지 않는 버튼 대신 안내와 계산기만 보여준다.
      if(!response.ok||!config.enabled||!config.appKey){byId("map-notice").hidden=false;return;}
      await loadKakao(config.appKey);
      byId("map-workspace").hidden=false;
      byId("map-lead").textContent="관심 있는 아파트와 지역의 최근 실거래가를 지도에서 보실 수 있습니다.";
      map=new kakao.maps.Map(byId("krei-map"),{center:new kakao.maps.LatLng(36.2,127.9),level:LEVEL.country});
      map.addControl(new kakao.maps.ZoomControl(),kakao.maps.ControlPosition.RIGHT);
      kakao.maps.event.addListener(map,"idle",()=>{layoutPricePins();followMap();});
      updateComplexCount();
      geocoder=new kakao.maps.services.Geocoder();places=new kakao.maps.services.Places();
      window.addEventListener("resize",()=>map.relayout());
      ready=true;setStatus("아파트를 검색하거나 위에서 볼 내용을 고르세요.","success");
      const initial=new URLSearchParams(location.search).get("q");if(initial){queryInput.value=initial;searchAddress(initial);}
    } catch(error){console.error("KREI map initialization failed:",error);byId("map-workspace").hidden=true;byId("map-notice").hidden=false;}
  }
  function updateManualCalculator() {
    const root=byId("investment-calculator"),get=(key)=>root.querySelector('[data-calc="'+key+'"]').value,mode=get("mode");
    const put=(key,value)=>{root.querySelector('[data-calc-out="'+key+'"]').textContent=value;},note=root.querySelector("[data-calc-note]");
    root.querySelector("[data-calc-rent]").hidden=mode!=="monthly";
    const deposit=Math.max(0,Number(get("deposit"))||0),rent=Math.max(0,Number(get("rent"))||0);
    const result=calculateInvestmentMetrics({price:Number(get("price")),jeonseDeposit:deposit,jeonseCount:1,monthlyDeposit:deposit,monthlyRent:rent,monthlyCount:1},
      {mode,ltv:get("ltv"),rate:get("rate"),cost:get("cost"),expense:get("expense")});
    if(!result.valid){
      ["equity","loan","interest","cash","yield"].forEach((key)=>put(key,"-"));
      note.textContent=mode==="monthly"?"매매가와 월세를 입력해 주세요.":"매매가와 전세보증금을 입력해 주세요.";return;
    }
    put("equity",result.equity>0?formatPrice(Math.round(result.equity)):"0원 이하");put("loan",result.loan>0?formatPrice(Math.round(result.loan)):"0원");
    const monthly=(value)=>{const n=Math.round(value*10)/10;return n?n.toLocaleString("ko-KR")+"만원":"0원";};
    put("interest",monthly(result.monthlyInterest));
    put("cash",monthly(result.monthlyCashflow));
    put("yield",result.annualYield==null?"계산 불가":result.annualYield.toFixed(2)+"%");
    note.textContent=result.equity<=0?"대출금과 보증금이 매입 비용보다 많습니다. 보증금을 돌려줄 돈을 따로 준비할 수 있는지 확인하세요."
      :result.loan+result.tenantDeposit>result.price*.8?"대출금과 보증금을 더하면 매매가의 80%를 넘습니다. 가격이 내리면 보증금을 돌려주기 어려울 수 있습니다.":"";
  }
  byId("investment-calculator").addEventListener("input",updateManualCalculator);
  updateManualCalculator();
  document.addEventListener("input",(event)=>{const root=event.target.closest?.("[data-roi-calculator]");if(root)updateInvestmentCalculator(root);});
  document.addEventListener("change",(event)=>{const root=event.target.closest?.("[data-roi-calculator]");if(root)updateInvestmentCalculator(root);});
  const mapTabs=[...document.querySelectorAll("[data-map-tab]")],mapPanels=[...document.querySelectorAll("[data-map-panel]")];
  mapTabs.forEach((tab)=>tab.addEventListener("click",()=>{
    mapTabs.forEach((item)=>item.setAttribute("aria-pressed",String(item===tab)));
    mapPanels.forEach((panel)=>{panel.hidden=panel.dataset.mapPanel!==tab.dataset.mapTab;});
  }));
  form.addEventListener("submit",(event)=>{event.preventDefault();searchAddress(queryInput.value);});
  loadApartmentButton.addEventListener("click",loadApartmentMarkers);
  Object.values(filterInputs).forEach(input=>input.addEventListener("change",applyFilter));
  watchlistButton.addEventListener("click",loadWatchlistPins);
  heatmapButton.addEventListener("click",loadRegionHeatmap);
  initialize();
})();