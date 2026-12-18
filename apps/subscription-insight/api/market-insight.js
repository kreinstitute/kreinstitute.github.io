const MOLIT_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade";
const DATA_SOURCE = "https://www.data.go.kr/data/15126469/openapi.do";
const ALLOWED_ORIGINS = new Set(["https://kreinstitute.github.io","http://localhost:3000","http://127.0.0.1:5500","http://localhost:5500"]);

function send(res,status,body){return res.status(status).json(body);}
function decodeXml(value){return String(value||"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#([0-9]+);/g,(_,d)=>String.fromCodePoint(parseInt(d,10))).trim();}
function tag(xml,name){const source=String(xml||"");const open="<"+name+">";const close="</"+name+">";const start=source.indexOf(open);if(start<0)return "";const end=source.indexOf(close,start+open.length);return end<0?"":decodeXml(source.slice(start+open.length,end));}
function parseItems(xml){
  const items=String(xml||"").split(/<item(?:\\s[^>]*)?>/i).slice(1).map(part=>part.split(/<\\/item>/i)[0]);
  return items.map(item=>{
    const amount=Number(tag(item,"dealAmount").replace(/,/g,"").replace(/[^0-9.]/g,""));
    const area=Number(tag(item,"excluUseAr").replace(/,/g,""));
    return {amount,area,cancelled:Boolean(tag(item,"cdealType"))};
  }).filter(row=>!row.cancelled&&Number.isFinite(row.amount)&&row.amount>0&&Number.isFinite(row.area)&&row.area>0);
}
function median(values){const a=values.filter(Number.isFinite).sort((x,y)=>x-y);if(!a.length)return null;const m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2;}
function change(current,previous){if(!Number.isFinite(current)||!Number.isFinite(previous)||previous===0)return null;return Math.round((current-previous)/previous*10000)/100;}
function monthList(count){const now=new Date();const latest=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1));const result=[];for(let i=count-1;i>=0;i--){const d=new Date(Date.UTC(latest.getUTCFullYear(),latest.getUTCMonth()-i,1));result.push(String(d.getUTCFullYear())+String(d.getUTCMonth()+1).padStart(2,"0"));}return result;}
async function getMonth(key,code,ym){
  const params=new URLSearchParams({serviceKey:key,LAWD_CD:code,DEAL_YMD:ym,pageNo:"1",numOfRows:"1000"});
  const response=await fetch(MOLIT_URL+"?"+params.toString(),{headers:{Accept:"application/xml,text/xml,*/*"}});
  const xml=await response.text();
  if(!response.ok){const err=new Error("국토교통부 API HTTP 오류 ("+response.status+")");err.code="MOLIT_API_ERROR";throw err;}
  const rc=tag(xml,"resultCode");
  if(rc&&rc!=="000"&&rc!=="00"){const err=new Error(tag(xml,"resultMsg")||"공공데이터 API 응답 오류");err.code=/SERVICE_ACCESS_DENIED|SERVICE_KEY|PERMISSION_DENIED/.test(xml)?"MOLIT_API_DENIED":"MOLIT_API_ERROR";throw err;}
  const first=parseItems(xml);const total=Number(tag(xml,"totalCount"))||first.length;const all=first.slice();const pages=Math.min(5,Math.ceil(total/1000));
  for(let p=2;p<=pages;p++){const q=new URLSearchParams({serviceKey:key,LAWD_CD:code,DEAL_YMD:ym,pageNo:String(p),numOfRows:"1000"});const more=await fetch(MOLIT_URL+"?"+q.toString());const moreXml=await more.text();if(!more.ok)throw new Error("국토교통부 API 페이지 조회 오류");all.push.apply(all,parseItems(moreXml));}
  return all;
}
async function limitedMap(items,limit,worker){const results=new Array(items.length);let next=0;async function run(){while(true){const i=next++;if(i>=items.length)return;results[i]=await worker(items[i]);}}await Promise.all(Array.from({length:Math.min(limit,items.length)},run));return results;}

export default async function handler(req,res){
  const origin=req.headers.origin||"";
  if(ALLOWED_ORIGINS.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
  res.setHeader("Access-Control-Allow-Methods","GET, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type, Accept");res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method==="OPTIONS")return res.status(204).end();
  if(req.method!=="GET"){res.setHeader("Allow","GET, OPTIONS");return send(res,405,{error:"METHOD_NOT_ALLOWED",message:"GET 요청만 지원합니다."});}
  const key=process.env.MOLIT_SERVICE_KEY;
  if(!key)return send(res,503,{error:"MOLIT_NOT_CONFIGURED",message:"MOLIT_SERVICE_KEY 환경변수가 설정되지 않았습니다."});
  const code=String(req.query.lawdCode||"");const months=Number(req.query.months||12);const regionName=String(req.query.regionName||"").slice(0,80);
  if(!/^[0-9]{5}$/.test(code))return send(res,400,{error:"INVALID_REGION",message:"지역코드는 5자리 시군구 코드여야 합니다."});
  if(![6,12,24].includes(months))return send(res,400,{error:"INVALID_PERIOD",message:"조회기간은 6, 12, 24개월 중 하나여야 합니다."});
  try{
    const requested=monthList(months);const grouped=await limitedMap(requested,3,ym=>getMonth(key,code,ym));
    const base=requested.map((ym,i)=>{const tx=grouped[i]||[];const p=tx.map(x=>x.amount/x.area);const a=tx.map(x=>x.amount);return {month:ym.slice(0,4)+"-"+ym.slice(4,6),count:tx.length,medianPricePerSqm:median(p)==null?null:Math.round(median(p)*10)/10,medianDealAmount:median(a)==null?null:Math.round(median(a))};});
    const rows=base.map((r,i)=>{const prev=i?base[i-1]:null;return Object.assign({},r,{volumeChangePct:prev?change(r.count,prev.count):null,priceChangePct:prev&&r.medianPricePerSqm!=null&&prev.medianPricePerSqm!=null?change(r.medianPricePerSqm,prev.medianPricePerSqm):null});});
    res.setHeader("Cache-Control","public, s-maxage=21600, stale-while-revalidate=86400");
    return send(res,200,{region:{code,name:regionName},periodMonths:months,source:{name:"국토교통부 아파트 매매 실거래가 자료",url:DATA_SOURCE,unit:"만원/㎡"},method:"월별 계약 건수 및 신고금액/전용면적의 중위값",fetchedAt:new Date().toISOString(),rows});
  }catch(error){return send(res,502,{error:error.code||"MOLIT_API_ERROR",message:error.message||"국토교통부 실거래가 API 조회에 실패했습니다."});}
}