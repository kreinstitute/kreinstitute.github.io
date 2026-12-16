(() => {
 const input=document.getElementById("pdf-file"),status=document.getElementById("upload-status"),fileName=document.getElementById("file-name"),progress=document.getElementById("progress"),result=document.getElementById("analysis-result"),grid=document.getElementById("result-grid"),preview=document.getElementById("source-preview"),download=document.getElementById("download-json");
 let report=null;
 if(window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
 const rules=[
 ["단지명",[/단지명\s*[:：]?\s*([^\n]{2,70})/,/주택명\s*[:：]?\s*([^\n]{2,70})/]],
 ["공급위치",[/공급위치\s*[:：]?\s*([^\n]{3,100})/,/위\s*치\s*[:：]?\s*([^\n]{3,100})/]],
 ["공급규모",[/공급규모\s*[:：]?\s*([^\n]{2,100})/,/총\s*([0-9,]+\s*세대)/]],
 ["모집공고일",[/입주자모집공고일\s*[:：]?\s*([^\n]{2,40})/,/모집공고일\s*[:：]?\s*([^\n]{2,40})/]],
 ["특별공급 접수",[/특별공급\s*(?:청약)?\s*[:：]?\s*([^\n]{2,60})/]],
 ["일반공급 접수",[/일반공급\s*(?:1순위)?\s*[:：]?\s*([^\n]{2,60})/]],
 ["당첨자 발표",[/당첨자\s*발표일?\s*[:：]?\s*([^\n]{2,50})/]],
 ["전매제한",[/전매제한\s*[:：]?\s*([^\n]{2,100})/]],
 ["거주의무",[/거주의무\s*[:：]?\s*([^\n]{2,100})/]],
 ["재당첨 제한",[/재당첨\s*제한\s*[:：]?\s*([^\n]{2,100})/]],
 ["분양가",[/최고\s*분양가\s*[:：]?\s*([^\n]{2,60})/,/분양가\s*[:：]?\s*([^\n]{2,60})/]],
 ["발코니 확장비",[/((?:발코니)[^\n]{0,80}(?:확장|공사)[^\n]{0,80})/,/((?:발코니)[^\n]{0,80}(?:금액|비용|확장비)[^\n]{0,80})/]],
 ["계약금·중도금·잔금",[/((?:계약금|중도금|잔금)[^\n]{0,120})/]],
 ["중도금 대출",[/((?:중도금\s*대출)[^\n]{0,100})/]],
 ["예비입주자 선정",[/((?:예비입주자)[^\n]{0,100})/]],
 ["가점제·추첨제",[/((?:가점제)[^\n]{0,60}(?:추첨제)[^\n]{0,60})/]],
 ["지역우선",[/((?:지역우선)[^\n]{0,100})/]],
 ["1순위 자격",[/((?:1순위)[^\n]{0,100})/]],
 ["2순위 일정",[/((?:2순위)[^\n]{0,80})/]],
 ["입주예정",[/입주\s*예정\s*[:：]?\s*([^\n]{2,50})/]]
 ];
 function extractKeyRows(pages){
   const terms=/(발코니|확장비|확장공사|계약금|중도금|잔금|대출|전매제한|거주의무|재당첨|예비입주자|가점제|추첨제|지역우선|1순위|2순위|입주예정)/;
   const found=[],seen=new Set();
   (pages||[]).forEach((page,index)=>String(page||"").split(/\n+/).forEach(line=>{
     const clean=line.replace(/\s+/g," ").trim();
     if(clean.length<3||clean.length>260||!terms.test(clean))return;
     const key=index+"|"+clean;
     if(seen.has(key))return;
     seen.add(key);found.push({page:index+1,text:clean});
   }));
   return found.slice(0,30);
 }
 function extract(source){
   const pages=Array.isArray(source)?source:[String(source??"")];
   return rules.map(([label,patterns])=>{
     let value="원문에서 자동 추출되지 않음",pageNumber=null,evidence="";
     for(let i=0;i<pages.length&&!pageNumber;i++){
       for(const re of patterns){const m=String(pages[i]||"").match(re);if(m&&m[1]){
         value=m[1].replace(/[◆◇■□●○※＊*]/g," ").replace(/\s+/g," ").trim();
         evidence=String(m[0]||m[1]).replace(/\s+/g," ").trim().slice(0,180);
         pageNumber=i+1;break;
       }}
     }
     return {label,value,pageNumber,pageNumberLabel:pageNumber?String(pageNumber)+"페이지":"미확인",evidence};
   });
 }
 async function parse(file){if(!window.pdfjsLib)throw Error("PDF 분석 모듈을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.");const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;const pages=[];for(let n=1;n<=pdf.numPages;n++){const p=await pdf.getPage(n),c=await p.getTextContent(),lines=new Map();c.items.forEach(it=>{const y=Math.round(it.transform?.[5]||0),row=lines.get(y)||[];row.push({x:it.transform?.[4]||0,text:it.str||""});lines.set(y,row)});pages.push([...lines.entries()].sort((a,b)=>b[0]-a[0]).map(([,row])=>row.sort((a,b)=>a.x-b.x).map(x=>x.text).join(" ")).join("\n"))}return {pages,total:pdf.numPages}}
 function render(){document.getElementById("result-title").textContent=report.fields[0].value==="원문에서 자동 추출되지 않음"?"입주자모집공고 분석 결과":report.fields[0].value;document.getElementById("result-meta").textContent=report.fileName+" · "+report.pageCount+"페이지 · 브라우저 내 텍스트 추출";grid.replaceChildren();report.fields.forEach(f=>{const card=document.createElement("div");card.className="field";const label=document.createElement("small"),value=document.createElement("b"),page=document.createElement("em");label.textContent=f.label;value.textContent=f.value;page.textContent=f.pageNumberLabel+(f.evidence?" · "+f.evidence:"");card.append(label,value,page);grid.append(card)});preview.textContent=report.text.slice(0,6500)||"추출된 텍스트가 없습니다. 스캔형 PDF일 수 있습니다.";result.hidden=false;result.scrollIntoView({behavior:"smooth",block:"start"})}
 input.addEventListener("change",async()=>{const file=input.files&&input.files[0];if(!file)return;if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf")){status.textContent="PDF 파일만 업로드할 수 있습니다.";return}if(file.size>20*1024*1024){status.textContent="파일 크기는 20MB 이하로 제한됩니다.";return}fileName.textContent=file.name;result.hidden=true;progress.hidden=false;status.textContent="PDF 페이지를 읽고 있습니다.";try{const data=await parse(file),text=data.pages.join("\n");report={service:"KREI 청약 인사이트",reportType:"local-pdf-text-extraction",fileName:file.name,pageCount:data.total,analyzedAt:new Date().toISOString(),fields:extract(data.pages),text};render();const found=report.fields.filter(x=>x.value!=="원문에서 자동 추출되지 않음").length;status.textContent="텍스트 추출 완료 · "+data.total+"페이지 · 항목 후보 "+found+"/"+report.fields.length+"개. 원문 대조가 필요합니다."}catch(e){status.textContent=e.message||"PDF를 분석하지 못했습니다."}finally{progress.hidden=true}});
 download.addEventListener("click",()=>{if(!report)return;const blob=new Blob([JSON.stringify(report,null,2)],{type:"application/json;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="krei-subscription-analysis.json";a.click();URL.revokeObjectURL(url)});
 const zone=document.getElementById("drop-zone");["dragenter","dragover"].forEach(t=>zone.addEventListener(t,e=>{e.preventDefault();zone.style.borderColor="#b3925c"}));["dragleave","drop"].forEach(t=>zone.addEventListener(t,e=>{e.preventDefault();zone.style.borderColor=""}));zone.addEventListener("drop",e=>{const f=e.dataTransfer.files[0];if(!f)return;const dt=new DataTransfer();dt.items.add(f);input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}))});

 // Official Korea Real Estate Board Applyhome APT notice API (server-side key proxy)
 const noticeList=document.getElementById("notice-list"),noticeStatus=document.getElementById("notice-status");
 const loadNotices=document.getElementById("load-notices"),noticePrev=document.getElementById("notice-prev"),noticeNext=document.getElementById("notice-next");
 let noticePage=1,noticeTotalPages=1,currentNoticeRows=[];
 const safe=(v)=>String(v??"").trim();
 function formatDate(v){const s=safe(v);if(/^\d{8}$/.test(s))return s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8);return s||"미제공"}
 function renderNotices(payload){
   const rows=Array.isArray(payload?.data)?payload.data:(Array.isArray(payload?.response?.body?.items?.item)?payload.response.body.items.item:[]);
   noticeList.replaceChildren();
   if(!rows.length){const empty=document.createElement("div");empty.className="notice-empty";empty.textContent="조회된 공고가 없습니다. 조회 기간이나 지역을 바꿔 다시 검색해 주세요.";noticeList.append(empty);noticeTotalPages=1}
   currentNoticeRows=rows;
   rows.forEach((item,index)=>{
     const card=document.createElement("article");card.className="notice-item";
     const title=document.createElement("h3");title.textContent=safe(item.HOUSE_NM)||"단지명 미제공";
     const date=document.createElement("div");date.className="notice-date";date.textContent="모집공고일 "+formatDate(item.RCRIT_PBLANC_DE);
     const address=document.createElement("p");address.textContent="공급위치: "+(safe(item.HSSPLY_ADRES)||"미제공");
     const amount=document.createElement("p");amount.textContent="총 공급규모: "+(safe(item.TOT_SUPLY_HSHLDCO)||"미제공")+"세대";
     const schedule=document.createElement("p");schedule.textContent="청약접수: "+formatDate(item.SPSPLY_RCEPT_BGNDE||item.SUBSCRPT_RCEPT_BGNDE||item.RCEPT_BGNDE)+" ~ "+formatDate(item.GNRL_RCEPT_ENDDE||item.SUBSCRPT_RCEPT_ENDDE||item.RCEPT_ENDDE);
     const type=document.createElement("p");type.textContent="주택구분: "+(safe(item.HOUSE_SECD_NM)||"APT");
     const detail=document.createElement("button");detail.type="button";detail.className="button notice-detail-button";detail.textContent="공고 상세 분석 →";detail.dataset.noticeIndex=String(index);
     card.append(date,title,address,amount,schedule,type,detail);noticeList.append(card);
   });
   const total=Number(payload?.totalCount??payload?.matchCount??0),size=Number(payload?.perPage??20);
   noticeTotalPages=total?Math.max(1,Math.ceil(total/size)):(rows.length===size?noticePage+1:noticePage);
   document.getElementById("notice-page").textContent=noticePage+" 페이지"+(total?" · 전체 "+total+"건":"");
   noticePrev.disabled=noticePage<=1;noticeNext.disabled=noticePage>=noticeTotalPages;
 }

 const detailHost=(()=>{let el=document.getElementById("notice-detail");if(!el){el=document.createElement("section");el.id="notice-detail";el.className="notice-detail";el.hidden=true;noticeList.after(el)}return el})();
 const value=(o,k)=>safe(o&&o[k])||"공고문 원문 확인 필요";
 const flagValue=(o,k)=>{const v=safe(o&&o[k]).toUpperCase();if(v==="Y")return "Y · 해당";if(v==="N")return "N · 해당 없음";return v||"공고문/API 미제공"};
 const areaFlagValue=(o,k)=>{const v=safe(o&&o[k]).toUpperCase();if(v==="Y")return "과열지역(Y)";if(v==="D")return "위축지역(D)";return v||"공고문/API 미제공"};
 const dateRange=(a,b)=>formatDate(a)+" ~ "+formatDate(b);
 function fact(label,text){const d=document.createElement("div");d.className="detail-fact";const s=document.createElement("small"),b=document.createElement("b");s.textContent=label;b.textContent=text;d.append(s,b);return d}
 function section(title,body){const s=document.createElement("section");s.className="detail-section";const h=document.createElement("h3");h.textContent=title;s.append(h,body);return s}
 function modelTable(models){
   const wrap=document.createElement("div");wrap.className="table-scroll";const table=document.createElement("table");table.className="model-table";
   const headers=["주택형","공급면적(㎡)","공급평형","일반","특별","기관추천","다자녀","신혼부부","노부모","생애최초","이전기관","기타","총 공급","최고 분양가","공급면적 기준 평당가"];
   const thead=document.createElement("thead"),head=document.createElement("tr");headers.forEach(t=>{const th=document.createElement("th");th.textContent=t;head.append(th)});thead.append(head);table.append(thead);
   const tbody=document.createElement("tbody");
   models.forEach(m=>{
     const area=Number(m.SUPLY_AR)||0,py=area?area/3.305785:0;
     const priceRaw=String(m.LTTOT_TOP_AMOUNT??"").replace(/,/g,"").trim();
     const price=priceRaw===""?null:Number(priceRaw);
     const hasGeneral=m.SUPLY_HSHLDCO!==undefined&&m.SUPLY_HSHLDCO!==null&&m.SUPLY_HSHLDCO!=="";
     const hasSpecial=m.SPSPLY_HSHLDCO!==undefined&&m.SPSPLY_HSHLDCO!==null&&m.SPSPLY_HSHLDCO!=="";
     const total=(hasGeneral?Number(m.SUPLY_HSHLDCO)||0:0)+(hasSpecial?Number(m.SPSPLY_HSHLDCO)||0:0);
     const totalText=(hasGeneral||hasSpecial)?total.toLocaleString("ko-KR"):"미제공";
     const priceText=price===null||!Number.isFinite(price)?"미제공":price.toLocaleString("ko-KR")+"만원";
     const perPy=price!==null&&Number.isFinite(price)&&py?Math.round(price/py).toLocaleString("ko-KR")+"만원":"미제공";
     const tr=document.createElement("tr");
     [value(m,"HOUSE_TY"),area?area.toFixed(2):"미제공",py?py.toFixed(1)+"평":"미제공",value(m,"SUPLY_HSHLDCO"),value(m,"SPSPLY_HSHLDCO"),value(m,"INSTT_RECOMEND_HSHLDCO"),value(m,"MNYCH_HSHLDCO"),value(m,"NWWDS_HSHLDCO"),value(m,"OLD_PARNTS_SUPORT_HSHLDCO"),value(m,"LFE_FRST_HSHLDCO"),value(m,"TRANSR_INSTT_ENFSN_HSHLDCO"),value(m,"ETC_HSHLDCO"),totalText,priceText,perPy].forEach(t=>{const td=document.createElement("td");td.textContent=t;tr.append(td)});
     tbody.append(tr);
   });
   const sum=key=>models.reduce((acc,m)=>acc+(Number(String(m[key]??"").replace(/,/g,""))||0),0);
   const sumText=key=>models.some(m=>m[key]!==undefined&&m[key]!==null&&m[key]!=="")?sum(key).toLocaleString("ko-KR"):"미제공";
   const totalRow=document.createElement("tr");totalRow.className="model-total-row";
   const hasAnyTotal=models.some(m=>["SUPLY_HSHLDCO","SPSPLY_HSHLDCO"].some(k=>m[k]!==undefined&&m[k]!==null&&m[k]!==""));
   const totalCells=["합계","","",sumText("SUPLY_HSHLDCO"),sumText("SPSPLY_HSHLDCO"),
     sumText("INSTT_RECOMEND_HSHLDCO"),sumText("MNYCH_HSHLDCO"),
     sumText("NWWDS_HSHLDCO"),sumText("OLD_PARNTS_SUPORT_HSHLDCO"),
     sumText("LFE_FRST_HSHLDCO"),sumText("TRANSR_INSTT_ENFSN_HSHLDCO"),
     sumText("ETC_HSHLDCO"),hasAnyTotal?(sum("SUPLY_HSHLDCO")+sum("SPSPLY_HSHLDCO")).toLocaleString("ko-KR"):"미제공",
     "주택형별 상이","공급면적 기준"];
   totalCells.forEach(t=>{const td=document.createElement("td");td.textContent=t;totalRow.append(td)});
   tbody.append(totalRow);table.append(tbody);wrap.append(table);
   const note=document.createElement("p");note.className="table-explain";note.textContent="분양 최고금액 단위는 만원입니다. 평당가는 주택공급면적(SUPLY_AR)을 3.305785로 나눈 공급평형 기준의 단순 환산값이며, 전용면적 기준 시세나 확정 실거래가가 아닙니다.";
   wrap.append(note);return wrap;
 }
 async function openNoticeDetail(item){
   detailHost.hidden=false;detailHost.replaceChildren();detailHost.scrollIntoView({behavior:"smooth",block:"start"});
   const loading=document.createElement("p");loading.className="api-status";loading.textContent="청약홈 상세정보와 주택형별 공급 데이터를 조회하고 있습니다.";detailHost.append(loading);
   try{
     const q=new URLSearchParams();if(item.HOUSE_MANAGE_NO)q.set("houseManageNo",item.HOUSE_MANAGE_NO);if(item.PBLANC_NO)q.set("pblancNo",item.PBLANC_NO);
     const response=await fetch("/api/notice-detail?"+q.toString(),{headers:{Accept:"application/json"}});
     const payload=await response.json();if(!response.ok)throw new Error(payload.message||"상세정보 조회 실패");
     const d=payload.detail||item,models=Array.isArray(payload.models)?payload.models:[];
     detailHost.replaceChildren();
     const top=document.createElement("div");top.className="detail-top";
     const eyebrow=document.createElement("p");eyebrow.className="eyebrow";eyebrow.textContent="KREI · OFFICIAL NOTICE DETAIL";
     const title=document.createElement("h2");title.textContent=value(d,"HOUSE_NM");
     const sub=document.createElement("p");sub.textContent=value(d,"HSSPLY_ADRES")+" · 모집공고일 "+formatDate(d.RCRIT_PBLANC_DE);
     const close=document.createElement("button");close.className="button secondary";close.textContent="상세 닫기";close.onclick=()=>{detailHost.hidden=true};
     top.append(eyebrow,title,sub,close);detailHost.append(top);
     const basics=document.createElement("div");basics.className="detail-facts";
     [["총 공급세대",value(d,"TOT_SUPLY_HSHLDCO")+"세대"],["입주 예정월",formatDate(d.MVN_PREARNGE_YM)],["당첨자 발표",formatDate(d.PRZWNER_PRESNATN_DE)],["문의처",value(d,"MDHS_TELNO")],["사업주체",value(d,"BSNS_MBY_NM")],["시공사",value(d,"CNSTRCT_ENTRPS_NM")]].forEach(x=>basics.append(fact(x[0],x[1])));
     detailHost.append(section("01. 단지 기본정보",basics));
     const dates=document.createElement("div");dates.className="detail-facts";
     [["특별공급",dateRange(d.SPSPLY_RCEPT_BGNDE,d.SPSPLY_RCEPT_ENDDE)],["일반공급",dateRange(d.GNRL_RCEPT_BGNDE||d.RCEPT_BGNDE,d.GNRL_RCEPT_ENDDE||d.RCEPT_ENDDE)],["계약기간",dateRange(d.CNTRCT_CNCLS_BGNDE,d.CNTRCT_CNCLS_ENDDE)]].forEach(x=>dates.append(fact(x[0],x[1])));
     detailHost.append(section("02. 청약 및 계약 일정",dates));
     const rules=document.createElement("div");rules.className="detail-facts";
     [["주택구분",value(d,"HOUSE_SECD_NM")],["분양구분",value(d,"RENT_SECD_NM")],["공급지역",value(d,"SUBSCRPT_AREA_CODE_NM")],["투기과열지구",flagValue(d,"SPECLT_RDN_EARTH_AT")],["분양가상한제",flagValue(d,"PARCPRC_ULS_AT")],["조정대상지역",areaFlagValue(d,"MDAT_TRGET_AREA_SECD")],["공공주택지구",value(d,"PUBLIC_HOUSE_EARTH_AT")],["대규모 택지개발지구",value(d,"LRSCL_BLDLND_AT")],["수도권 내 민영 공공주택지구",value(d,"NPLN_PRVOPR_PUBLIC_HOUSE_AT")],["정비사업 여부",value(d,"IMPRMN_BSNS_AT")],["전매제한·거주의무·재당첨제한","입주자모집공고 PDF 원문 확인 필요"]].forEach(x=>rules.append(fact(x[0],x[1])));
     detailHost.append(section("03. 청약 규제 및 자격 확인",rules));
     const rankDates=document.createElement("div");rankDates.className="detail-facts";
     [["1순위 해당지역",formatDate(d.GNRL_RNK1_CRSPAREA_RCEPT_PD)],["1순위 기타지역",formatDate(d.GNRL_RNK1_ETC_AREA_RCPTDE_PD)],["1순위 경기지역",formatDate(d.GNRL_RNK1_ETC_GG_RCPTDE_PD)],["2순위 해당지역",formatDate(d.GNRL_RNK2_CRSPAREA_RCEPT_PD)],["2순위 기타지역",formatDate(d.GNRL_RNK2_ETC_AREA_RCPTDE_PD)],["2순위 경기지역",formatDate(d.GNRL_RNK2_ETC_GG_RCPTDE_PD)]].forEach(x=>rankDates.append(fact(x[0],x[1])));
     detailHost.append(section("04. 일반공급 순위별 접수일",rankDates));
     const modelBody=models.length?modelTable(models):document.createElement("p");if(!models.length)modelBody.textContent="주택형별 공급정보가 API에서 제공되지 않았습니다. 공고문 원문을 확인해 주세요.";
     detailHost.append(section("05. 주택형별 공급 및 분양가",modelBody));
     const note=document.createElement("div");note.className="detail-note";note.textContent="API에서 제공되지 않는 타입별 발코니 확장비, 총 분양금액, 평당가, 계약금·중도금·잔금 비율, 중도금 대출 조건, 예비입주자 선정비율 등은 입주자모집공고 PDF 원문을 대조해 보완해야 합니다. 미제공 항목은 임의로 추정하지 않습니다.";detailHost.append(note);
     const pdfTools=document.createElement("div");pdfTools.className="source-pdf-tools";
     const pdfLabel=document.createElement("label");pdfLabel.className="button";pdfLabel.textContent="원문 PDF 첨부";
     const pdfInput=document.createElement("input");pdfInput.type="file";pdfInput.accept="application/pdf,.pdf";
     const pdfStatus=document.createElement("span");pdfStatus.textContent="PDF는 이 기기 안에서 분석되며 서버로 업로드되지 않습니다. 스캔형 PDF는 OCR이 필요할 수 있습니다."
     const pdfResults=document.createElement("div");pdfResults.className="detail-facts";\n     const pdfKeyRows=document.createElement("div");pdfKeyRows.className="pdf-key-rows";
     pdfLabel.append(pdfInput);pdfTools.append(pdfLabel,pdfStatus);
     const printButton=document.createElement("button");printButton.type="button";printButton.className="button report-print-button";printButton.textContent="분석 리포트 PDF 저장";printButton.addEventListener("click",()=>window.print());
     detailHost.append(pdfTools,pdfResults,pdfKeyRows,printButton);
     pdfInput.addEventListener("change",async()=>{const file=pdfInput.files&&pdfInput.files[0];if(!file)return;
       if(file.size>20*1024*1024){pdfStatus.textContent="PDF는 20MB 이하 파일만 첨부할 수 있습니다.";return}
       pdfStatus.textContent="원문 PDF를 읽고 있습니다. 파일은 브라우저에서 처리됩니다.";
       try{const parsed=await parse(file),text=parsed.pages.join("\n");
         if(text.replace(/\s/g,"").length<80)throw new Error("PDF에서 검색 가능한 글자를 찾지 못했습니다. 스캔 이미지형 문서일 수 있어 OCR이 필요합니다.");
         const fields=extract(parsed.pages),keyRows=extractKeyRows(parsed.pages);pdfResults.replaceChildren();pdfKeyRows.replaceChildren();
         fields.forEach(f=>{const card=fact(f.label,f.value);const source=document.createElement("em");source.textContent=f.pageNumberLabel+(f.evidence?" · "+f.evidence:"");card.append(source);pdfResults.append(card)});
         const keyHeading=document.createElement("h4");keyHeading.textContent="원문에서 찾은 주요 조건 행";pdfKeyRows.append(keyHeading);
         if(keyRows.length){keyRows.forEach(row=>{const line=document.createElement("div");line.className="pdf-key-row";const page=document.createElement("small");page.textContent=row.page+"페이지";const text=document.createElement("p");text.textContent=row.text;line.append(page,text);pdfKeyRows.append(line)})}
         else{const empty=document.createElement("p");empty.className="api-status";empty.textContent="주요 제한·납부조건과 관련된 텍스트 행을 자동 식별하지 못했습니다. 원문을 직접 확인하세요.";pdfKeyRows.append(empty)}

         pdfStatus.textContent=file.name+" · "+parsed.total+"페이지 · 추출 후보 "+fields.filter(f=>f.value!=="원문에서 자동 추출되지 않음").length+"/"+fields.length+"개. 표시된 페이지와 원문을 대조하세요.";
       }catch(err){pdfStatus.textContent=err.message||"PDF 분석에 실패했습니다."}
     });
     const houseManageNo=safe(d.HOUSE_MANAGE_NO||item.HOUSE_MANAGE_NO),pblancNo=safe(d.PBLANC_NO||item.PBLANC_NO);
     if(houseManageNo&&pblancNo){
       const q=new URLSearchParams({houseManageNo,pblancNo});
       const official=document.createElement("a");official.className="button";official.href="https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do?"+q.toString();official.target="_blank";official.rel="noopener noreferrer";official.textContent="청약홈 상세·모집공고문 보기 ↗";detailHost.append(official);
     }
     const url=value(d,"HMPG_ADRES");
     if(url!=="공고문 원문 확인 필요"&&/^https:\/\//i.test(url)){const a=document.createElement("a");a.className="button";a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="분양 홈페이지 열기 ↗";detailHost.append(a)}
   }catch(e){detailHost.replaceChildren();const msg=document.createElement("p");msg.className="notice-empty";msg.textContent=e.message;detailHost.append(msg)}
 }
 noticeList.addEventListener("click",e=>{const b=e.target.closest(".notice-detail-button");if(!b)return;const item=currentNoticeRows[Number(b.dataset.noticeIndex)];if(item)openNoticeDetail(item)});

 async function fetchNotices(){
   loadNotices.disabled=true;noticeStatus.textContent="한국부동산원 청약홈에서 공고를 불러오는 중입니다.";
   const params=new URLSearchParams({page:String(noticePage),perPage:"20"});
   const start=document.getElementById("notice-start").value,end=document.getElementById("notice-end").value,region=document.getElementById("notice-region").value;
   if(start)params.set("startDate",start);if(end)params.set("endDate",end);if(region)params.set("region",region);
   try{const response=await fetch("/api/notices?"+params.toString(),{headers:{Accept:"application/json"}});
     const data=await response.json();if(!response.ok)throw new Error(data.message||"공고 조회에 실패했습니다.");
     renderNotices(data);noticeStatus.textContent="공식 API 조회 완료 · 데이터 출처: 한국부동산원 청약홈";
   }catch(error){noticeList.replaceChildren();const empty=document.createElement("div");empty.className="notice-empty";empty.textContent=error.message;noticeList.append(empty);noticeStatus.textContent="공고를 불러오지 못했습니다."}
   finally{loadNotices.disabled=false}
 }
 loadNotices.addEventListener("click",()=>{noticePage=1;fetchNotices()});
 noticePrev.addEventListener("click",()=>{if(noticePage>1){noticePage--;fetchNotices()}});
 noticeNext.addEventListener("click",()=>{if(noticePage<noticeTotalPages){noticePage++;fetchNotices()}});

})();