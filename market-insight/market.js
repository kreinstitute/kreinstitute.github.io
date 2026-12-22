(function () {
  "use strict";
  const english = document.documentElement.lang === "en";
  const text = english ? {
    ready:"Data connected", waiting:"Data API setup required", error:"Data request error",
    noKey:"The MOLIT transaction API key is not configured on the server. Apply for the Apartment Sale Transaction API at data.go.kr, then add the decoded key as Vercel environment variable MOLIT_SERVICE_KEY.",
    request:"Requesting data. This may take a moment.",
    empty:"No reported transactions were found for this region and period.",
    unavailable:"The market data server could not be reached. Check deployment status and try again.",
    missing:"The market data API is not deployed yet.",
    volume:"Reported sale contracts by contract month", price:"Monthly median price per sq. m",
    month:" months", noChange:"No comparison data", up:"Up month over month", down:"Down month over month", same:"Unchanged month over month",
    footV:"Counts are derived from MOLIT records by contract month. They differ from the Korea Real Estate Board's official monthly transaction statistics, which use report date and month-end publication. Historical figures may change due to late reports or cancellations.",
    footP:"Each transaction amount (KRW 10,000) is divided by exclusive floor area (sq. m); the monthly median is calculated. This is not an official price index.",
    tableEmpty:"No monthly statistics available.", units:"transactions", priceUnit:"KRW 10k / sq. m",
    source:"MOLIT apartment sale transaction records", updated:"Updated: "
  } : {
    ready:"데이터 연결 완료", waiting:"데이터 API 연동 대기", error:"데이터 조회 오류",
    noKey:"국토교통부 실거래가 API 키가 서버에 등록되지 않았습니다. 공공데이터포털에서 아파트 매매 실거래가 API를 신청한 뒤 발급받은 디코딩 인증키를 Vercel 환경변수 MOLIT_SERVICE_KEY에 등록해야 실제 통계가 표시됩니다.",
    request:"데이터를 조회하고 있습니다. 잠시 기다려 주세요.",
    empty:"선택한 기간에 해당 지역의 신고된 거래 데이터가 없습니다.",
    unavailable:"시장 데이터 서버에 연결하지 못했습니다. 배포 상태를 확인한 뒤 다시 시도해 주세요.",
    missing:"시장 데이터 API가 아직 배포되지 않았습니다.",
    volume:"월별 실거래 신고 건수(계약월)", price:"월별 ㎡당 중위 거래가격",
    month:"개월", noChange:"비교 데이터 없음", up:"전월 대비 상승", down:"전월 대비 하락", same:"전월과 동일",
    footV:"국토교통부 원자료에서 계약년월 기준으로 직접 집계한 건수입니다. 한국부동산원 공식 거래량 통계(신고일 기준·월말 공표)와 집계 기준이 다르며 신고 지연·해제에 따라 과거 수치가 변경될 수 있습니다.",
    footP:"각 거래의 신고금액(만원)을 전용면적(㎡)으로 나눈 뒤 월별 중위값으로 집계한 참고지표입니다. 공식 가격지수가 아닙니다.",
    tableEmpty:"월별 통계가 없습니다.", units:"건", priceUnit:"만원/㎡",
    source:"국토교통부 아파트 매매 실거래가 자료", updated:"갱신: "
  };
  const regions = [
    ["11110","서울 종로구","Seoul · Jongno-gu"],
    ["11140","서울 중구","Seoul · Jung-gu"],
    ["11170","서울 용산구","Seoul · Yongsan-gu"],
    ["11200","서울 성동구","Seoul · Seongdong-gu"],
    ["11215","서울 광진구","Seoul · Gwangjin-gu"],
    ["11230","서울 동대문구","Seoul · Dongdaemun-gu"],
    ["11260","서울 중랑구","Seoul · Jungnang-gu"],
    ["11290","서울 성북구","Seoul · Seongbuk-gu"],
    ["11305","서울 강북구","Seoul · Gangbuk-gu"],
    ["11320","서울 도봉구","Seoul · Dobong-gu"],
    ["11350","서울 노원구","Seoul · Nowon-gu"],
    ["11380","서울 은평구","Seoul · Eunpyeong-gu"],
    ["11410","서울 서대문구","Seoul · Seodaemun-gu"],
    ["11440","서울 마포구","Seoul · Mapo-gu"],
    ["11470","서울 양천구","Seoul · Yangcheon-gu"],
    ["11500","서울 강서구","Seoul · Gangseo-gu"],
    ["11530","서울 구로구","Seoul · Guro-gu"],
    ["11545","서울 금천구","Seoul · Geumcheon-gu"],
    ["11560","서울 영등포구","Seoul · Yeongdeungpo-gu"],
    ["11590","서울 동작구","Seoul · Dongjak-gu"],
    ["11620","서울 관악구","Seoul · Gwanak-gu"],
    ["11650","서울 서초구","Seoul · Seocho-gu"],
    ["11680","서울 강남구","Seoul · Gangnam-gu"],
    ["11710","서울 송파구","Seoul · Songpa-gu"],
    ["11740","서울 강동구","Seoul · Gangdong-gu"],
    ["12110","목포시","Mokpo-si"],
    ["12130","여수시","여수시"],
    ["12150","순천시","Suncheon-si"],
    ["12170","나주시","나주시"],
    ["12190","광양시","광양시"],
    ["12210","광주특별시 동구","Gwangju Special City · Dong-gu"],
    ["12240","광주특별시 서구","Gwangju Special City · Seo-gu"],
    ["12270","광주특별시 남구","Gwangju Special City · Nam-gu"],
    ["12300","광주특별시 북구","Gwangju Special City · Buk-gu"],
    ["12330","광주특별시 광산구","Gwangju Special City · Gwangsan-gu"],
    ["12710","담양군","담양군"],
    ["12720","곡성군","곡성군"],
    ["12730","구례군","구례군"],
    ["12740","고흥군","고흥군"],
    ["12750","보성군","보성군"],
    ["12760","화순군","화순군"],
    ["12770","장흥군","장흥군"],
    ["12780","강진군","강진군"],
    ["12790","해남군","해남군"],
    ["12800","영암군","영암군"],
    ["12810","무안군","무안군"],
    ["12820","함평군","함평군"],
    ["12830","영광군","영광군"],
    ["12840","장성군","장성군"],
    ["12850","완도군","완도군"],
    ["12860","진도군","진도군"],
    ["12870","신안군","신안군"],
    ["26110","부산 중구","Busan · Jung-gu"],
    ["26140","부산 서구","Busan · Seo-gu"],
    ["26170","부산 동구","Busan · Dong-gu"],
    ["26200","부산 영도구","Busan · Yeongdo-gu"],
    ["26230","부산 부산진구","Busan · Busanjin-gu"],
    ["26260","부산 동래구","Busan · Dongnae-gu"],
    ["26290","부산 남구","Busan · Nam-gu"],
    ["26320","부산 북구","Busan · Buk-gu"],
    ["26350","부산 해운대구","Busan · Haeundae-gu"],
    ["26380","부산 사하구","Busan · Saha-gu"],
    ["26410","부산 금정구","Busan · Geumjeong-gu"],
    ["26440","부산 강서구","Busan · Gangseo-gu"],
    ["26470","부산 연제구","Busan · Yeonje-gu"],
    ["26500","부산 수영구","Busan · Suyeong-gu"],
    ["26530","부산 사상구","Busan · Sasang-gu"],
    ["26710","부산 기장군","Busan · Gijang-gun"],
    ["27110","대구 중구","Daegu · Jung-gu"],
    ["27140","대구 동구","Daegu · Dong-gu"],
    ["27170","대구 서구","Daegu · Seo-gu"],
    ["27200","대구 남구","Daegu · Nam-gu"],
    ["27230","대구 북구","Daegu · Buk-gu"],
    ["27260","대구 수성구","Daegu · Suseong-gu"],
    ["27290","대구 달서구","Daegu · Dalseo-gu"],
    ["27710","대구 달성군","Daegu · Dalseong-gun"],
    ["27720","대구 군위군","Daegu · Gunwi-gun"],
    ["28125","인천 제물포구","Incheon · Jemulpo-gu"],
    ["28155","인천 영종구","Incheon · Yeongjong-gu"],
    ["28177","인천 미추홀구","Incheon · Michuhol-gu"],
    ["28185","인천 연수구","Incheon · Yeonsu-gu"],
    ["28200","인천 남동구","Incheon · Namdong-gu"],
    ["28237","인천 부평구","Incheon · Bupyeong-gu"],
    ["28245","인천 계양구","Incheon · Gyeyang-gu"],
    ["28275","인천 서해구","Incheon · Seohae-gu"],
    ["28290","인천 검단구","Incheon · Geomdan-gu"],
    ["28710","인천 강화군","Incheon · Ganghwa-gun"],
    ["28720","인천 옹진군","Incheon · Ongjin-gun"],
    ["30110","대전 동구","Daejeon · Dong-gu"],
    ["30140","대전 중구","Daejeon · Jung-gu"],
    ["30170","대전 서구","Daejeon · Seo-gu"],
    ["30200","대전 유성구","Daejeon · Yuseong-gu"],
    ["30230","대전 대덕구","Daejeon · Daedeok-gu"],
    ["31110","울산 중구","Ulsan · Jung-gu"],
    ["31140","울산 남구","Ulsan · Nam-gu"],
    ["31170","울산 동구","Ulsan · Dong-gu"],
    ["31200","울산 북구","Ulsan · Buk-gu"],
    ["31710","울산 울주군","Ulsan · Ulju-gun"],
    ["36110","세종시","Sejong-si"],
    ["41111","수원 장안구","Suwon · Jangan-gu"],
    ["41113","수원 권선구","Suwon · Gwonseon-gu"],
    ["41115","수원 팔달구","Suwon · Paldal-gu"],
    ["41117","수원 영통구","Suwon · Yeongtong-gu"],
    ["41131","성남 수정구","Seongnam · Sujeong-gu"],
    ["41133","성남 중원구","Seongnam · Jungwon-gu"],
    ["41135","성남 분당구","Seongnam · Bundang-gu"],
    ["41150","의정부시","Uijeongbu-si"],
    ["41171","안양 만안구","Anyang · Manan-gu"],
    ["41173","안양 동안구","Anyang · Dongan-gu"],
    ["41192","부천 원미구","Bucheon · Wonmi-gu"],
    ["41194","부천 소사구","Bucheon · Sosa-gu"],
    ["41196","부천 오정구","Bucheon · Ojeong-gu"],
    ["41210","광명시","Gwangmyeong-si"],
    ["41220","평택시","Pyeongtaek-si"],
    ["41250","동두천시","Dongducheon-si"],
    ["41271","안산 상록구","Ansan · Sangnok-gu"],
    ["41273","안산 단원구","Ansan · Danwon-gu"],
    ["41281","고양 덕양구","Goyang · Deogyang-gu"],
    ["41285","고양 일산동구","Goyang · Ilsandong-gu"],
    ["41287","고양 일산서구","Goyang · Ilsanseo-gu"],
    ["41290","과천시","Gwacheon-si"],
    ["41310","구리시","Guri-si"],
    ["41360","남양주시","Namyangju-si"],
    ["41370","오산시","Osan-si"],
    ["41390","시흥시","Siheung-si"],
    ["41410","군포시","Gunpo-si"],
    ["41430","의왕시","Uiwang-si"],
    ["41450","하남시","Hanam-si"],
    ["41461","용인 처인구","Yongin · Cheoin-gu"],
    ["41463","용인 기흥구","Yongin · Giheung-gu"],
    ["41465","용인 수지구","Yongin · Suji-gu"],
    ["41480","파주시","Paju-si"],
    ["41500","이천시","Icheon-si"],
    ["41550","안성시","Anseong-si"],
    ["41570","김포시","Gimpo-si"],
    ["41591","화성 만세구","Hwaseong · Manse-gu"],
    ["41593","화성 효행구","Hwaseong · Hyohang-gu"],
    ["41595","화성 병점구","Hwaseong · Byeongjeom-gu"],
    ["41597","화성 동탄구","Hwaseong · Dongtan-gu"],
    ["41610","광주시","Gwangju-si"],
    ["41630","양주시","Yangju-si"],
    ["41650","포천시","Pocheon-si"],
    ["41670","여주시","Yeoju-si"],
    ["41800","연천군","Yeoncheon-gun"],
    ["41820","가평군","Gapyeong-gun"],
    ["41830","양평군","Yangpyeong-gun"],
    ["43111","청주 상당구","Cheongju · Sangdang-gu"],
    ["43112","청주 서원구","Cheongju · Seowon-gu"],
    ["43113","청주 흥덕구","Cheongju · Heungdeok-gu"],
    ["43114","청주 청원구","Cheongju · Cheongwon-gu"],
    ["43130","충주시","충주시"],
    ["43150","제천시","제천시"],
    ["43720","보은군","보은군"],
    ["43730","옥천군","옥천군"],
    ["43740","영동군","영동군"],
    ["43745","증평군","증평군"],
    ["43750","진천군","진천군"],
    ["43760","괴산군","괴산군"],
    ["43770","음성군","음성군"],
    ["43800","단양군","단양군"],
    ["44131","천안 동남구","Cheonan · Dongnam-gu"],
    ["44133","천안 서북구","Cheonan · Seobuk-gu"],
    ["44150","공주시","공주시"],
    ["44180","보령시","보령시"],
    ["44200","아산시","아산시"],
    ["44210","서산시","서산시"],
    ["44230","논산시","논산시"],
    ["44250","계룡시","계룡시"],
    ["44270","당진시","당진시"],
    ["44710","금산군","금산군"],
    ["44760","부여군","부여군"],
    ["44770","서천군","서천군"],
    ["44790","청양군","청양군"],
    ["44800","홍성군","홍성군"],
    ["44810","예산군","예산군"],
    ["44825","태안군","태안군"],
    ["47111","포항 남구","Pohang · Nam-gu"],
    ["47113","포항 북구","Pohang · Buk-gu"],
    ["47130","경주시","경주시"],
    ["47150","김천시","김천시"],
    ["47170","안동시","안동시"],
    ["47190","구미시","Gumi-si"],
    ["47210","영주시","영주시"],
    ["47230","영천시","영천시"],
    ["47250","상주시","상주시"],
    ["47280","문경시","문경시"],
    ["47290","경산시","경산시"],
    ["47730","의성군","의성군"],
    ["47750","청송군","청송군"],
    ["47760","영양군","영양군"],
    ["47770","영덕군","영덕군"],
    ["47820","청도군","청도군"],
    ["47830","고령군","고령군"],
    ["47840","성주군","성주군"],
    ["47850","칠곡군","칠곡군"],
    ["47900","예천군","예천군"],
    ["47920","봉화군","봉화군"],
    ["47930","울진군","울진군"],
    ["47940","울릉군","울릉군"],
    ["48121","창원 의창구","Changwon · Uichang-gu"],
    ["48123","창원 성산구","Changwon · Seongsan-gu"],
    ["48125","창원 마산합포구","Changwon · Masanhappo-gu"],
    ["48127","창원 마산회원구","Changwon · Masanhoewon-gu"],
    ["48129","창원 진해구","Changwon · Jinhae-gu"],
    ["48170","진주시","진주시"],
    ["48220","통영시","통영시"],
    ["48240","사천시","사천시"],
    ["48250","김해시","Gimhae-si"],
    ["48270","밀양시","밀양시"],
    ["48310","거제시","거제시"],
    ["48330","양산시","Yangsan-si"],
    ["48720","의령군","의령군"],
    ["48730","함안군","함안군"],
    ["48740","창녕군","창녕군"],
    ["48820","고성군","고성군"],
    ["48840","남해군","남해군"],
    ["48850","하동군","하동군"],
    ["48860","산청군","산청군"],
    ["48870","함양군","함양군"],
    ["48880","거창군","거창군"],
    ["48890","합천군","합천군"],
    ["50110","제주시","Jeju-si"],
    ["50130","서귀포시","Seogwipo-si"],
    ["51110","춘천시","Chuncheon-si"],
    ["51130","원주시","Wonju-si"],
    ["51150","강릉시","Gangneung-si"],
    ["51170","동해시","동해시"],
    ["51190","태백시","태백시"],
    ["51210","속초시","속초시"],
    ["51230","삼척시","삼척시"],
    ["51720","홍천군","홍천군"],
    ["51730","횡성군","횡성군"],
    ["51750","영월군","영월군"],
    ["51760","평창군","평창군"],
    ["51770","정선군","정선군"],
    ["51780","철원군","철원군"],
    ["51790","화천군","화천군"],
    ["51800","양구군","양구군"],
    ["51810","인제군","인제군"],
    ["51820","고성군","고성군"],
    ["51830","양양군","양양군"],
    ["52111","전주 완산구","Jeonju · Wansan-gu"],
    ["52113","전주 덕진구","Jeonju · Deokjin-gu"],
    ["52130","군산시","Gunsan-si"],
    ["52140","익산시","익산시"],
    ["52180","정읍시","정읍시"],
    ["52190","남원시","남원시"],
    ["52210","김제시","김제시"],
    ["52710","완주군","완주군"],
    ["52720","진안군","진안군"],
    ["52730","무주군","무주군"],
    ["52740","장수군","장수군"],
    ["52750","임실군","임실군"],
    ["52770","순창군","순창군"],
    ["52790","고창군","고창군"],
    ["52800","부안군","부안군"]
  ];
  const apiBase="https://krei-subscription-insight.vercel.app/api/market-insight";
  const regionSelect=document.getElementById("region-select");
  const periodSelect=document.getElementById("period-select");
  const marketSelect=document.getElementById("market-select");
  const statusEl=document.getElementById("data-status");
  const statusMessage=document.getElementById("status-message");
  const chartBox=document.getElementById("market-chart");
  let currentData=null;
  let activeMetric="volume";
  let activeMarket="sale";

  function safe(value){return String(value==null?"":value).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function number(value,digits){if(value==null||!Number.isFinite(Number(value)))return "—";return new Intl.NumberFormat(english?"en-US":"ko-KR",{maximumFractionDigits:digits==null?0:digits}).format(Number(value));}
  function pct(value){if(value==null||!Number.isFinite(Number(value)))return "—";return (Number(value)>0?"+":"")+number(value,1)+"%";}
  function changeClass(value){return value==null?"":Number(value)>0?"positive":Number(value)<0?"negative":"";}
  function status(kind,message){statusEl.className="data-status"+(kind?" "+kind:"");statusEl.innerHTML="<i></i>"+safe(kind==="connected"?text.ready:kind==="error"?text.error:text.waiting);statusMessage.textContent=message;}
  const provinceSelect=document.getElementById("province-select");
  const citySelect=document.getElementById("city-select");
  const districtSelect=document.getElementById("district-select");
  const provinceNames={"11":["서울특별시","Seoul"],"28":["인천광역시","Incheon"],"41":["경기도","Gyeonggi-do"],"26":["부산광역시","Busan"],"27":["대구광역시","Daegu"],"12":["전남광주통합특별시","Gwangju–Jeonnam Special City"],"30":["대전광역시","Daejeon"],"31":["울산광역시","Ulsan"],"36":["세종특별자치시","Sejong"],"51":["강원특별자치도","Gangwon State"],"43":["충청북도","Chungcheongbuk-do"],"44":["충청남도","Chungcheongnam-do"],"52":["전북특별자치도","Jeonbuk State"],"47":["경상북도","Gyeongsangbuk-do"],"48":["경상남도","Gyeongsangnam-do"],"50":["제주특별자치도","Jeju"]};
  const metroCities={"11":["서울특별시","Seoul"],"28":["인천광역시","Incheon"],"26":["부산광역시","Busan"],"27":["대구광역시","Daegu"],"30":["대전광역시","Daejeon"],"31":["울산광역시","Ulsan"],"36":["세종특별자치시","Sejong"]};
  function regionMeta(r){
    const prefix=r[0].slice(0,2), province=provinceNames[prefix]||["기타","Other"], koParts=r[1].split(" "), enParts=r[2].split(" · ");
    let cityKo,cityEn,districtKo="",districtEn="";
    if(metroCities[prefix]){cityKo=metroCities[prefix][0];cityEn=metroCities[prefix][1];if(koParts.length>1){districtKo=koParts.slice(1).join(" ");districtEn=enParts.slice(1).join(" ");}}
    else if(prefix==="12"&&r[1].indexOf("광주특별시 ")===0){cityKo="광주특별시";cityEn="Gwangju Special City";districtKo=koParts.slice(1).join(" ");districtEn=enParts.slice(1).join(" ");}
    else if(koParts.length>1){cityKo=koParts[0].endsWith("시")?koParts[0]:koParts[0]+"시";cityEn=enParts[0];districtKo=koParts.slice(1).join(" ");districtEn=enParts.slice(1).join(" ");}
    else{cityKo=r[1];cityEn=r[2];}
    return {code:r[0],provinceCode:prefix,provinceKo:province[0],provinceEn:province[1],cityKo:cityKo,cityEn:cityEn,districtKo:districtKo,districtEn:districtEn};
  }
  const regionItems=regions.map(regionMeta);
  function addOption(select,value,label){const o=document.createElement("option");o.value=value;o.textContent=label;select.appendChild(o);}
  function fillRegions(){
    regions.forEach(function(r){addOption(regionSelect,r[0],english?r[2]:r[1]);});
    Array.from(new Set(regionItems.map(function(r){return r.provinceCode;}))).forEach(function(code){const p=provinceNames[code];if(p)addOption(provinceSelect,code,english?p[1]:p[0]);});
    provinceSelect.value="11";fillCities();citySelect.value="서울특별시";fillDistricts();districtSelect.value="11680";regionSelect.value="11680";
  }
  function fillCities(){
    citySelect.innerHTML="";
    addOption(citySelect,"__ALL_CITIES__",english?"All cities / counties":"전체 시·군");
    const items=regionItems.filter(function(r){return r.provinceCode===provinceSelect.value;});
    Array.from(new Map(items.map(function(r){return [r.cityKo,r];})).values()).forEach(function(r){addOption(citySelect,r.cityKo,english?r.cityEn:r.cityKo);});
    citySelect.disabled=!items.length;
  }
  function fillDistricts(){
    districtSelect.innerHTML="";
    if(citySelect.value==="__ALL_CITIES__"){
      addOption(districtSelect,"__ALL_DISTRICTS__",english?"All districts":"전체 구·군");
      districtSelect.disabled=true;
      return;
    }
    const items=regionItems.filter(function(r){return r.provinceCode===provinceSelect.value&&r.cityKo===citySelect.value;});
    const districts=items.filter(function(r){return r.districtKo;});
    addOption(districtSelect,"__ALL_DISTRICTS__",districts.length?(english?"All districts":"전체 구·군"):(english?"Entire city / county":"시·군 전체"));
    districts.forEach(function(r){addOption(districtSelect,r.code,english?r.districtEn:r.districtKo);});
    districtSelect.disabled=false;
  }
  function selectedRegionItems(){
    const provinceItems=regionItems.filter(function(r){return r.provinceCode===provinceSelect.value;});
    if(citySelect.value==="__ALL_CITIES__")return provinceItems;
    const cityItems=provinceItems.filter(function(r){return r.cityKo===citySelect.value;});
    if(districtSelect.value==="__ALL_DISTRICTS__")return cityItems;
    const chosen=cityItems.find(function(r){return r.code===districtSelect.value;});
    return chosen?[chosen]:cityItems.filter(function(r){return !r.districtKo;}).slice(0,1);
  }
  function selectedRegionLabel(){
    const province=provinceNames[provinceSelect.value]||["",""];
    if(citySelect.value==="__ALL_CITIES__")return (english?province[1]:province[0])+(english?" · All cities / counties":" 전체 시·군");
    const city=citySelect.options[citySelect.selectedIndex]?citySelect.options[citySelect.selectedIndex].textContent:"";
    if(districtSelect.value==="__ALL_DISTRICTS__"){const cityItems=regionItems.filter(function(r){return r.provinceCode===provinceSelect.value&&r.cityKo===citySelect.value;});return cityItems.some(function(r){return r.districtKo;})?city+(english?" · All districts":" 전체 구·군"):city;}
    const district=districtSelect.options[districtSelect.selectedIndex]?districtSelect.options[districtSelect.selectedIndex].textContent:"";
    return city+(district&&district!==(english?"Entire city / county":"시·군 전체")?" "+district:"");
  }
  function syncRegionAndLoad(){
    const selected=selectedRegionItems();
    if(!selected.length)return;
    regionSelect.value=selected[0].code;
    renderCrossMarketComparison();
    load();
  }
  function resetKpis(){
    ["kpi-volume","kpi-volume-rate","kpi-price","kpi-price-rate"].forEach(function(id){document.getElementById(id).textContent="—";});
    ["kpi-volume-change","kpi-volume-rate-note","kpi-price-change","kpi-price-rate-note"].forEach(function(id){document.getElementById(id).textContent=text.noChange;});
  }
  function configureLabels(){
    const labels=document.querySelectorAll(".metric-card .metric-label");
    const notes=document.querySelectorAll(".metric-card small");
    if(activeMarket==="rent"){
      labels[0].textContent=english?"Monthly rental contracts":"월간 전월세 계약 건수";
      labels[1].textContent=english?"Jeonse / monthly rent":"전세 / 월세 계약";
      labels[2].textContent=english?"Median deposit":"중위 보증금";
      labels[3].textContent=english?"Median monthly rent":"중위 월세";
      notes[0].textContent=english?"MOLIT contract month":"국토교통부 계약월 기준";
      notes[1].textContent=english?"Jeonse / monthly contracts":"전세 / 월세 건수";
      notes[2].textContent=english?"KRW 10,000":"만원";
      notes[3].textContent=english?"KRW 10,000 / month":"만원/월";
    }else{
      labels[0].textContent=english?"Monthly reported sale contracts":"월간 실거래 신고 건수";
      labels[1].textContent=english?"Change in reported contracts":"신고 건수 전월 대비";
      labels[2].textContent=english?"Median transaction price":"중위 실거래 가격";
      labels[3].textContent=english?"Price per sq. m. change":"㎡당 가격 전월 대비";
      notes[0].textContent=english?"MOLIT contract month":"국토교통부 계약월 기준";
      notes[1].textContent=english?"Month-over-month change":"전월 대비 증감률";
      notes[2].textContent=english?"KRW 10k / sq. m · adjusted by area":"만원/㎡ · 면적 보정 거래가격";
      notes[3].textContent=english?"Change in monthly median":"월별 중위값 증감률";
    }
    document.querySelectorAll(".chart-tab").forEach(function(button){
      const m=button.dataset.metric;
      button.hidden=activeMarket==="rent"?!["volume","deposit","rent"].includes(m):!["volume","price"].includes(m);
      if(activeMarket!=="rent"&&m==="price")button.hidden=false;
    });
    if(activeMarket==="rent"&&activeMetric==="price")activeMetric="deposit";
    if(activeMarket!=="rent"&&(activeMetric==="deposit"||activeMetric==="rent"))activeMetric="price";
    document.querySelectorAll(".chart-tab").forEach(function(b){b.classList.toggle("active",b.dataset.metric===activeMetric);b.setAttribute("aria-pressed",String(b.dataset.metric===activeMetric));});
  }
  function emptyChart(message,detail){chartBox.innerHTML='<div class="chart-empty"><span class="empty-mark">KRI</span><strong>'+safe(message)+'</strong><p>'+safe(detail||"")+'</p></div>';document.getElementById("trend-table").innerHTML='<tr><td colspan="5" class="table-empty">'+safe(text.tableEmpty)+'</td></tr>';document.getElementById("row-count").textContent="0"+text.month;}
  function renderKpis(rows){
    if(!rows.length){resetKpis();return;}
    const latest=rows[rows.length-1];
    document.getElementById("kpi-volume").textContent=number(latest.count)+(english?" txns":"건");
    if(activeMarket==="rent"){
      document.getElementById("kpi-volume-change").textContent=number(latest.jeonseCount)+" / "+number(latest.monthlyCount)+(english?" Jeonse / monthly":" 전세 / 월세");
      document.getElementById("kpi-volume-rate").textContent=latest.jeonseCount+"/"+latest.monthlyCount;
      document.getElementById("kpi-volume-rate").className="metric-value";
      document.getElementById("kpi-volume-rate-note").textContent=english?"Jeonse / monthly":"전세 / 월세";
      document.getElementById("kpi-price").textContent=latest.medianDeposit==null?"—":number(latest.medianDeposit);
      document.getElementById("kpi-price-change").textContent=english?"KRW 10k":"만원";
      document.getElementById("kpi-price-rate").textContent=latest.medianMonthlyRent==null?"—":number(latest.medianMonthlyRent);
      document.getElementById("kpi-price-rate").className="metric-value";
      document.getElementById("kpi-price-rate-note").textContent=english?"KRW 10k / month":"만원/월";
      return;
    }
    const vr=document.getElementById("kpi-volume-rate");vr.textContent=pct(latest.volumeChangePct);vr.className="metric-value "+changeClass(latest.volumeChangePct);
    document.getElementById("kpi-volume-rate-note").textContent=latest.volumeChangePct==null?text.noChange:Number(latest.volumeChangePct)>0?text.up:Number(latest.volumeChangePct)<0?text.down:text.same;
    document.getElementById("kpi-price").textContent=latest.medianPricePerSqm==null?"—":number(latest.medianPricePerSqm,1);
    document.getElementById("kpi-price-change").textContent=latest.medianPricePerSqm==null?text.noChange:text.priceUnit;
    const pr=document.getElementById("kpi-price-rate");pr.textContent=pct(latest.priceChangePct);pr.className="metric-value "+changeClass(latest.priceChangePct);
    document.getElementById("kpi-price-rate-note").textContent=latest.priceChangePct==null?text.noChange:Number(latest.priceChangePct)>0?text.up:Number(latest.priceChangePct)<0?text.down:text.same;
  }
  function makeChart(rows,metric){
    const key=metric==="volume"?"count":metric==="deposit"?"medianDeposit":metric==="rent"?"medianMonthlyRent":"medianPricePerSqm";
    const vals=rows.map(function(r){return Number(r[key]||0);});
    const valid=vals.filter(Number.isFinite);
    if(!valid.length||valid.every(function(v){return v===0;}))return '<div class="chart-empty"><span class="empty-mark">KRI</span><strong>'+safe(text.empty)+'</strong></div>';
    const W=920,H=235,L=55,R=18,T=18,B=36,min=metric==="volume"?0:Math.max(0,Math.min.apply(null,valid)*.94),max=Math.max.apply(null,valid)*1.12||1,uw=W-L-R,uh=H-T-B;
    const x=function(i){return L+(rows.length<=1?uw/2:i*uw/(rows.length-1));};
    const y=function(v){return T+uh-((v-min)/(max-min||1))*uh;};
    let svg="";
    for(let g=0;g<4;g++){const gy=T+g*uh/3;svg+='<line x1="'+L+'" y1="'+gy+'" x2="'+(W-R)+'" y2="'+gy+'" stroke="#edf0f2"/><text x="'+(L-9)+'" y="'+(gy+4)+'" text-anchor="end" fill="#8c98a2" font-size="10">'+safe(number(max-(max-min)*g/3,metric==="volume"?0:1))+'</text>';}
    if(metric==="volume"){
      const bw=Math.max(5,Math.min(24,uw/rows.length*.56));
      rows.forEach(function(r,i){const v=Number(r[key]||0),yy=y(v);svg+='<rect x="'+(x(i)-bw/2)+'" y="'+yy+'" width="'+bw+'" height="'+Math.max(0,T+uh-yy)+'" rx="2" fill="#c7a76a"><title>'+safe(r.month)+": "+safe(number(v))+'</title></rect>';});
    }else{
      const pts=rows.map(function(r,i){return x(i)+","+y(Number(r[key]||0));}).join(" ");
      svg+='<polyline points="'+pts+'" fill="none" stroke="#b18c51" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
      rows.forEach(function(r,i){const v=Number(r[key]||0);svg+='<circle cx="'+x(i)+'" cy="'+y(v)+'" r="3.4" fill="#fff" stroke="#b18c51" stroke-width="2"><title>'+safe(r.month)+": "+safe(number(v,1))+'</title></circle>';});
    }
    rows.forEach(function(r,i){if(rows.length>12&&i%2!==0&&i!==rows.length-1)return;svg+='<text x="'+x(i)+'" y="'+(H-8)+'" text-anchor="middle" fill="#87939d" font-size="9">'+safe(String(r.month||"").slice(2))+'</text>';});
    return '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+safe(metric==="volume"?text.volume:metric==="price"?text.price:metric==="deposit"?(english?"Median deposit":"중위 보증금"):(english?"Median monthly rent":"중위 월세"))+'">'+svg+'</svg>';
  }
  function renderTable(rows){
    const head=document.querySelector(".table-panel thead");
    const body=document.getElementById("trend-table");
    if(activeMarket==="rent"){
      head.innerHTML=english?"<tr><th>Contract month</th><th>Total</th><th>Jeonse</th><th>Monthly</th><th>Median deposit</th><th>Median rent</th></tr>":"<tr><th>계약월</th><th>전체 건수</th><th>전세</th><th>월세</th><th>중위 보증금</th><th>중위 월세</th></tr>";
      if(!rows.length){body.innerHTML='<tr><td colspan="6" class="table-empty">'+safe(text.tableEmpty)+'</td></tr>';return;}
      body.innerHTML=rows.slice().reverse().map(function(r){return "<tr><td>"+safe(r.month)+"</td><td>"+number(r.count)+"</td><td>"+number(r.jeonseCount)+"</td><td>"+number(r.monthlyCount)+"</td><td>"+(r.medianDeposit==null?"—":number(r.medianDeposit)+" 만원")+"</td><td>"+(r.medianMonthlyRent==null?"—":number(r.medianMonthlyRent)+" 만원")+"</td></tr>";}).join("");
    }else{
      head.innerHTML=english?"<tr><th>Contract month</th><th>Transactions</th><th>Volume change</th><th>Median price / sq. m</th><th>Price change</th></tr>":"<tr><th>계약월</th><th>거래량</th><th>거래량 증감률</th><th>중위 실거래가</th><th>㎡당 가격 증감률</th></tr>";
      if(!rows.length){body.innerHTML='<tr><td colspan="5" class="table-empty">'+safe(text.tableEmpty)+'</td></tr>';return;}
            body.innerHTML=rows.slice().reverse().map(function(r){return "<tr><td>"+safe(r.month)+"</td><td>"+number(r.count)+"</td><td class=\""+changeClass(r.volumeChangePct)+"\">"+pct(r.volumeChangePct)+"</td><td>"+(r.medianPricePerSqm==null?"—":number(r.medianPricePerSqm,1)+" "+safe(text.priceUnit))+"</td><td class=\""+changeClass(r.priceChangePct)+"\">"+pct(r.priceChangePct)+"</td></tr>";}).join("");
    }
  }
  function renderChart(){
    if(!currentData)return;
    const labels={volume:text.volume,price:text.price,deposit:english?"Median monthly deposit":"月별 중위 보증금",rent:english?"Median monthly rent":"월별 중위 월세"};
    document.getElementById("chart-legend-label").textContent=labels[activeMetric]||text.volume;
    const foot=document.getElementById("chart-footnote");
    foot.textContent=activeMarket==="rent"?(activeMetric==="volume"?"전월세 계약월 기준 집계이며 전세는 월세금액 0원, 월세는 월세금액이 0원 초과인 계약으로 구분합니다.":"보증금·월세는 각 월의 계약 신고금액 중위값입니다. 신규·갱신 계약이 섞여 있으며 공식 전월세 가격지수와 다릅니다."):(activeMetric==="volume"?text.footV:text.footP);
    chartBox.innerHTML=makeChart(currentData.rows||[],activeMetric);
  }
  function renderData(data){
    currentData=data;const rows=data.rows||[];const regionLabel=data.region&&data.region.name?data.region.name:selectedRegionLabel();
    document.getElementById("selected-region-title").textContent=regionLabel+(english?" Market Trends":" 시장동향");
    document.getElementById("data-period").textContent=rows.length?rows[0].month+" – "+rows[rows.length-1].month:(english?"No records":"거래 데이터 없음");
    document.getElementById("row-count").textContent=rows.length+text.month;
    configureLabels();renderKpis(rows);renderTable(rows);renderChart();
    let detail=document.getElementById("detail-transactions");
    if(!detail){detail=document.createElement("section");detail.id="detail-transactions";detail.className="table-panel";document.querySelector(".table-panel").after(detail);}
    if(activeMarket==="sale-detail"&&Array.isArray(data.transactions)){
      detail.hidden=false;
      detail.innerHTML='<div class="table-heading"><div><p class="eyebrow">DETAILED TRANSACTIONS</p><h2>매매 상세 거래내역</h2></div><span>최근 '+data.transactions.length+'건 · 최대 300건</span></div><div class="table-scroll"><table><thead><tr><th>계약일</th><th>단지명</th><th>거래금액(만원)</th><th>전용면적(㎡)</th><th>층</th><th>읍면동</th></tr></thead><tbody>'+data.transactions.map(function(t){return "<tr><td>"+safe(t.dealDate)+"</td><td>"+safe(t.aptName)+"</td><td>"+number(t.amount)+"</td><td>"+number(t.area,2)+"</td><td>"+safe(t.floor)+"</td><td>"+safe(t.umdName)+"</td></tr>";}).join("")+'</tbody></table></div>';
    }else{detail.hidden=true;detail.innerHTML="";}
  }
  async function load(){
    const selected=selectedRegionItems();
    if(!selected.length)return;
    document.getElementById("refresh-button").disabled=true;
    status("",text.request);
    chartBox.innerHTML='<div class="chart-empty"><span class="empty-mark">KRI</span><strong>'+safe(text.request)+'</strong></div>';
    try{
      const codes=selected.map(function(r){return r.code;});
      const url=apiBase+"?market="+encodeURIComponent(activeMarket)+"&lawdCodes="+encodeURIComponent(codes.join(","))+"&months="+encodeURIComponent(periodSelect.value)+"&regionName="+encodeURIComponent(selectedRegionLabel());
      const response=await fetch(url,{headers:{"Accept":"application/json"}});
      const result=await response.json();
      if(!response.ok){
        currentData=null;resetKpis();
        const message=result.error==="MOLIT_NOT_CONFIGURED"?(english?"The Vercel environment variable "+(result.keyName||"MOLIT_SERVICE_KEY")+" is missing.": "Vercel 환경변수 "+(result.keyName||"MOLIT_SERVICE_KEY")+"가 등록되지 않았습니다."):result.error==="QUERY_TOO_LARGE"?(english?(result.suggestedMonths?"This selection is too large. Shorten the period to "+result.suggestedMonths+" months or less, or narrow the region.":"This selection includes too many regions. Choose a city or county instead."):result.message):result.message||text.unavailable;
        status(result.error==="MOLIT_NOT_CONFIGURED"?"": "error",message);
        emptyChart(message,result.error==="MOLIT_NOT_CONFIGURED"?"API key setup is required on the Vercel server.":text.empty);
        document.getElementById("data-period").textContent=english?"Data pending":"데이터 대기 중";
        return;
      }
      status("connected",(result.source&&result.source.name?result.source.name:text.source)+" · "+text.updated+new Date(result.fetchedAt).toLocaleString(english?"en-US":"ko-KR"));
      renderData(result);
    }catch(e){
      currentData=null;resetKpis();status("error",text.unavailable);emptyChart(text.unavailable,text.missing);
    }finally{document.getElementById("refresh-button").disabled=false;}
  }
  let signalMarket="sale";
  let signalHistoryComplete=false;
  let signalRowsByMarket={sale:[],rent:[]};
  function monthOffset(month,offset){
    const year=Number(month.slice(0,4)),m=Number(month.slice(4,6))-1+offset;
    const d=new Date(Date.UTC(year,m,1));
    return String(d.getUTCFullYear())+String(d.getUTCMonth()+1).padStart(2,"0");
  }
  async function loadMonthlySignalSet(kind,latest){
    const root=kind==="sale"?"molit":"molit-rent";
    const priorMonths=[-1,-2,-3].map(function(offset){return monthOffset(latest.contract_month,offset);});
    const prior=await Promise.all(priorMonths.map(async function(month){
      try{const response=await fetch("/journal/data/"+root+"/monthly/"+month+"-summary.json",{cache:"no-store"});if(!response.ok)return null;return await response.json();}catch(e){return null;}
    }));
    if(prior.some(function(item,index){return !item||item.contract_month!==priorMonths[index];}))return {rows:[],months:priorMonths,complete:false};
    const maps=prior.map(function(item){return new Map((item.district_transaction_counts||[]).filter(function(d){return d.status!=="failed";}).map(function(d){return [d.lawd_cd,Number(d.transaction_rows)||0];}));});
    const latestMap=new Map((latest.district_transaction_counts||[]).filter(function(d){return d.status!=="failed";}).map(function(d){return [d.lawd_cd,d];}));
    const previousMap=maps[0];
    const rows=[];
    latestMap.forEach(function(current,code){
      if(!previousMap.has(code)||!maps[1].has(code)||!maps[2].has(code))return;
      const latestCount=Number(current.transaction_rows)||0;
      const prevCount=previousMap.get(code);
      const baseline=(maps[0].get(code)+maps[1].get(code)+maps[2].get(code))/3;
      if(baseline<10)return;
      const mom=prevCount===0?null:(latestCount-prevCount)/prevCount*100;
      const vsAvg=(latestCount-baseline)/baseline*100;
      if(mom===null||Math.abs(mom)<30||Math.abs(vsAvg)<30)return;
      rows.push({name:current.region_name,count:latestCount,mom:mom,vsAvg:vsAvg});
    });
    rows.sort(function(a,b){return Math.abs(b.vsAvg)-Math.abs(a.vsAvg);});
    return {rows:rows.slice(0,12),months:priorMonths,complete:true};
  }
  function renderMonthlySignals(){
    const rows=signalRowsByMarket[signalMarket]||[];
    const body=document.getElementById("signal-rows");
    const summary=document.getElementById("signal-summary");
    if(!body||!summary)return;
    if(!rows.length){
      summary.textContent=signalHistoryComplete?(english?"No districts currently meet the signal thresholds.":"현재 기준을 충족하는 지역이 없습니다."):(english?"Insufficient archive history. Three preceding monthly summaries are required.":"월별 누적 이력이 부족합니다. 직전 3개월 자료가 쌓인 뒤 분석할 수 있습니다.");
      body.innerHTML='<tr><td colspan="5" class="table-empty">'+(signalHistoryComplete?(english?"No qualifying signals.":"조건을 충족하는 신호가 없습니다."):(english?"Waiting for three prior monthly archives.":"직전 3개월 자료 누적을 기다리고 있습니다."))+'</td></tr>';
      return;
    }
    summary.textContent=english?"Showing up to 12 districts with at least ±30% movement versus both the previous month and the three-month average (minimum baseline: 10 transactions).":"전월 및 이전 3개월 평균 대비 모두 ±30% 이상 변동한 지역 중 최대 12곳입니다. 기준 거래량은 월평균 10건 이상입니다.";
    body.innerHTML=rows.map(function(row){
      const positive=row.vsAvg>0;
      const label=positive?(english?"Volume surge":"거래량 급증"):(english?"Volume drop":"거래량 급감");
      return "<tr><td>"+safe(row.name)+"</td><td>"+number(row.count)+(english?"":"건")+"</td><td class='"+(row.mom>=0?"positive":"negative")+"'>"+(row.mom>0?"+":"")+row.mom.toFixed(1)+"%</td><td class='"+(row.vsAvg>=0?"positive":"negative")+"'>"+(row.vsAvg>0?"+":"")+row.vsAvg.toFixed(1)+"%</td><td><span class='signal-pill "+(positive?"up":"down")+"'>"+label+"</span></td></tr>";
    }).join("");
  }
  let priceSignalMetric="sale";
  let priceSignalRowsByMetric={sale:[],deposit:[],rent:[]};
  let priceSignalCompleteByMetric={sale:false,deposit:false,rent:false};
  const priceMetricFields={
    sale:{value:"median_price_per_sqm_10k_krw",count:"price_sample_count",unit:english?"KRW 10k / sq. m":"만원/㎡",label:english?"Sale price / sq. m":"매매 ㎡당 가격"},
    deposit:{value:"median_deposit_10k_krw",count:"deposit_sample_count",unit:english?"KRW 10k":"만원",label:english?"Rental deposit":"전월세 보증금"},
    rent:{value:"median_monthly_rent_10k_krw",count:"monthly_rent_sample_count",unit:english?"KRW 10k / month":"만원/월",label:english?"Monthly rent":"월세금액"}
  };
  async function loadMonthlyPriceSignalSet(metric,latest){
    const kind=metric==="sale"?"sale":"rent",root=kind==="sale"?"molit":"molit-rent";
    const field=priceMetricFields[metric],priorMonths=[-1,-2,-3].map(function(offset){return monthOffset(latest.contract_month,offset);});
    const prior=await Promise.all(priorMonths.map(async function(month){
      try{const response=await fetch("/journal/data/"+root+"/monthly/"+month+"-summary.json",{cache:"no-store"});if(!response.ok)return null;return await response.json();}catch(e){return null;}
    }));
    if(prior.some(function(item,index){return !item||item.contract_month!==priorMonths[index];}))return {rows:[],complete:false};
    const snapshots=[latest].concat(prior);
    const maps=snapshots.map(function(item){return new Map((item.district_transaction_counts||[]).filter(function(d){return d.status!=="failed";}).map(function(d){return [d.lawd_cd,d];}));});
    const rows=[];
    maps[0].forEach(function(current,code){
      const entries=maps.map(function(map){return map.get(code);});
      if(entries.some(function(item){return !item;}))return;
      const values=entries.map(function(item){return Number(item[field.value]);});
      const counts=entries.map(function(item){return Number(item[field.count])||0;});
      if(values.some(function(value){return !Number.isFinite(value)||value<=0;})||counts.some(function(count){return count<10;}))return;
      const baseline=(values[1]+values[2]+values[3])/3;
      const mom=(values[0]-values[1])/values[1]*100;
      const vsAvg=(values[0]-baseline)/baseline*100;
      if(Math.abs(mom)<10&&Math.abs(vsAvg)<10)return;
      rows.push({name:current.region_name,value:values[0],samples:counts[0],mom:mom,vsAvg:vsAvg,unit:field.unit});
    });
    rows.sort(function(a,b){return Math.abs(b.vsAvg)-Math.abs(a.vsAvg);});
    return {rows:rows.slice(0,12),complete:true};
  }
  function renderPriceSignals(){
    const rows=priceSignalRowsByMetric[priceSignalMetric]||[],body=document.getElementById("price-signal-rows"),summary=document.getElementById("price-signal-summary");
    if(!body||!summary)return;
    const field=priceMetricFields[priceSignalMetric];
    if(!rows.length){
      summary.textContent=priceSignalCompleteByMetric[priceSignalMetric]?(english?"No regions currently meet the price-sample thresholds and movement filter.":"현재 표본 기준과 변동 기준을 충족하는 지역이 없습니다."):(english?"Insufficient monthly price archives or samples. Four consecutive monthly summaries are required.":"월별 가격 이력 또는 표본이 부족합니다. 최근 월과 직전 3개월의 가격 자료가 필요합니다.");
      body.innerHTML='<tr><td colspan="5" class="table-empty">'+(priceSignalCompleteByMetric[priceSignalMetric]?(english?"No qualifying price signals.":"조건을 충족하는 가격 신호가 없습니다."):(english?"Waiting for four monthly price summaries.":"4개월 가격 요약자료 누적을 기다리고 있습니다."))+'</td></tr>';
      return;
    }
    summary.textContent=(english?"Showing regions with at least 10 samples in each month and a movement of at least ±10% versus the prior month or three-month baseline. Metric: ":"매월 표본 10건 이상이며 전월 또는 직전 3개월 평균 대비 ±10% 이상 변동한 지역입니다. 지표: ")+field.label;
    body.innerHTML=rows.map(function(row){
      return "<tr><td>"+safe(row.name)+"</td><td>"+number(row.value,1)+" "+safe(row.unit)+"</td><td>"+number(row.samples)+"</td><td class='"+changeClass(row.mom)+"'>"+pct(row.mom)+"</td><td class='"+changeClass(row.vsAvg)+"'>"+pct(row.vsAvg)+"</td></tr>";
    }).join("");
  }
  async function prepareMonthlyPriceSignals(sale,rent){
    const results=await Promise.all([
      loadMonthlyPriceSignalSet("sale",sale),
      loadMonthlyPriceSignalSet("deposit",rent),
      loadMonthlyPriceSignalSet("rent",rent)
    ]);
    priceSignalRowsByMetric.sale=results[0].rows;
    priceSignalRowsByMetric.deposit=results[1].rows;
    priceSignalRowsByMetric.rent=results[2].rows;
    priceSignalCompleteByMetric={sale:results[0].complete,deposit:results[1].complete,rent:results[2].complete};
    document.getElementById("price-signal-note").textContent=priceSignalCompleteByMetric[priceSignalMetric]
      ?(english?"At least 10 samples are required in each of four months. The three-month baseline is the simple average of monthly medians; transaction mix affects results. This is not an official price index.":"최근 월과 직전 3개월 각각 표본 10건 이상인 지역만 표시합니다. 3개월 기준은 월별 중위값의 단순 평균이며 거래 구성에 영향을 받습니다. 공식 가격지수가 아닙니다.")
      :(english?"Four consecutive monthly price summaries are required.":"4개월 연속 가격 요약자료가 확보되어야 비교할 수 있습니다.");
    renderPriceSignals();
  }
  async function prepareMonthlySignals(sale,rent){
    document.getElementById("signal-month").textContent=(english?"Reference month · ":"기준월 · ")+sale.contract_month;
    const results=await Promise.all([loadMonthlySignalSet("sale",sale),loadMonthlySignalSet("rent",rent)]);
    signalRowsByMarket.sale=results[0].rows;
    signalRowsByMarket.rent=results[1].rows;
    const complete=results.every(function(result){return result.complete;});
    signalHistoryComplete=complete;
    document.getElementById("signal-note").textContent=complete
      ?(english?"A signal requires at least ±30% movement versus both the previous month and the prior three-month average, with a baseline of at least 10 transactions per month. Volume does not indicate price direction.":"신호 기준: 전월 및 직전 3개월 평균 대비 모두 ±30% 이상 변동, 직전 3개월 월평균 10건 이상. 거래량 변화는 가격 방향을 의미하지 않습니다.")
      :(english?"Insufficient monthly archive history. Signals will activate after three preceding monthly summaries are available.":"월별 누적 이력이 부족합니다. 직전 3개월 요약자료가 모두 쌓이면 신호 분석이 활성화됩니다.");
    renderMonthlySignals();
    await prepareMonthlyPriceSignals(sale,rent);
  }
  async function loadNationwideSnapshots(){
    const note=document.getElementById("snapshot-note");
    try{
      const base="/journal/data/";
      const responses=await Promise.all([
        fetch(base+"molit/latest-summary.json",{cache:"no-store"}),
        fetch(base+"molit-rent/latest-summary.json",{cache:"no-store"})
      ]);
      if(responses.some(function(r){return !r.ok;}))throw new Error("snapshot files unavailable");
      const summaries=await Promise.all(responses.map(function(r){return r.json();}));
      const sale=summaries[0],rent=summaries[1];
      const fmt=function(v){return number(v,0);};
      document.getElementById("snapshot-sale-count").textContent=fmt(sale.transaction_count)+(english?"":"건");
      document.getElementById("snapshot-rent-count").textContent=fmt(rent.transaction_count)+(english?"":"건");
      document.getElementById("snapshot-sale-month").textContent=sale.contract_month+(english?" reference month":" 기준");
      document.getElementById("snapshot-rent-month").textContent=rent.contract_month+(english?" reference month":" 기준");
      document.getElementById("snapshot-sale-coverage").textContent=fmt(sale.districts_with_transactions)+"/"+fmt(sale.expected_district_count);
      document.getElementById("snapshot-rent-coverage").textContent=fmt(rent.districts_with_transactions)+"/"+fmt(rent.expected_district_count);
      document.getElementById("snapshot-month").textContent=(english?"Latest month · ":"최신 기준월 · ")+sale.contract_month;
      function renderRanking(id,counts){
        const target=document.getElementById(id);
        const items=Object.entries(counts||{}).sort(function(a,b){return b[1]-a[1];}).slice(0,5);
        target.innerHTML=items.map(function(item,index){
          const label=safe(item[0]),value=fmt(item[1]);
          return "<li><span class='rank-number'>"+(index+1)+"</span><span class='rank-name'>"+label+"</span><strong>"+value+(english?"":"건")+"</strong></li>";
        }).join("")||"<li>"+safe(text.tableEmpty)+"</li>";
      }
      renderRanking("snapshot-sale-regions",sale.province_transaction_counts);
      renderRanking("snapshot-rent-regions",rent.province_transaction_counts);
      await prepareMonthlySignals(sale,rent);
      note.textContent=english
        ?"Monthly nationwide collection summary. The regional trend below is queried separately from the MOLIT transaction API."
        :"전국 요약은 저장된 월별 수집 결과입니다. 아래 지역별 가격·거래량 추이는 선택한 지역의 국토교통부 API를 별도로 조회합니다. 수집 실패 지역은 매매 "+fmt(sale.districts_failed)+"곳, 전월세 "+fmt(rent.districts_failed)+"곳입니다.";
    }catch(error){
      note.textContent=english?"Nationwide summary files could not be loaded.":"전국 요약 데이터를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.";
    }
  }
  let crossMarketSummaries=null;
  function renderCrossMarketComparison(){
    const summary=document.getElementById("cross-market-summary");
    const body=document.getElementById("cross-market-rows");
    if(!crossMarketSummaries){
      summary.textContent=english?"Loading comparison data.":"비교 자료를 불러오고 있습니다.";
      return;
    }
    const sale=crossMarketSummaries.sale,rent=crossMarketSummaries.rent;
    if(!sale.contract_month||sale.contract_month!==rent.contract_month){
      document.getElementById("cross-market-month").textContent=english?"Reference months do not match":"기준월 불일치";
      summary.textContent=english
        ?"Sale and jeonse summaries use different contract months. The ratio is withheld until matching months are available."
        :"매매와 전세 자료의 기준월이 달라 비교를 보류합니다. 동일 계약월 자료가 확보되면 표시합니다.";
      body.innerHTML='<tr><td colspan="6" class="table-empty">'+safe(english?"Matching monthly data required":"동일 기준월 자료가 필요합니다.")+'</td></tr>';
      return;
    }
    document.getElementById("cross-market-month").textContent=(english?"Contract month · ":"계약월 · ")+sale.contract_month;
    const saleByCode=new Map((sale.district_transaction_counts||[]).map(function(row){return [String(row.lawd_cd),row];}));
    const rentByCode=new Map((rent.district_transaction_counts||[]).map(function(row){return [String(row.lawd_cd),row];}));
    const selected=selectedRegionItems();
    const comparisonRows=selected.map(function(region){
      const code=String(region.code);
      const saleRow=saleByCode.get(code),rentRow=rentByCode.get(code);
      if(!saleRow||!rentRow)return null;
      const saleMedian=Number(saleRow.median_price_per_sqm_10k_krw);
      const jeonseMedian=Number(rentRow.median_jeonse_deposit_per_sqm_10k_krw);
      const saleSamples=Number(saleRow.price_sample_count)||0;
      const jeonseSamples=Number(rentRow.jeonse_deposit_per_sqm_sample_count)||0;
      if(saleRow.status!=="collected"||rentRow.status!=="collected"||
         saleSamples<5||jeonseSamples<5||
         !Number.isFinite(saleMedian)||saleMedian<=0||
         !Number.isFinite(jeonseMedian)||jeonseMedian<=0)return null;
      return {
        code:code,
        name:saleRow.region_name||region.regionKo||region.code,
        saleMedian:saleMedian,
        jeonseMedian:jeonseMedian,
        ratio:jeonseMedian/saleMedian*100,
        saleSamples:saleSamples,
        jeonseSamples:jeonseSamples
      };
    }).filter(Boolean).sort(function(a,b){return b.ratio-a.ratio;});
    if(!comparisonRows.length){
      summary.textContent=english
        ?"No regions in the current selection meet the minimum of five valid sale and jeonse samples in both datasets."
        :"현재 선택 범위에서 매매·전세 각각 유효 표본 5건 기준을 충족한 지역이 없습니다. 세부 지역을 바꾸거나 다음 월 자료를 확인해 주세요.";
      body.innerHTML='<tr><td colspan="6" class="table-empty">'+safe(english?"Not enough matched regional coverage":"비교 가능한 지역 표본 부족")+'</td></tr>';
      return;
    }
    summary.textContent=english
      ?comparisonRows.length+" region(s) available · sorted by indicative jeonse ratio (highest first)."
      :comparisonRows.length+"개 지역 비교 가능 · 참고 전세가율이 높은 순서입니다.";
    body.innerHTML=comparisonRows.slice(0,15).map(function(row){
      return "<tr><td>"+safe(row.name)+"</td><td>"+number(row.saleMedian,1)+"</td><td>"+number(row.jeonseMedian,1)+"</td><td>"+number(row.ratio,1)+"%</td><td>"+number(row.saleSamples)+"</td><td>"+number(row.jeonseSamples)+"</td></tr>";
    }).join("");
  }
  async function loadCrossMarketComparison(){
    const summary=document.getElementById("cross-market-summary");
    try{
      const base="/journal/data/";
      const responses=await Promise.all([
        fetch(base+"molit/latest-summary.json",{cache:"no-store"}),
        fetch(base+"molit-rent/latest-summary.json",{cache:"no-store"})
      ]);
      if(responses.some(function(response){return !response.ok;}))throw new Error("comparison summaries unavailable");
      const values=await Promise.all(responses.map(function(response){return response.json();}));
      crossMarketSummaries={sale:values[0],rent:values[1]};
      renderCrossMarketComparison();
    }catch(error){
      document.getElementById("cross-market-month").textContent=english?"Data unavailable":"자료 확인 필요";
      summary.textContent=english
        ?"Monthly sale and rent summary files could not be loaded."
        :"매매·전월세 월간 요약자료를 불러오지 못했습니다.";
      document.getElementById("cross-market-rows").innerHTML='<tr><td colspan="6" class="table-empty">'+safe(english?"Data unavailable":"자료를 확인할 수 없습니다.")+'</td></tr>';
    }
  }

  // Korea Real Estate Board official transaction price indices
  let rebIndexData=null;
  let activeRebSeries="apt_sale_transaction_index";
  const rebIndexCopy=english?{
    loading:"Loading the Korea Real Estate Board index series.",
    unavailable:"The official index data could not be loaded.",
    missing:"No observations are available for this region and series.",
    source:"Korea Real Estate Board official apartment transaction price index",
    latest:"Latest observation",
    index:"Index",
    yoy:"Year over year",
    range:"Displayed period",
    base:"Index base",
    points:"monthly observations",
    note:"The index is a quality-adjusted official transaction price index, not a KRW price per square metre. It is not directly comparable to the transaction-sample median above.",
    sale:"Apartment sale transaction price index",
    jeonse:"Apartment jeonse transaction price index"
  }:{
    loading:"한국부동산원 공식 지수 자료를 불러오고 있습니다.",
    unavailable:"공식 지수 자료를 불러오지 못했습니다.",
    missing:"선택한 지역·지수의 관측값이 없습니다.",
    source:"한국부동산원 아파트 실거래가격지수",
    latest:"최근 관측월",
    index:"지수",
    yoy:"전년 동월 대비",
    range:"표시 기간",
    base:"지수 기준",
    points:"개월 관측값",
    note:"한국부동산원이 제공하는 공식 실거래가격지수입니다. 원화 기준 ㎡당 가격이 아니며, 위의 국토교통부 거래 표본 중위값과 직접 비교할 수 없습니다.",
    sale:"아파트 매매 실거래가격지수",
    jeonse:"아파트 전세 실거래가격지수"
  };
  const rebRegionEnglish={
    "500001":"Nationwide","500002":"Capital area","500003":"Non-capital regions",
    "500004":"Five major metropolitan cities","500005":"Four major metropolitan cities","500006":"Seven provinces",
    "500007":"Seoul","500008":"Busan","500009":"Daegu","500010":"Incheon","500011":"Gwangju",
    "500012":"Daejeon","500013":"Ulsan","500014":"Sejong","500015":"Gyeonggi","500016":"Gangwon",
    "500017":"Chungbuk","500018":"Chungnam","500019":"Jeonbuk","500020":"Jeonnam",
    "500021":"Gyeongbuk","500022":"Gyeongnam","500023":"Jeju",
    "510008":"Seoul · Central","510009":"Seoul · Northeast","510010":"Seoul · Northwest",
    "510011":"Seoul · Southwest","510012":"Seoul · Southeast"
  };
  function rebRegionLabel(row){
    if(english)return rebRegionEnglish[String(row.region_code)]||String(row.region_path||row.region_name).replace(/>/g," · ");
    return String(row.region_path||row.region_name).replace(/>/g," · ");
  }
  function renderRebIndex(){
    const summary=document.getElementById("reb-index-summary");
    const chart=document.getElementById("reb-index-chart");
    if(!rebIndexData)return;
    const regionCode=document.getElementById("reb-index-region").value||"500001";
    const range=Number(document.getElementById("reb-index-range").value)||60;
    const records=(rebIndexData.records||[]).filter(function(row){
      return row.series_id===activeRebSeries&&String(row.region_code)===regionCode&&Number.isFinite(Number(row.value));
    }).sort(function(a,b){return a.period.localeCompare(b.period);});
    if(!records.length){
      summary.textContent=rebIndexCopy.missing;
      chart.innerHTML="<div class='chart-empty'><strong>"+safe(rebIndexCopy.missing)+"</strong></div>";
      ["reb-index-current","reb-index-yoy","reb-index-period"].forEach(function(id){document.getElementById(id).textContent="—";});
      return;
    }
    const visible=records.slice(-range);
    const latest=records[records.length-1];
    const priorPeriod=String(Number(latest.period.slice(0,4))-1)+latest.period.slice(4);
    const prior=records.find(function(row){return row.period===priorPeriod;});
    const yoy=prior?((Number(latest.value)/Number(prior.value))-1)*100:null;
    const base=latest.base_period||"";
    document.getElementById("reb-index-current").textContent=number(latest.value,2);
    document.getElementById("reb-index-yoy").textContent=pct(yoy);
    document.getElementById("reb-index-yoy").className="reb-index-kpi-value "+changeClass(yoy);
    document.getElementById("reb-index-period").textContent=latest.period;
    const first=visible[0].period;
    summary.textContent=rebRegionLabel(latest)+" · "+(activeRebSeries==="apt_sale_transaction_index"?rebIndexCopy.sale:rebIndexCopy.jeonse)+
      " · "+first+"–"+latest.period+" · "+records.length+" "+rebIndexCopy.points+" · "+rebIndexCopy.base+": "+base;
    const values=visible.map(function(row){return Number(row.value);});
    let min=Math.min.apply(null,values),max=Math.max.apply(null,values);
    if(min===max){min-=1;max+=1;}
    const pad=(max-min)*0.12;
    min-=pad;max+=pad;
    const W=880,H=300,L=62,R=22,T=20,B=42,PW=W-L-R,PH=H-T-B;
    const x=function(i){return L+(visible.length<=1?0:i/(visible.length-1))*PW;};
    const y=function(v){return T+(max-v)/(max-min)*PH;};
    const path=visible.map(function(row,i){return (i?"L":"M")+x(i).toFixed(2)+" "+y(Number(row.value)).toFixed(2);}).join(" ");
    let grid="";
    for(let tick=0;tick<=4;tick++){
      const value=max-(max-min)*tick/4, yy=y(value);
      grid+="<line class='reb-grid-line' x1='"+L+"' y1='"+yy+"' x2='"+(W-R)+"' y2='"+yy+"'></line>"+
        "<text class='reb-axis-label reb-y-label' x='"+(L-10)+"' y='"+(yy+4)+"' text-anchor='end'>"+number(value,1)+"</text>";
    }
    const xIndices=[0,Math.floor((visible.length-1)/2),visible.length-1].filter(function(v,i,a){return a.indexOf(v)===i;});
    xIndices.forEach(function(i){
      grid+="<text class='reb-axis-label' x='"+x(i)+"' y='"+(H-12)+"' text-anchor='"+(i===0?"start":i===visible.length-1?"end":"middle")+"'>"+safe(visible[i].period)+"</text>";
    });
    const dots=visible.map(function(row,i){
      return "<circle class='reb-trend-point' cx='"+x(i)+"' cy='"+y(Number(row.value))+"' r='2.5'><title>"+safe(row.period)+": "+number(row.value,2)+"</title></circle>";
    }).join("");
    chart.innerHTML="<svg class='reb-index-svg' viewBox='0 0 "+W+" "+H+"' role='img' aria-label='"+safe(rebIndexCopy.source+" · "+rebRegionLabel(latest))+"'>"+
      grid+"<path class='reb-trend-line' d='"+path+"'></path>"+dots+"</svg>";
    document.getElementById("reb-index-note").textContent=rebIndexCopy.note;
  }
  async function loadRebIndex(){
    const summary=document.getElementById("reb-index-summary");
    summary.textContent=rebIndexCopy.loading;
    try{
      const response=await fetch("/journal/data/reb/latest-data.json",{cache:"no-store"});
      if(!response.ok)throw new Error("official index dataset unavailable");
      rebIndexData=await response.json();
      const rows=rebIndexData.records||[];
      const regions=new Map();
      rows.forEach(function(row){
        if(!regions.has(String(row.region_code)))regions.set(String(row.region_code),row);
      });
      const ordered=Array.from(regions.values()).sort(function(a,b){
        const preferred=["500001","500002","500003","500007","500015","500010","500008","500009","500011","500012","500013","500014","500016","500017","500018","500019","500020","500021","500022","500023","500004","500005","500006","510008","510009","510010","510011","510012"];
        return preferred.indexOf(String(a.region_code))-preferred.indexOf(String(b.region_code));
      });
      const selector=document.getElementById("reb-index-region");
      selector.innerHTML=ordered.map(function(row){
        return "<option value='"+safe(row.region_code)+"'>"+safe(rebRegionLabel(row))+"</option>";
      }).join("");
      selector.value="500001";
      document.getElementById("reb-index-collection").textContent=(english?"Source refresh: ":"자료 수집일: ")+(rebIndexData.generated_at||"");
      renderRebIndex();
    }catch(error){
      summary.textContent=rebIndexCopy.unavailable;
      document.getElementById("reb-index-chart").innerHTML="<div class='chart-empty'><strong>"+safe(rebIndexCopy.unavailable)+"</strong></div>";
    }
  }

  fillRegions();
  loadCrossMarketComparison();
  loadRebIndex();
  document.getElementById("year").textContent=new Date().getFullYear();
  document.getElementById("refresh-button").addEventListener("click",load);
  document.getElementById("reb-index-region").addEventListener("change",renderRebIndex);
  document.getElementById("reb-index-range").addEventListener("change",renderRebIndex);
  document.querySelectorAll(".reb-index-tab").forEach(function(button){
    button.addEventListener("click",function(){
      activeRebSeries=button.dataset.rebSeries==="jeonse"?"apt_jeonse_transaction_index":"apt_sale_transaction_index";
      document.querySelectorAll(".reb-index-tab").forEach(function(item){
        item.classList.toggle("active",item===button);
        item.setAttribute("aria-pressed",String(item===button));
      });
      renderRebIndex();
    });
  });
  marketSelect.addEventListener("change",function(){activeMarket=marketSelect.value;activeMetric=activeMarket==="rent"?"volume":"volume";configureLabels();load();});
  provinceSelect.addEventListener("change",function(){fillCities();citySelect.value="__ALL_CITIES__";fillDistricts();syncRegionAndLoad();});
  citySelect.addEventListener("change",function(){fillDistricts();syncRegionAndLoad();});
  districtSelect.addEventListener("change",syncRegionAndLoad);
  periodSelect.addEventListener("change",load);
  document.querySelectorAll(".chart-tab").forEach(function(button){button.addEventListener("click",function(){activeMetric=button.dataset.metric;document.querySelectorAll(".chart-tab").forEach(function(b){b.classList.toggle("active",b===button);b.setAttribute("aria-pressed",String(b===button));});renderChart();});});
  document.querySelectorAll(".signal-tab").forEach(function(button){button.addEventListener("click",function(){signalMarket=button.dataset.signalMarket;document.querySelectorAll(".signal-tab").forEach(function(item){item.classList.toggle("active",item===button);item.setAttribute("aria-pressed",String(item===button));});renderMonthlySignals();});});
  document.querySelectorAll(".price-signal-tab").forEach(function(button){button.addEventListener("click",function(){priceSignalMetric=button.dataset.priceMetric;document.querySelectorAll(".price-signal-tab").forEach(function(item){item.classList.toggle("active",item===button);item.setAttribute("aria-pressed",String(item===button));});renderPriceSignals();});});
  configureLabels();resetKpis();loadNationwideSnapshots();load();
})();