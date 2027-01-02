export const config = { maxDuration: 60 };

const APIS = {
  sale: {
    key: "MOLIT_SERVICE_KEY",
    url: "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade",
    source: "국토교통부 아파트 매매 실거래가 자료",
    sourceUrl: "https://www.data.go.kr/data/15126469/openapi.do"
  },
  "sale-detail": {
    key: "MOLIT_DETAIL_SERVICE_KEY",
    url: "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev",
    source: "국토교통부 아파트 매매 실거래가 상세 자료",
    sourceUrl: "https://www.data.go.kr/data/15126468/openapi.do"
  },
  rent: {
    key: "MOLIT_RENT_SERVICE_KEY",
    url: "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent",
    source: "국토교통부 아파트 전월세 실거래가 자료",
    sourceUrl: "https://www.data.go.kr/data/15126474/openapi.do"
  }
};
const ALLOWED_ORIGINS = new Set(["https://kreinstitute.github.io","http://localhost:3000","http://127.0.0.1:5500","http://localhost:5500"]);

function send(res,status,body){return res.status(status).json(body);}
function decodeXml(value){return String(value||"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#([0-9]+);/g,(_,d)=>String.fromCodePoint(parseInt(d,10))).trim();}
function tag(xml,name){const source=String(xml||"");const open="<"+name+">";const close="</"+name+">";const start=source.indexOf(open);if(start<0)return "";const end=source.indexOf(close,start+open.length);return end<0?"":decodeXml(source.slice(start+open.length,end));}
function itemsFrom(xml){return String(xml||"").split("<item>").slice(1).map(part=>part.split("</item>")[0]);}
function numeric(value){return Number(String(value||"").replace(/,/g,"").replace(/[^0-9.-]/g,""))||0;}
function median(values){const a=values.filter(Number.isFinite).sort((x,y)=>x-y);if(!a.length)return null;const m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2;}
function change(current,previous){if(!Number.isFinite(current)||!Number.isFinite(previous)||previous===0)return null;return Math.round((current-previous)/previous*10000)/100;}
function monthList(count){const now=new Date();const latest=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1));const result=[];for(let i=count-1;i>=0;i--){const d=new Date(Date.UTC(latest.getUTCFullYear(),latest.getUTCMonth()-i,1));result.push(String(d.getUTCFullYear())+String(d.getUTCMonth()+1).padStart(2,"0"));}return result;}
function normalizeApartmentName(value){return String(value||"").normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[\s\u00a0]/g,"");}
function parseSaleItem(item){
  const amount=numeric(tag(item,"dealAmount"));const area=numeric(tag(item,"excluUseAr"));
  return {amount,area,cancelled:Boolean(tag(item,"cdealType")),aptName:tag(item,"aptNm"),year:tag(item,"dealYear"),month:tag(item,"dealMonth"),day:tag(item,"dealDay"),floor:tag(item,"floor"),buildYear:tag(item,"buildYear"),umdName:tag(item,"umdNm"),jibun:tag(item,"jibun"),dealType:tag(item,"dealingGbn"),registeredAt:tag(item,"rgstDate"),dong:tag(item,"aptDong")};
}
function parseRentItem(item){
  const deposit=numeric(tag(item,"deposit"));const monthlyRent=numeric(tag(item,"monthlyRent"));const area=numeric(tag(item,"excluUseAr"));
  return {deposit,monthlyRent,area,cancelled:Boolean(tag(item,"cdealType")),aptName:tag(item,"aptNm"),year:tag(item,"dealYear"),month:tag(item,"dealMonth"),day:tag(item,"dealDay"),floor:tag(item,"floor"),buildYear:tag(item,"buildYear"),umdName:tag(item,"umdNm"),jibun:tag(item,"jibun"),contractTerm:tag(item,"contractTerm"),contractType:tag(item,"contractType"),useRenewalRight:tag(item,"useRRRight"),previousDeposit:numeric(tag(item,"preDeposit")),previousMonthlyRent:numeric(tag(item,"preMonthlyRent"))};
}
// 요청이 한꺼번에 몰려 429가 오면 잠시 쉬었다가 두 번까지 다시 요청한다.
async function fetchMolit(url){
  const options=()=>({headers:{Accept:"application/xml,text/xml,*/*"},signal:AbortSignal.timeout(20000)});
  let response=await fetch(url,options());
  for(const wait of [800,2000]){
    if(response.status!==429)break;
    await new Promise(resolve=>setTimeout(resolve,wait));
    response=await fetch(url,options());
  }
  return response;
}
async function getMonth(config,key,code,ym,kind){
  const params=new URLSearchParams({serviceKey:key,LAWD_CD:code,DEAL_YMD:ym,pageNo:"1",numOfRows:"1000"});
  const response=await fetchMolit(config.url+"?"+params.toString());
  const xml=await response.text();
  if(!response.ok){const err=new Error("국토교통부 API HTTP 오류 ("+response.status+")");err.code=response.status===401||response.status===403?"MOLIT_API_DENIED":"MOLIT_API_ERROR";throw err;}
  const rc=tag(xml,"resultCode");
  if(rc&&rc!=="000"&&rc!=="00"){const err=new Error(tag(xml,"resultMsg")||"공공데이터 API 응답 오류");err.code=/SERVICE_ACCESS_DENIED|SERVICE_KEY|PERMISSION_DENIED/.test(xml)?"MOLIT_API_DENIED":"MOLIT_API_ERROR";throw err;}
  const parse=kind==="rent"?parseRentItem:parseSaleItem;
  const firstItems=itemsFrom(xml);
  const first=firstItems.map(parse).filter(row=>!row.cancelled&&(kind==="rent"?(row.area>0&&row.deposit>=0&&row.monthlyRent>=0):(row.amount>0&&row.area>0)));
  const total=Number(tag(xml,"totalCount"))||firstItems.length;
  const all=first.slice();
  let fetchedRecordCount=firstItems.length;
  const pages=Math.min(5,Math.ceil(total/1000));
  for(let p=2;p<=pages;p++){
    const q=new URLSearchParams({serviceKey:key,LAWD_CD:code,DEAL_YMD:ym,pageNo:String(p),numOfRows:"1000"});
    const more=await fetchMolit(config.url+"?"+q.toString());
    const moreXml=await more.text();if(!more.ok)throw new Error("국토교통부 API 페이지 조회 오류");
    const moreItems=itemsFrom(moreXml);
    fetchedRecordCount+=moreItems.length;
    all.push.apply(all,moreItems.map(parse).filter(row=>!row.cancelled&&(kind==="rent"?(row.area>0&&row.deposit>=0&&row.monthlyRent>=0):(row.amount>0&&row.area>0))));
  }
  all.coverage={totalCount:total,fetchedCount:fetchedRecordCount,truncated:fetchedRecordCount<total,pagesFetched:pages};
  return all;
}
function groupComplexes(rows){
  const groups=new Map();
  rows.forEach(row=>{
    const areaKey=Math.round(row.area);
    const id=[normalizeApartmentName(row.aptName),normalizeApartmentName(row.umdName),normalizeApartmentName(row.jibun),areaKey].join("|");
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(row);
  });
  const dateOf=row=>row.year+"-"+String(row.month).padStart(2,"0")+"-"+String(row.day).padStart(2,"0");
  // 단지 전체(모든 면적)의 신고금액/전용면적 중위값.
  const complexId=row=>[row.aptName,row.umdName,row.jibun].map(normalizeApartmentName).join("|");
  const unitPrices=new Map();
  rows.forEach(row=>{const id=complexId(row);if(!unitPrices.has(id))unitPrices.set(id,[]);unitPrices.get(id).push(row.amount/row.area);});
  const unitMedians=new Map(Array.from(unitPrices,([id,values])=>[id,Math.round(median(values)*10)/10]));
  return Array.from(groups.values()).map(items=>{
    const sorted=items.slice().sort((a,b)=>dateOf(b).localeCompare(dateOf(a)));
    const latest=sorted[0];
    return {aptName:latest.aptName,umdName:latest.umdName,jibun:latest.jibun,buildYear:latest.buildYear,area:latest.area,areaKey:Math.round(latest.area),count:items.length,latestAmount:latest.amount,latestDate:dateOf(latest),latestFloor:latest.floor,medianAmount:Math.round(median(items.map(row=>row.amount))),complexMedianUnitPrice:unitMedians.get(complexId(latest))};
  }).sort((a,b)=>b.latestDate.localeCompare(a.latestDate)||b.count-a.count);
}
async function limitedMap(items,limit,worker){const results=new Array(items.length);let next=0;async function run(){while(true){const i=next++;if(i>=items.length)return;results[i]=await worker(items[i]);}}await Promise.all(Array.from({length:Math.min(limit,items.length)},run));return results;}

// 시·군·구 한 곳의 거래를 반년 단위로 줄여 보낸다. 지도에서 같은 지역의 단지들이 이 응답을 함께 쓴다.
const halfIndex=(year,half)=>year*2+half-1;
async function sendHistory(req,res){
  const kind=String(req.query.kind||""),code=String(req.query.lawdCode||""),found=/^(\d{4})H([12])$/.exec(String(req.query.half||""));
  const config={sale:APIS["sale-detail"],rent:APIS.rent}[kind];
  const now=new Date(Date.now()+9*3600000),year=now.getUTCFullYear(),month=now.getUTCMonth()+1;
  const current=halfIndex(year,month>6?2:1),wanted=found?halfIndex(Number(found[1]),Number(found[2])):0;
  if(!config||!/^[0-9]{5}$/.test(code)||!found||wanted<halfIndex(2006,1)||wanted>current)return send(res,400,{error:"INVALID_HISTORY",message:"거래 종류, 지역코드, 기간을 확인해 주세요."});
  const first=found[2]==="2"?7:1;
  const months=Array.from({length:6},(_,i)=>first+i).filter(m=>wanted<current||m<=month).map(m=>found[1]+String(m).padStart(2,"0"));
  const collect=source=>{
    const key=process.env[source.key];
    if(!key){const err=new Error("거래자료 인증키가 설정되지 않았습니다.");err.code="MOLIT_API_DENIED";throw err;}
    return limitedMap(months,6,ym=>getMonth(source,key,code,ym,kind));
  };
  try{
    let fetched;
    try{fetched=await collect(config);}
    catch(error){if(kind!=="sale"||error.code!=="MOLIT_API_DENIED")throw error;fetched=await collect(APIS.sale);}
    const index=new Map(),names=[];
    const rows=fetched.flat().map(row=>{
      const name=[row.aptName,row.umdName,row.jibun],id=name.join("|");
      if(!index.has(id)){index.set(id,names.length);names.push(name);}
      const date=Number(row.year)*10000+Number(row.month)*100+Number(row.day);
      // 매매: 금액, 직거래 여부 / 전월세: 보증금, 갱신 여부, 월세
      return kind==="sale"?[index.get(id),date,row.area,row.amount,row.floor,row.dealType==="직거래"?1:0]:[index.get(id),date,row.area,row.deposit,row.floor,row.contractType==="갱신"?1:0,row.monthlyRent];
    });
    // 신고와 취소가 이어지는 최근 자료는 자주, 오래된 자료는 드물게 다시 받는다.
    const age=current-wanted,seconds=age===0?21600:age===1?86400:2592000;
    res.setHeader("Cache-Control","public, s-maxage="+seconds+", stale-while-revalidate=86400");
    return send(res,200,{kind,lawdCode:code,half:found[0],months,complete:!fetched.some(list=>list.coverage?.truncated),names,rows});
  }catch(error){return send(res,502,{error:error.code||"MOLIT_API_ERROR",message:"국토교통부 거래자료를 불러오지 못했습니다."});}
}

export default async function handler(req,res){
  const origin=req.headers.origin||"";
  if(ALLOWED_ORIGINS.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
  res.setHeader("Access-Control-Allow-Methods","GET, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type, Accept");res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method==="OPTIONS")return res.status(204).end();
  if(req.method!=="GET"){res.setHeader("Allow","GET, OPTIONS");return send(res,405,{error:"METHOD_NOT_ALLOWED",message:"GET 요청만 지원합니다."});}
  const market=String(req.query.market||"sale");
  if(market==="history")return sendHistory(req,res);
  let config=APIS[market];
  if(!config)return send(res,400,{error:"INVALID_MARKET",message:"market은 sale, sale-detail, rent 중 하나여야 합니다."});
  let key=process.env[config.key];
  let detailFallback=false;
  // 상세자료 이용 승인이 없으면 같은 거래를 담은 기본 매매 자료로 대신한다.
  const useBasicSale=()=>{config=APIS.sale;key=process.env[config.key];detailFallback=true;};
  if(market==="sale-detail"&&!key)useBasicSale();
  if(!key)return send(res,503,{error:"MOLIT_NOT_CONFIGURED",keyName:config.key,message:config.key+" 환경변수가 설정되지 않았습니다."});
  const singleCode=String(req.query.lawdCode||"");
  const codes=String(req.query.lawdCodes||singleCode).split(",").map(x=>x.trim()).filter(Boolean);
  const months=Number(req.query.months||12);const regionName=String(req.query.regionName||"").slice(0,100);const apartmentName=String(req.query.aptName||"").trim().slice(0,100);const normalizedApartmentName=normalizeApartmentName(apartmentName);const apartmentUmdName=String(req.query.umdName||"").trim().slice(0,80);const normalizedUmdName=normalizeApartmentName(apartmentUmdName);const apartmentJibun=String(req.query.jibun||"").trim().slice(0,40);const normalizedJibun=normalizeApartmentName(apartmentJibun);
  if(!codes.length||codes.length>60||codes.some(code=>!/^[0-9]{5}$/.test(code)))return send(res,400,{error:"INVALID_REGION",message:"지역코드는 5자리 시군구 코드 1~60개여야 합니다."});
  if(apartmentName&&market!=="sale-detail"&&market!=="rent")return send(res,400,{error:"INVALID_APARTMENT_FILTER",message:"아파트 단지명 필터는 sale-detail 또는 rent 조회에서만 사용할 수 있습니다."});
  if(req.query.aptName!==undefined&&!normalizedApartmentName)return send(res,400,{error:"INVALID_APARTMENT_NAME",message:"조회할 아파트 단지명을 입력해 주세요."});if((apartmentUmdName||apartmentJibun)&&!normalizedApartmentName)return send(res,400,{error:"INVALID_APARTMENT_FILTER",message:"읍면동·지번 필터에는 아파트 단지명도 필요합니다."});
  if(![6,12,24].includes(months))return send(res,400,{error:"INVALID_PERIOD",message:"조회기간은 6, 12, 24개월 중 하나여야 합니다."});
  const includeRegionBreakdown=String(req.query.regionBreakdown||"")==="true";
  if(includeRegionBreakdown&&(market!=="sale"||normalizedApartmentName))return send(res,400,{error:"INVALID_REGION_BREAKDOWN",message:"지역별 가격 분포는 단지 필터가 없는 매매 조회에서만 사용할 수 있습니다."});
  const includeComplexes=String(req.query.complexBreakdown||"")==="true";
  if(includeComplexes&&(market!=="sale-detail"||normalizedApartmentName||codes.length!==1))return send(res,400,{error:"INVALID_COMPLEX_BREAKDOWN",message:"단지별 집계는 시·군·구 한 곳의 매매 조회에서만 사용할 수 있습니다."});
  const requestedTaskCount=codes.length*months;
  const MAX_REGION_MONTH_REQUESTS=300;
  if(requestedTaskCount>MAX_REGION_MONTH_REQUESTS){
    const maxMonths=Math.floor(MAX_REGION_MONTH_REQUESTS/codes.length);
    const suggestedMonths=[24,12,6].find(value=>value<=maxMonths)||null;
    return send(res,400,{
      error:"QUERY_TOO_LARGE",
      message:suggestedMonths
        ?"선택한 지역과 기간의 조회량이 많습니다. 조회 기간을 "+suggestedMonths+"개월 이하로 줄이거나 지역 범위를 좁혀 주세요."
        :"선택한 지역이 너무 많습니다. 시·군 단위로 범위를 좁혀 주세요.",
      requestedRegionCount:codes.length,
      requestedMonths:months,
      requestedRegionMonthCount:requestedTaskCount,
      maxRegionMonthCount:MAX_REGION_MONTH_REQUESTS,
      suggestedMonths
    });
  }
  try{
    const requested=monthList(months);const kind=market==="rent"?"rent":"sale";
    const tasks=[];requested.forEach(ym=>codes.forEach(code=>tasks.push({ym,code})));
    const collect=()=>limitedMap(tasks,10,item=>getMonth(config,key,item.code,item.ym,kind));
    let fetched;
    try{fetched=await collect();}
    catch(error){
      if(market!=="sale-detail"||detailFallback||error.code!=="MOLIT_API_DENIED"||!process.env[APIS.sale.key])throw error;
      useBasicSale();
      fetched=await collect();
    }
    const rawGrouped=requested.map(ym=>fetched.filter((rows,i)=>tasks[i].ym===ym).flat());
    const dataCoverage=requested.map(ym=>{
      const monthResults=fetched.filter((rows,i)=>tasks[i].ym===ym);
      const totalCount=monthResults.reduce((sum,rows)=>sum+(rows.coverage?.totalCount||0),0);
      const fetchedCount=monthResults.reduce((sum,rows)=>sum+(rows.coverage?.fetchedCount||0),0);
      return {month:ym.slice(0,4)+"-"+ym.slice(4,6),totalCount,fetchedCount,truncated:monthResults.some(rows=>rows.coverage?.truncated)};
    });
    const sameLot=row=>(!normalizedUmdName||normalizeApartmentName(row.umdName)===normalizedUmdName)&&(!normalizedJibun||normalizeApartmentName(row.jibun)===normalizedJibun);
    let grouped=normalizedApartmentName?rawGrouped.map(rows=>rows.filter(row=>normalizeApartmentName(row.aptName)===normalizedApartmentName&&sameLot(row))):rawGrouped;
    // lotMatch: 단지명 표기가 거래자료와 다를 때 읍면동과 지번이 같은 거래로 찾는다. 그 지번에 단지가 하나뿐일 때만 요청한다.
    const lotMatched=String(req.query.lotMatch||"")==="true"&&Boolean(normalizedApartmentName&&normalizedUmdName&&normalizedJibun)&&!grouped.some(rows=>rows.length);
    if(lotMatched)grouped=rawGrouped.map(rows=>rows.filter(sameLot));
    const base=requested.map((ym,i)=>{
      const tx=grouped[i]||[];
      if(kind==="rent"){
        const jeonse=tx.filter(x=>x.monthlyRent===0);const monthly=tx.filter(x=>x.monthlyRent>0);const deposits=tx.map(x=>x.deposit);const rents=monthly.map(x=>x.monthlyRent);
        return {month:ym.slice(0,4)+"-"+ym.slice(4,6),count:tx.length,jeonseCount:jeonse.length,monthlyCount:monthly.length,medianDeposit:median(deposits)==null?null:Math.round(median(deposits)),medianJeonseDeposit:median(jeonse.map(x=>x.deposit))==null?null:Math.round(median(jeonse.map(x=>x.deposit))),medianMonthlyDeposit:median(monthly.map(x=>x.deposit))==null?null:Math.round(median(monthly.map(x=>x.deposit))),medianMonthlyRent:median(rents)==null?null:Math.round(median(rents)),medianJeonsePerSqm:median(jeonse.map(x=>x.deposit/x.area))==null?null:Math.round(median(jeonse.map(x=>x.deposit/x.area))*10)/10};
      }
      const perSqm=tx.map(x=>x.amount/x.area);const amounts=tx.map(x=>x.amount);
      return {month:ym.slice(0,4)+"-"+ym.slice(4,6),count:tx.length,medianPricePerSqm:median(perSqm)==null?null:Math.round(median(perSqm)*10)/10,medianDealAmount:median(amounts)==null?null:Math.round(median(amounts))};
    });
    const rows=base.map((r,i)=>{
      const prev=i?base[i-1]:null;
      if(kind==="rent")return Object.assign({},r,{volumeChangePct:prev?change(r.count,prev.count):null,depositChangePct:prev&&r.medianDeposit!=null&&prev.medianDeposit!=null?change(r.medianDeposit,prev.medianDeposit):null,rentChangePct:prev&&r.medianMonthlyRent!=null&&prev.medianMonthlyRent!=null?change(r.medianMonthlyRent,prev.medianMonthlyRent):null});
      return Object.assign({},r,{volumeChangePct:prev?change(r.count,prev.count):null,priceChangePct:prev&&r.medianPricePerSqm!=null&&prev.medianPricePerSqm!=null?change(r.medianPricePerSqm,prev.medianPricePerSqm):null});
    });
    let regionBenchmarkRows=null;
    if(normalizedApartmentName&&market==="sale-detail"){
      const regionalBase=requested.map((ym,i)=>{
        const tx=rawGrouped[i]||[];
        const perSqm=tx.map(x=>x.amount/x.area);
        const amounts=tx.map(x=>x.amount);
        return {month:ym.slice(0,4)+"-"+ym.slice(4,6),count:tx.length,medianPricePerSqm:median(perSqm)==null?null:Math.round(median(perSqm)*10)/10,medianDealAmount:median(amounts)==null?null:Math.round(median(amounts))};
      });
      regionBenchmarkRows=regionalBase.map((r,i)=>{
        const prev=i?regionalBase[i-1]:null;
        return Object.assign({},r,{
          volumeChangePct:prev?change(r.count,prev.count):null,
          priceChangePct:prev&&r.medianPricePerSqm!=null&&prev.medianPricePerSqm!=null?change(r.medianPricePerSqm,prev.medianPricePerSqm):null
        });
      });
    }
    const payload={region:{code:codes.length===1?codes[0]:null,codes,name:regionName},market,periodMonths:months,source:{name:config.source,url:config.sourceUrl,unit:kind==="rent"?"만원":"만원/㎡"},method:lotMatched?"읍면동, 지번 일치 거래만 집계, 계약 취소 거래 제외":normalizedApartmentName?"단지명"+(normalizedUmdName?", 읍면동":"")+(normalizedJibun?", 지번":"")+" 완전 일치 거래만 집계(공백 제외), 계약 취소 거래 제외":kind==="rent"?"월별 전월세 계약 건수, 보증금 및 월세 중위값":"월별 계약 건수 및 신고금액/전용면적의 중위값",fetchedAt:new Date().toISOString(),rows};
    payload.dataCoverage={
      complete:!dataCoverage.some(row=>row.truncated),
      truncatedMonths:dataCoverage.filter(row=>row.truncated),
      pageLimitPerRegionMonth:5,
      pageSize:1000
    };
    if(detailFallback)payload.detailFallback=true;
    if(includeComplexes)payload.complexes=groupComplexes(fetched.flat());
    if(includeRegionBreakdown){
      payload.regionStats=codes.map(code=>{
        const codeIndexes=tasks.map((task,index)=>task.code===code?index:-1).filter(index=>index>=0);
        const regionTransactions=codeIndexes.flatMap(index=>fetched[index]||[]);
        const unitPrices=regionTransactions.map(row=>row.amount/row.area);
        const dealAmounts=regionTransactions.map(row=>row.amount);
        const coverageRows=codeIndexes.map(index=>({month:tasks[index].ym,coverage:fetched[index]?.coverage||{}}));
        return {
          lawdCode:code,
          transactionCount:regionTransactions.length,
          medianPricePerSqm:median(unitPrices)==null?null:Math.round(median(unitPrices)*10)/10,
          medianDealAmount:median(dealAmounts)==null?null:Math.round(median(dealAmounts)),
          monthsWithTransactions:codeIndexes.filter(index=>(fetched[index]||[]).length>0).length,
          complete:coverageRows.every(row=>!row.coverage.truncated),
          truncatedMonths:coverageRows.filter(row=>row.coverage.truncated).map(row=>row.month)
        };
      });
      payload.regionBreakdownMethod="선택 지역의 최근 "+months+"개월 아파트 매매 신고자료를 시·군·구별로 합산한 신고금액/전용면적 중위값. 취소 거래 제외.";
    }
    if(normalizedApartmentName&&market==="sale-detail"){
      const matched=grouped.flat();
      const withUnitPrice=matched.map(x=>Object.assign({},x,{unitPricePerSqm:x.amount/x.area}));
      const sortedByUnitPrice=withUnitPrice.slice().sort((a,b)=>a.unitPricePerSqm-b.unitPricePerSqm);
      const toStat=row=>row?{
        dealDate:row.year+"-"+String(row.month).padStart(2,"0")+"-"+String(row.day).padStart(2,"0"),
        amount:row.amount,
        area:row.area,
        floor:row.floor,
        unitPricePerSqm:Math.round(row.unitPricePerSqm*10)/10
      }:null;
      payload.matchedApartmentName=apartmentName;
      payload.matchedTransactionCount=matched.length;
      payload.regionBenchmarkRows=regionBenchmarkRows||[];
      payload.apartmentStats={
        count:matched.length,
        medianPricePerSqm:median(withUnitPrice.map(x=>x.unitPricePerSqm))==null?null:Math.round(median(withUnitPrice.map(x=>x.unitPricePerSqm))*10)/10,
        lowestPricePerSqm:toStat(sortedByUnitPrice[0]),
        highestPricePerSqm:toStat(sortedByUnitPrice[sortedByUnitPrice.length-1])
      };
      const areaGroups=new Map();
      matched.forEach(row=>{
        const areaKey=Math.round(row.area);
        if(!areaGroups.has(areaKey))areaGroups.set(areaKey,[]);
        areaGroups.get(areaKey).push(row);
      });
      payload.areaStats=Array.from(areaGroups.entries()).map(([areaKey,items])=>{
        const unitPrices=items.map(row=>row.amount/row.area);
        const amounts=items.map(row=>row.amount);
        const latest=items.slice().sort((a,b)=>(b.year+String(b.month).padStart(2,"0")+String(b.day).padStart(2,"0")).localeCompare(a.year+String(a.month).padStart(2,"0")+String(a.day).padStart(2,"0")))[0];
        return {
          areaKey,
          areaLabel:"전용 "+areaKey+"㎡",
          transactionCount:items.length,
          medianDealAmount:median(amounts)==null?null:Math.round(median(amounts)),
          medianPricePerSqm:median(unitPrices)==null?null:Math.round(median(unitPrices)*10)/10,
          minDealAmount:Math.min(...amounts),
          maxDealAmount:Math.max(...amounts),
          latestDealDate:latest.year+"-"+String(latest.month).padStart(2,"0")+"-"+String(latest.day).padStart(2,"0")
        };
      }).sort((a,b)=>a.areaKey-b.areaKey);
    }
    if(normalizedApartmentName&&market==="rent"){
      const matched=grouped.flat();
      const jeonse=matched.filter(row=>row.monthlyRent===0);
      const monthly=matched.filter(row=>row.monthlyRent>0);
      payload.matchedApartmentName=apartmentName;
      payload.matchedTransactionCount=matched.length;
      payload.rentStats={
        count:matched.length,
        jeonseCount:jeonse.length,
        monthlyCount:monthly.length,
        medianJeonseDeposit:median(jeonse.map(row=>row.deposit))==null?null:Math.round(median(jeonse.map(row=>row.deposit))),
        medianMonthlyDeposit:median(monthly.map(row=>row.deposit))==null?null:Math.round(median(monthly.map(row=>row.deposit))),
        medianMonthlyRent:median(monthly.map(row=>row.monthlyRent))==null?null:Math.round(median(monthly.map(row=>row.monthlyRent)))
      };
      const areaGroups=new Map();
      matched.forEach(row=>{
        const areaKey=Math.round(row.area);
        if(!areaGroups.has(areaKey))areaGroups.set(areaKey,[]);
        areaGroups.get(areaKey).push(row);
      });
      payload.rentAreaStats=Array.from(areaGroups.entries()).map(([areaKey,items])=>{
        const jeonseItems=items.filter(row=>row.monthlyRent===0);
        const monthlyItems=items.filter(row=>row.monthlyRent>0);
        const latest=items.slice().sort((a,b)=>(b.year+String(b.month).padStart(2,"0")+String(b.day).padStart(2,"0")).localeCompare(a.year+String(a.month).padStart(2,"0")+String(a.day).padStart(2,"0")))[0];
        return {
          areaKey,
          areaLabel:"전용 "+areaKey+"㎡",
          transactionCount:items.length,
          jeonseCount:jeonseItems.length,
          monthlyCount:monthlyItems.length,
          jeonseMedianDeposit:median(jeonseItems.map(row=>row.deposit))==null?null:Math.round(median(jeonseItems.map(row=>row.deposit))),
          monthlyMedianDeposit:median(monthlyItems.map(row=>row.deposit))==null?null:Math.round(median(monthlyItems.map(row=>row.deposit))),
          monthlyMedianRent:median(monthlyItems.map(row=>row.monthlyRent))==null?null:Math.round(median(monthlyItems.map(row=>row.monthlyRent))),
          latestDealDate:latest.year+"-"+String(latest.month).padStart(2,"0")+"-"+String(latest.day).padStart(2,"0")
        };
      }).sort((a,b)=>a.areaKey-b.areaKey);
    }
    if(market==="sale-detail"||market==="rent"){
      const transactionLimit=normalizedApartmentName?100:300;
      const latestFirst=grouped.flat().sort((a,b)=>(b.year+String(b.month).padStart(2,"0")+String(b.day).padStart(2,"0")).localeCompare(a.year+String(a.month).padStart(2,"0")+String(a.day).padStart(2,"0"))).slice(0,transactionLimit);
      const transactions=market==="rent"
        ?latestFirst.map(x=>({aptName:x.aptName,contractMonth:x.year+"-"+String(x.month).padStart(2,"0"),dealDate:x.year+"-"+String(x.month).padStart(2,"0")+"-"+String(x.day).padStart(2,"0"),deposit:x.deposit,monthlyRent:x.monthlyRent,area:x.area,floor:x.floor,buildYear:x.buildYear,umdName:x.umdName,jibun:x.jibun,contractTerm:x.contractTerm,contractType:x.contractType,useRRRight:x.useRenewalRight,previousDeposit:x.previousDeposit,previousMonthlyRent:x.previousMonthlyRent}))
        :latestFirst.map(x=>({aptName:x.aptName,contractMonth:x.year+"-"+String(x.month).padStart(2,"0"),dealDate:x.year+"-"+String(x.month).padStart(2,"0")+"-"+String(x.day).padStart(2,"0"),amount:x.amount,area:x.area,unitPricePerSqm:Math.round(x.amount/x.area*10)/10,floor:x.floor,buildYear:x.buildYear,umdName:x.umdName,jibun:x.jibun,dealType:x.dealType,registeredAt:x.registeredAt,dong:x.dong}));
      payload.transactions=transactions;payload.transactionLimit=transactionLimit;
    }
    res.setHeader("Cache-Control","public, s-maxage=21600, stale-while-revalidate=86400");
    return send(res,200,payload);
  }catch(error){return send(res,502,{error:error.code||"MOLIT_API_ERROR",message:error.message||"국토교통부 실거래가 API 조회에 실패했습니다."});}
}
