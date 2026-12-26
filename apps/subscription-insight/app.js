(() => {
 const input=document.getElementById("pdf-file"),status=document.getElementById("upload-status"),fileName=document.getElementById("file-name"),progress=document.getElementById("progress"),result=document.getElementById("analysis-result"),grid=document.getElementById("result-grid"),preview=document.getElementById("source-preview"),download=document.getElementById("download-json");
 let report=null,matchSource=null;
 // 어느 경로로 분석했든 가장 최근 공고문을 '내 조건 대조'에 넘긴다.
 function useForMatch(source){
   matchSource=source;
   const host=document.getElementById("notice-match-results");if(!host)return;
   if(host.dataset.scored){document.getElementById("score-calc").click();return}
   const p=document.createElement("p"),en=document.documentElement.lang==="en";
   p.textContent=(en?"Notice ready to compare: ":"대조할 공고: ")+(source.name||source.fileName)+(en?". Enter your details and run the calculation.":" · 왼쪽 정보를 입력하고 '가점 계산 및 공고 대조하기'를 누르세요.");
   host.replaceChildren(p);
 }
 if(window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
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
 // 카드 값은 리포트와 같은 추출기에서 가져온다. 확인된 값만 싣고, 못 찾은 항목은 비워 둔다.
 const NOT_FOUND="원문에서 자동 추출되지 않음";
 function noticeFields(parsed,detail=null,models=[]){
   let x={};try{x=window.KREIReport?.extract(parsed,detail||{},models)||{}}catch(error){console.warn("KREI notice extraction failed",error)}
   const en=document.documentElement.lang==="en",T=(ko,english)=>en?english:ko,g=x.general||{},r=x.rules||{},box=x.boxPage||null,ocr=parsed.ocrPages||[];
   const rows=parsed.pageRows||[],clip=v=>v&&v.length>200?v.slice(0,200)+"…":v||"";
   const won=n=>en?Math.round(n).toLocaleString("en-US")+" KRW":((Math.floor(n/1e8)?Math.floor(n/1e8).toLocaleString("ko-KR")+"억 ":"")+(n%1e8?((n%1e8)/1e4).toLocaleString("ko-KR")+"만":"")).trim()+"원";
   const span=list=>{const a=Math.min(...list),b=Math.max(...list);return a===b?won(a):won(a)+" ~ "+won(b)};
   const field=(label,value,pageNumber,evidence="",raw=false,official=false)=>{
     const ok=Boolean(value);
     return {label,value:ok?value:NOT_FOUND,pageNumber:ok?pageNumber||null:null,pageNumberLabel:!ok?"미확인":official?"청약홈":pageNumber?pageNumber+"페이지":"미확인",evidence:ok?clip(evidence):"",sourceType:!ok?"원문 확인 필요":official?"공식 공고정보":ocr.includes(pageNumber)?"OCR 추출 · 원문 대조 필요":"PDF 텍스트 추출",raw:ok&&raw};
   };
   const after=item=>item?item.text.replace(/^[^:：]{2,12}[:：]\s*/,""):"";
   const date=k=>{const v=formatDate(detail?.[k]);return /^\d{4}-\d{2}-\d{2}$/.test(v)?v:""},range=(a,b)=>{const p=date(a),q=date(b);return !p?"":!q||p===q?p:p+" ~ "+q};
   const size=x.scale||rows.find(v=>/^■\s*공급\s*규모\s*[:：]?\s*\S/.test(v.text)),noSpecial=models.length>0&&models.every(m=>!Number(m.SPSPLY_HSHLDCO||0));
   const place=rows.find(v=>/^[■\s]*공급\s*위치\s*[:：]\s*\S/.test(v.text));
   const prices=x.prices?.byType?[...x.prices.byType.values()].flat().map(v=>v.price).filter(Number.isFinite):[];
   const plan=x.plan,exp=x.expansion||{},area=v=>en?v.replace(/전용면적\s*/g,"").replace(/([\d.]+㎡)\s*초과\s*~?\s*([\d.]+㎡)\s*이하/g,"over $1 to $2").replace(/([\d.]+㎡)\s*이하/g,"up to $1").replace(/([\d.]+㎡)\s*초과/g,"over $1"):v;
   const rule=v=>en&&v?({"없음":"None","미적용":"Not applied","적용":"Applied"}[v]||v.replace(/(\d+)\s*년/g,"$1 years").replace(/(\d+)\s*개월/g,"$1 months")):v;
   const zone=en&&x.area?x.area.replace("투기과열지구","Speculation-overheated district").replace("청약과열지역","Subscription-overheated area").replace("비규제지역","Non-regulated area"):x.area;
   const first=[["GNRL_RNK1_CRSPAREA_RCPTDE",T("해당지역 ","Local ")],["GNRL_RNK1_ETC_AREA_RCPTDE",T("기타지역 ","Other areas ")]].filter(v=>date(v[0])).map(v=>v[1]+date(v[0])).join(" · ");
   return [
     field("단지명",safe(detail?.HOUSE_NM),null,"",true,true),
     field("공급위치",place?after({text:place.text.replace(/^[■\s]+/,"")}):"",place?.page,"",true),
     field("공급규모",size?after({text:size.text.replace(/^[■\s]*공급\s*규모\s*[:：]?\s*/,"공급규모 : ")}):"",size?.page,"",true),
     field("모집공고일",date("RCRIT_PBLANC_DE"),null,"",false,true),
     field("특별공급 접수",noSpecial?T("특별공급 없음","No special supply"):range("SPSPLY_RCEPT_BGNDE","SPSPLY_RCEPT_ENDDE"),null,"",false,true),
     field("일반공급 1순위 접수",first,null,"",false,true),
     field("일반공급 2순위 접수",date("GNRL_RNK2_CRSPAREA_RCPTDE"),null,"",false,true),
     field("당첨자 발표",date("PRZWNER_PRESNATN_DE"),null,"",false,true),
     field("규제지역",zone,box),
     field("전매제한",rule(r.resale),box,x.resale?"p."+x.resale.page+" "+x.resale.text:""),
     field("거주의무",rule(r.residence),box),
     field("재당첨 제한",rule(r.rewin),box,x.rewin?"p."+x.rewin.page+" "+x.rewin.text:""),
     field("분양가상한제",rule(r.cap),box),
     field("분양가",prices.length?span(prices)+(x.prices.complete?"":T(" (일부 주택형만 확인)"," (some unit types only)")):"",x.prices?.page),
     field("계약금·중도금·잔금",plan&&plan.contract+(plan.middle||0)+plan.balance===100?T("계약금 ","Down payment ")+plan.contract+"%"+(plan.middle?T(" · 중도금 "," · Interim ")+plan.middle+"%":T(" · 중도금 없음"," · No interim payment"))+T(" · 잔금 "," · Balance ")+plan.balance+"%":"",plan?.page),
     field("발코니 확장비",exp.items?.length?span(exp.items.map(v=>v.amount)):exp.included?T("공급금액에 포함","Included in the price"):"",exp.items?.length?exp.items[0].page:exp.included?.page,exp.items?.length?"":exp.included?.text),
     field("중도금 대출",plan&&!plan.middle?T("중도금 없음","No interim payment"):x.loan?.[0]?.text,plan&&!plan.middle?plan.page:x.loan?.[0]?.page,"",Boolean(plan?.middle)),
     field("가점제·추첨제",(g.ratio||[]).map(v=>area(v.area)+T(" 가점 "," score ")+v.score+T("% · 추첨 ","% · lottery ")+v.lottery+"%").join(" / "),g.ratio?.[0]?.page),
     field("1순위 청약통장",g.passbook?T("가입 후 "+g.passbook+"개월 이상","At least "+g.passbook+" months"):"",g.page),
     field("지역우선",g.region?.text?.replace(/^①\s*지역\s*:\s*/,""),g.region?.page,"",true),
     field("입주예정",after(x.movein),x.movein?.page,"",true)
   ].filter(f=>detail||!["모집공고일","특별공급 접수","일반공급 1순위 접수","일반공급 2순위 접수","당첨자 발표"].includes(f.label)); // 직접 올린 PDF에는 청약홈 일정이 없다.
 }
 // 청약홈 공식 정보와 공고문 표가 서로 맞는지 확인한다.
 function noticeChecks(parsed,detail,models){
   try{return window.KREIReport.crossCheck(detail,models,window.KREIReport.extract(parsed,detail,models)).map(c=>({label:c.label,official:c.api,notice:c.doc,page:c.page,matched:c.ok}))}
   catch(error){console.warn("KREI notice cross-check failed",error);return []}
 }

 function groupCells(items){
   const sorted=(items||[]).filter(x=>String(x.text||"").trim()).sort((a,b)=>a.x-b.x);
   const cells=[];let current=null,lastEnd=null;
   sorted.forEach(item=>{
     const x=Number(item.x)||0,width=Math.max(0,Number(item.width)||String(item.text||"").length*4);
     const gap=lastEnd===null?0:x-lastEnd;
     if(!current||gap>18){current={x,text:String(item.text||"").trim()};cells.push(current)}
     else current.text+=" "+String(item.text||"").trim();
     lastEnd=Math.max(lastEnd??x,x+width);
   });
   return cells.map(c=>c.text.replace(/\s+/g," ").trim()).filter(Boolean);
 }

 async function parse(file){
   if(!window.pdfjsLib)throw Error("PDF 분석 모듈을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.");
   const bytes=new Uint8Array(await file.arrayBuffer());
   const pdf=await pdfjsLib.getDocument({data:bytes}).promise;
   const pages=[],pageRows=[];
   for(let n=1;n<=pdf.numPages;n++){
     const page=await pdf.getPage(n),text=await page.getTextContent(),lines=[];
     text.items.forEach(item=>{
       const str=String(item.str||"").trim();if(!str)return;
       const y=Math.round(item.transform?.[5]||0),x=Number(item.transform?.[4])||0;
       let line=lines.find(entry=>Math.abs(entry.y-y)<=2);
       if(!line){line={y,items:[]};lines.push(line)}
       line.items.push({x,width:Number(item.width)||0,text:str});
     });
     lines.sort((a,b)=>b.y-a.y);
     const rendered=lines.map(line=>{
       line.items.sort((a,b)=>a.x-b.x);
       const cells=groupCells(line.items);
       const textLine=line.items.map(item=>item.text).join(" ").replace(/\s+/g," ").trim();
       pageRows.push({page:n,y:line.y,text:textLine,cells});
       return textLine;
     });
     pages.push(rendered.join("\n"));
   }
   return {pages,total:pdf.numPages,pdf,pageRows,ocrPages:[],ocrSkipped:0};
 }

 let tesseractScriptPromise=null;
 async function ensureTesseract(){
   if(window.Tesseract)return window.Tesseract;
   if(!tesseractScriptPromise){
     tesseractScriptPromise=new Promise((resolve,reject)=>{
       const script=document.createElement("script");
       script.src="https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js";
       script.async=true;
       script.onload=()=>window.Tesseract?resolve(window.Tesseract):reject(new Error("OCR 엔진을 불러오지 못했습니다."));
       script.onerror=()=>reject(new Error("OCR 엔진 CDN에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요."));
       document.head.append(script);
     });
   }
   return tesseractScriptPromise;
 }

 async function ocrSparsePages(parsed,onProgress=()=>{}){
   const sparse=parsed.pages.map((text,index)=>({text,index})).filter(item=>String(item.text||"").replace(/\s/g,"").length<35);
   if(!sparse.length)return parsed;
   const limit=70,targets=sparse.slice(0,limit);
   parsed.ocrSkipped=Math.max(0,sparse.length-targets.length);
   if(!parsed.pdf)throw new Error("PDF 페이지 정보를 찾지 못해 OCR을 실행할 수 없습니다.");
   onProgress("스캔 페이지 "+targets.length+"개에서 OCR을 준비하고 있습니다.");
   const Tesseract=await ensureTesseract();
   const worker=await Tesseract.createWorker("kor+eng",1,{logger:message=>{
     if(message.status==="recognizing text"&&message.progress){
       onProgress("OCR 인식 중 "+Math.round(message.progress*100)+"%");
     }
   }});
   try{
     for(let i=0;i<targets.length;i++){
       const target=targets[i],pageNumber=target.index+1;
       onProgress("스캔 PDF OCR 처리 중 · "+pageNumber+"/"+parsed.total+"페이지");
       const page=await parsed.pdf.getPage(pageNumber);
       const base=page.getViewport({scale:1});
       const scale=Math.min(2,1500/Math.max(base.width,base.height));
       const viewport=page.getViewport({scale:Math.max(1.2,scale)});
       const canvas=document.createElement("canvas");
       canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
       const context=canvas.getContext("2d",{willReadFrequently:false});
       await page.render({canvasContext:context,viewport}).promise;
       const result=await worker.recognize(canvas);
       const recognized=String(result?.data?.text||"").trim();
       if(recognized.replace(/\s/g,"").length>8){
         parsed.pages[target.index]=recognized;
         parsed.ocrPages.push(pageNumber);
       }
       canvas.width=0;canvas.height=0;
     }
   }finally{
     await worker.terminate();
   }
   return parsed;
 }

 function extractTableCandidates(parsed){
   const rows=parsed.pageRows||[],heads=/(공급대상|공급금액|주택형별|청약일정|발코니|계약금|중도금|잔금|납부일정|유상옵션|선택품목|분양대금)/;
   const candidates=[],used=new Set();
   rows.forEach((row,index)=>{
     if(!heads.test(row.text)||used.has(index))return;
     const collected=[];
     for(let j=index+1;j<Math.min(rows.length,index+14);j++){
       if(rows[j].page!==row.page)break;
       const next=rows[j],cells=next.cells?.length?next.cells:[next.text];
       const looksTabular=cells.length>=2||/(\d{1,3}(?:,\d{3})+|\d+\s*(?:세대|만원|원|%|㎡|개월|년|일))/u.test(next.text);
       if(looksTabular&&next.text.length<220){
         collected.push({text:next.text,cells});
         used.add(j);
       }else if(collected.length&&collected.length>=3)break;
     }
     if(collected.length)candidates.push({page:row.page,title:row.text,rows:collected.slice(0,12)});
   });

   // OCR-only pages have no PDF text coordinates. Preserve nearby numeric rows as one-cell candidates rather than inventing column boundaries.
   const ocrPages=new Set(parsed.ocrPages||[]);
   ocrPages.forEach(pageNo=>{
     const lines=String(parsed.pages[pageNo-1]||"").split(/\n+/).map(line=>line.replace(/\s+/g," ").trim()).filter(Boolean);
     for(let i=0;i<lines.length;i++){
       if(!heads.test(lines[i]))continue;
       const collected=[];
       for(let j=i+1;j<Math.min(lines.length,i+10);j++){
         if(/(\d{1,3}(?:,\d{3})+|\d+\s*(?:세대|만원|원|%|㎡|개월|년|일))/u.test(lines[j])){
           collected.push({text:lines[j],cells:[lines[j]]});
         } else if(collected.length>=3)break;
       }
       if(collected.length)candidates.push({page:pageNo,title:lines[i]+" · OCR 행 후보",rows:collected.slice(0,8)});
     }
   });
   const unique=new Map();
   candidates.forEach(item=>unique.set(item.page+"|"+item.title,item));
   return [...unique.values()].slice(0,12);
 }
 function render(){document.getElementById("result-title").textContent=report.fields[0].value==="원문에서 자동 추출되지 않음"?"입주자모집공고 분석 결과":report.fields[0].value;document.getElementById("result-meta").textContent=report.fileName+" · "+report.pageCount+"페이지 · 브라우저 내 텍스트 추출";grid.replaceChildren();report.fields.forEach(f=>{const card=document.createElement("div");card.className="field";const label=document.createElement("small"),value=document.createElement("b"),page=document.createElement("em");label.textContent=f.label;value.textContent=f.value;page.textContent=f.pageNumberLabel+(f.sourceType?" · "+f.sourceType:"")+(f.evidence?" · "+f.evidence:"");card.append(label,value,page);grid.append(card)});preview.textContent=report.text.slice(0,6500)||"추출된 텍스트가 없습니다. 스캔형 PDF일 수 있습니다.";result.hidden=false;result.scrollIntoView({behavior:"smooth",block:"start"})}
 input.addEventListener("change",async()=>{const file=input.files&&input.files[0];if(!file)return;if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf")){status.textContent="PDF 파일만 업로드할 수 있습니다.";return}if(file.size>20*1024*1024){status.textContent="파일 크기는 20MB 이하로 제한됩니다.";return}fileName.textContent=file.name;result.hidden=true;progress.hidden=false;status.textContent="PDF 페이지를 읽고 있습니다.";try{const data=await parse(file);if(data.pages.some(page=>String(page||"").replace(/\s/g,"").length<35)){try{await ocrSparsePages(data,message=>{status.textContent=message})}catch(ocrError){status.textContent="일부 페이지 OCR 실패 · 텍스트 기반 추출을 계속합니다."}}const text=data.pages.join("\n");report={service:"KREI 청약 인사이트",reportType:"local-pdf-text-extraction",fileName:file.name,pageCount:data.total,analyzedAt:new Date().toISOString(),fields:noticeFields(data),tables:extractTableCandidates(data),reviewChecks:[],ocrPages:data.ocrPages,text};if(data.pdf?.destroy)data.pdf.destroy();render();useForMatch({parsed:data,fileName:file.name});const found=report.fields.filter(x=>x.value!=="원문에서 자동 추출되지 않음").length;status.textContent="텍스트/OCR 추출 완료 · "+data.total+"페이지 · OCR "+data.ocrPages.length+"페이지 · 항목 후보 "+found+"/"+report.fields.length+"개. 원문 대조가 필요합니다."}catch(e){status.textContent=e.message||"PDF를 분석하지 못했습니다."}finally{progress.hidden=true}});
 download.addEventListener("click",()=>{if(!report)return;const blob=new Blob([JSON.stringify(report,null,2)],{type:"application/json;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="krei-subscription-analysis.json";a.click();URL.revokeObjectURL(url)});
 const zone=document.getElementById("drop-zone");["dragenter","dragover"].forEach(t=>zone.addEventListener(t,e=>{e.preventDefault();zone.style.borderColor="#b3925c"}));["dragleave","drop"].forEach(t=>zone.addEventListener(t,e=>{e.preventDefault();zone.style.borderColor=""}));zone.addEventListener("drop",e=>{const f=e.dataTransfer.files[0];if(!f)return;const dt=new DataTransfer();dt.items.add(f);input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}))});

 // Official Korea Real Estate Board Applyhome APT notice API (server-side key proxy)
 const noticeList=document.getElementById("notice-list"),noticeStatus=document.getElementById("notice-status");
 const loadNotices=document.getElementById("load-notices"),noticePrev=document.getElementById("notice-prev"),noticeNext=document.getElementById("notice-next");
 const noticeSearch=document.getElementById("notice-search"),noticeSearchStatus=document.getElementById("notice-search-status");
 let noticePage=1,noticeTotalPages=1,currentNoticeRows=[],noticeRequest=0,noticeSearchTimer=0;
 const noticeSearchTerm=()=>safe(noticeSearch?.value).slice(0,50);
 const safe=(v)=>String(v??"").trim();
 const regionEnglishNames={"서울":"Seoul","경기":"Gyeonggi-do","인천":"Incheon","부산":"Busan","대구":"Daegu","광주":"Gwangju","대전":"Daejeon","울산":"Ulsan","세종":"Sejong","강원":"Gangwon State","충북":"North Chungcheong","충남":"South Chungcheong","전북":"North Jeolla","전남":"South Jeolla","경북":"North Gyeongsang","경남":"South Gyeongsang","제주":"Jeju"};
 const regionDisplay=(value)=>document.documentElement.lang==="en"?(regionEnglishNames[value]||value):value;
 function formatDate(v){const s=safe(v);if(/^\d{8}$/.test(s))return s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8);return s||"미제공"}
 function renderNotices(payload,term){
   const rows=Array.isArray(payload?.data)?payload.data:(Array.isArray(payload?.response?.body?.items?.item)?payload.response.body.items.item:[]);
   const english=document.documentElement.lang==="en",count=value=>Number(value||0).toLocaleString(english?"en-US":"ko-KR");
   const total=Number(payload?.matchCount??payload?.totalCount??0);
   noticeList.replaceChildren();
   currentNoticeRows=rows;
   if(!rows.length){const empty=document.createElement("div");empty.className="notice-empty";empty.textContent=term
     ?(english?"No apartment names match “"+term+"”. Try a shorter name, or change the period or region.":"‘"+term+"’와 일치하는 단지가 없습니다. 이름을 더 짧게 입력하거나 조회 기간·지역을 바꿔 보세요.")
     :"조회된 공고가 없습니다. 조회 기간이나 지역을 바꿔 다시 검색해 주세요.";noticeList.append(empty)}
   if(noticeSearchStatus)noticeSearchStatus.textContent=term
     ?(english?count(total)+" found · searched all "+count(payload?.searchedCount)+" notices":count(total)+"건 검색됨 · 전체 공고 "+count(payload?.searchedCount)+"건에서 단지명 검색")
     :(english?"Enter a name to search all notices, not only this page.":"단지명을 입력하면 전체 공고에서 찾습니다.");
   rows.forEach((item,index)=>{
     const card=document.createElement("article");card.className="notice-item";
     const title=document.createElement("h3");title.textContent=safe(item.HOUSE_NM)||"단지명 미제공";
     const date=document.createElement("div");date.className="notice-date";date.textContent="모집공고일 "+formatDate(item.RCRIT_PBLANC_DE);
     const address=document.createElement("p");address.textContent="공급위치: "+(safe(item.HSSPLY_ADRES)||"미제공");
     const amount=document.createElement("p");amount.textContent="총 공급규모: "+(safe(item.TOT_SUPLY_HSHLDCO)||"미제공")+"세대";
     const schedule=document.createElement("p");schedule.textContent="청약접수: "+formatDate(item.SPSPLY_RCEPT_BGNDE||item.SUBSCRPT_RCEPT_BGNDE||item.RCEPT_BGNDE)+" ~ "+formatDate(item.GNRL_RCEPT_ENDDE||item.SUBSCRPT_RCEPT_ENDDE||item.RCEPT_ENDDE);
     const type=document.createElement("p");type.textContent="주택구분: "+(safe(item.HOUSE_SECD_NM)||"APT");
     const detail=document.createElement("button");detail.type="button";detail.className="button notice-detail-button";detail.textContent="조회 · 분석 →";detail.dataset.noticeIndex=String(index);
     card.append(date,title,address,amount,schedule,type,detail);noticeList.append(card);
   });
   const size=Number(payload?.perPage??20);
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
 // PDF 분석 상세는 길어서 공고 상세가 아니라 페이지 맨 아래에 모은다.
 const analysisDetail=document.createElement("section");
 analysisDetail.id="pdf-analysis-detail";analysisDetail.className="section divider pdf-analysis-detail";analysisDetail.hidden=true;
 document.querySelector("main").append(analysisDetail);
 async function openNoticeDetail(item){
   analysisDetail.hidden=true;analysisDetail.replaceChildren();
   detailHost.hidden=false;detailHost.replaceChildren();
   detailHost.scrollIntoView({behavior:"smooth",block:"start"});
   const loading=document.createElement("p");loading.className="api-status";
   loading.textContent="청약홈 공고정보를 불러와 1차 분석을 준비하고 있습니다.";detailHost.append(loading);
   try{
     const houseManageNo=safe(item.HOUSE_MANAGE_NO),pblancNo=safe(item.PBLANC_NO);
     if(!houseManageNo||!pblancNo)throw new Error("공고 식별정보가 없어 상세 조회를 진행할 수 없습니다.");
     const response=await fetch("/api/notice-detail?"+new URLSearchParams({houseManageNo,pblancNo}),{headers:{Accept:"application/json"}});
     const payload=await response.json();if(!response.ok)throw new Error(payload.message||"상세정보 조회 실패");
     const d=payload.detail||item,models=Array.isArray(payload.models)?payload.models:[];
     detailHost.replaceChildren();

     const officialUrl="https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do?"+new URLSearchParams({houseManageNo,pblancNo}).toString();
     const top=document.createElement("div");top.className="detail-top";
     const eyebrow=document.createElement("p");eyebrow.className="eyebrow";eyebrow.textContent="KREI · SUBSCRIPTION NOTICE ANALYSIS";
     const title=document.createElement("h2");title.textContent=value(d,"HOUSE_NM");
     const sub=document.createElement("p");sub.textContent=value(d,"HSSPLY_ADRES")+" · 모집공고일 "+formatDate(d.RCRIT_PBLANC_DE);
     const close=document.createElement("button");close.className="button secondary";close.textContent="목록으로 돌아가기";close.onclick=()=>{detailHost.hidden=true;analysisDetail.hidden=true};
     top.append(eyebrow,title,sub,close);detailHost.append(top);

     // First screen: quick summary from official API, before the detailed tables.
     const priceValues=models.map(m=>Number(String(m.LTTOT_TOP_AMOUNT??"").replace(/,/g,""))).filter(n=>Number.isFinite(n)&&n>0);
     const priceText=priceValues.length
       ? (Math.min(...priceValues)===Math.max(...priceValues)
          ? Math.max(...priceValues).toLocaleString("ko-KR")+"만원"
          : Math.min(...priceValues).toLocaleString("ko-KR")+" ~ "+Math.max(...priceValues).toLocaleString("ko-KR")+"만원")
       : "공고문 원문 확인 필요";
     const quick=document.createElement("div");quick.className="detail-section quick-summary";
     const quickTitle=document.createElement("h3");quickTitle.textContent="1. 청약 핵심정보 1차 요약";
     const quickGrid=document.createElement("div");quickGrid.className="detail-facts";
     [
       ["총 공급세대",value(d,"TOT_SUPLY_HSHLDCO")+(d.TOT_SUPLY_HSHLDCO?"세대":"")],
       ["주택형 수",models.length?models.length+"개":"API 미제공"],
       ["주택형별 최고분양가 범위",priceText],
       ["특별공급 접수",dateRange(d.SPSPLY_RCEPT_BGNDE,d.SPSPLY_RCEPT_ENDDE)],
       ["일반공급 접수",dateRange(d.GNRL_RCEPT_BGNDE||d.RCEPT_BGNDE,d.GNRL_RCEPT_ENDDE||d.RCEPT_ENDDE)],
       ["당첨자 발표",formatDate(d.PRZWNER_PRESNATN_DE)],
       ["입주 예정월",formatDate(d.MVN_PREARNGE_YM)],
       ["분양가상한제",flagValue(d,"PARCPRC_ULS_AT")],
       ["투기과열지구",flagValue(d,"SPECLT_RDN_EARTH_AT")]
     ].forEach(([label,text])=>quickGrid.append(fact(label,text)));
     quick.append(quickTitle,quickGrid);
     const firstNote=document.createElement("p");firstNote.className="detail-note";
     firstNote.textContent="위 내용은 한국부동산원 청약홈 공개 API를 이용한 1차 요약입니다. 전매제한·거주의무·계약금·중도금·잔금·발코니 확장비 등은 입주자모집공고 PDF 원문을 확인한 뒤 보완해야 합니다.";
     quick.append(firstNote);detailHost.append(quick);

     // Automatic Applyhome attachment retrieval, with a local-upload fallback.
     const actions=document.createElement("section");actions.className="report-actions";
     const actionHead=document.createElement("div");actionHead.className="report-actions-heading";
     const actionTitle=document.createElement("h3");actionTitle.textContent="원문 PDF 자동 확보 및 분석";
     const actionCaption=document.createElement("p");actionCaption.textContent="청약홈 공고 상세 화면에서 모집공고문 첨부파일을 찾아 자동으로 가져옵니다.";
     actionHead.append(actionTitle,actionCaption);
     const actionGrid=document.createElement("div");actionGrid.className="report-action-grid";

     const sourceCard=document.createElement("div");sourceCard.className="report-action-card";
     const sourceHeading=document.createElement("b");sourceHeading.textContent="① 청약홈 원문 PDF 자동 분석";
     const sourceDesc=document.createElement("p");sourceDesc.textContent="공고별 첨부파일 링크를 자동으로 찾아 PDF를 가져온 뒤 바로 분석합니다. 원문은 브라우저에서 처리하며 서버에 저장하지 않습니다.";
     const autoButton=document.createElement("button");autoButton.type="button";autoButton.className="button";autoButton.textContent="원문 PDF 자동 가져와 분석하기";
     const sourceDownload=document.createElement("a");sourceDownload.className="button secondary";sourceDownload.textContent="원문 PDF 저장 ↓";sourceDownload.hidden=true;sourceDownload.style.marginTop="8px";
     const sourceLink=document.createElement("a");sourceLink.className="button secondary";sourceLink.href=officialUrl;sourceLink.target="_blank";sourceLink.rel="noopener noreferrer";sourceLink.textContent="청약홈 상세 페이지 열기 ↗";sourceLink.style.marginTop="8px";
     sourceCard.append(sourceHeading,sourceDesc,autoButton,sourceDownload,sourceLink);

     const attachCard=document.createElement("div");attachCard.className="report-action-card";
     const attachHeading=document.createElement("b");attachHeading.textContent="② PDF 직접 첨부";
     const attachDesc=document.createElement("p");attachDesc.textContent="자동 확보가 안 되는 공고나 정정공고는 청약홈에서 받은 PDF를 직접 첨부할 수 있습니다.";
     const pdfLabel=document.createElement("label");pdfLabel.className="button";pdfLabel.textContent="PDF 첨부하고 분석하기";
     const pdfInput=document.createElement("input");pdfInput.type="file";pdfInput.accept="application/pdf,.pdf";pdfInput.className="source-pdf-input";
     pdfLabel.append(pdfInput);
     attachCard.append(attachHeading,attachDesc,pdfLabel);

     const reportCard=document.createElement("div");reportCard.className="report-action-card";
     const reportHeading=document.createElement("b");reportHeading.textContent="③ 분석 결과 다운로드·AI 검토";
     const reportDesc=document.createElement("p");reportDesc.textContent="공고문 원문에서 확인한 공급·일정·분양가·자격·규제를 쪽 번호와 함께 A4 리포트로 정리합니다. 원문을 아직 분석하지 않았다면 먼저 자동으로 분석합니다.";
     const printButton=document.createElement("button");printButton.type="button";printButton.className="button";printButton.textContent="KREI 분석 리포트 PDF 저장";
     printButton.addEventListener("click",async()=>{
       printButton.disabled=true;printButton.textContent="리포트를 만드는 중…";
       try{
         if(!latestParsed)await analyzeSourcePdf();
         await window.KREIReport.open({detail:d,models,parsed:latestParsed?.parsed||null,fileName:latestParsed?.fileName||""});
       }catch(err){
         window.KREIReport?.close();
         pdfStatus.textContent="리포트를 만들지 못했습니다. "+(err.message||"잠시 후 다시 시도해주세요.");
       }finally{
         printButton.disabled=false;printButton.textContent="KREI 분석 리포트 PDF 저장";
       }
     });
     const aiReviewButton=document.createElement("button");aiReviewButton.type="button";aiReviewButton.className="button secondary";aiReviewButton.textContent="AI 문맥검토 실행";aiReviewButton.hidden=true;aiReviewButton.disabled=true;
     const aiAvailability=document.createElement("small");aiAvailability.className="ai-availability";aiAvailability.textContent="AI 문맥검토는 별도 서버 설정 후 활성화되며, 실행 시 추출 텍스트가 외부 AI API로 전송됩니다.";
     reportCard.append(reportHeading,reportDesc,printButton,aiReviewButton,aiAvailability);
     actionGrid.append(sourceCard,attachCard,reportCard);
     const pdfStatus=document.createElement("p");pdfStatus.className="source-pdf-status";pdfStatus.setAttribute("role","status");
     pdfStatus.textContent="청약홈 공개 첨부파일을 자동으로 확인할 수 있습니다. 자동 확보에 실패하면 PDF를 직접 첨부하세요.";
     actions.append(actionHead,actionGrid,pdfStatus);

     const en=document.documentElement.lang==="en";
     const pdfResults=document.createElement("div");pdfResults.className="detail-facts pdf-extracted-facts";
     const pdfKeyRows=document.createElement("div");pdfKeyRows.className="pdf-key-rows";
     const pdfReview=document.createElement("section");pdfReview.className="pdf-review";
     const aiReviewPanel=document.createElement("section");aiReviewPanel.className="ai-review-panel";
     const analysisTitle=document.createElement("h2");analysisTitle.textContent=en?"Notice PDF Analysis Details":"공고문 PDF 분석 상세";
     const analysisName=document.createElement("p");analysisName.className="pdf-analysis-name";analysisName.textContent=value(d,"HOUSE_NM");
     analysisDetail.replaceChildren(analysisTitle,analysisName,pdfResults,pdfReview,pdfKeyRows,aiReviewPanel);
     const analysisJump=document.createElement("button");analysisJump.type="button";analysisJump.className="button secondary pdf-analysis-jump";analysisJump.hidden=true;
     analysisJump.textContent=en?"View analysis details at the bottom ↓":"분석 상세 보기 (페이지 맨 아래) ↓";
     analysisJump.addEventListener("click",()=>analysisDetail.scrollIntoView({behavior:"smooth",block:"start"}));
     actions.append(analysisJump);
     let aiEnabled=false,currentAiPages=[],currentAnalysisData=null,latestParsed=null,jsonDownloadUrl=null;

     fetch("/api/notice-ai-review?status=1",{headers:{Accept:"application/json"}})
       .then(response=>response.ok?response.json():null)
       .then(payload=>{
         aiEnabled=Boolean(payload?.enabled);
         aiReviewButton.hidden=!aiEnabled;
         aiReviewButton.disabled=!aiEnabled;
         aiAvailability.textContent=aiEnabled
           ? "AI 모델 "+(payload.model||"설정 모델")+" · 실행 시 추출 텍스트가 외부 AI API로 전송됩니다."
           : "AI 문맥검토는 서버 API 키와 활성화 설정 후 사용 가능합니다. 기본 OCR·교차확인은 현재도 이용할 수 있습니다.";
       }).catch(()=>{
         aiAvailability.textContent="AI 서버 상태를 확인할 수 없습니다. 기본 OCR·교차확인은 계속 이용할 수 있습니다.";
       });

     function refreshJsonDownload(){
       if(!currentAnalysisData)return;
       if(jsonDownloadUrl)URL.revokeObjectURL(jsonDownloadUrl);
       const blob=new Blob([JSON.stringify(currentAnalysisData,null,2)],{type:"application/json;charset=utf-8"});
       jsonDownloadUrl=URL.createObjectURL(blob);
       let button=actions.querySelector(".analysis-json-download");
       if(!button){
         button=document.createElement("a");button.className="button secondary analysis-json-download";
         button.textContent="분석 데이터 JSON 저장 ↓";button.style.marginTop="10px";
         reportCard.append(button);
       }
       button.href=jsonDownloadUrl;
       button.download="krei-"+String(currentAnalysisData.fileName||"notice").replace(/[^\\w가-힣.-]/g,"_")+".json";
     }

     function renderAiAudit(data,meta){
       aiReviewPanel.replaceChildren();
       const heading=document.createElement("h3");heading.textContent="AI 문맥검토 결과";
       const sub=document.createElement("p");sub.className="ai-review-meta";
       sub.textContent=(meta?.model||"AI")+" · "+(meta?.sourceTruncated?"앞부분 일부를 기준으로 검토":"추출된 문서 텍스트 기준 검토");
       const overview=document.createElement("p");overview.className="ai-overview";overview.textContent=data.overview||"요약을 생성하지 못했습니다.";
       aiReviewPanel.append(heading,sub,overview);
       const findings=data.findings||[];
       if(findings.length){
         const fh=document.createElement("h4");fh.textContent="핵심 발견사항";aiReviewPanel.append(fh);
         const list=document.createElement("div");list.className="ai-findings";
         const categoryNames={supply:"공급",schedule:"일정",eligibility:"자격",price:"분양가",payment:"납부·대출",restrictions:"규제",options:"옵션",other:"기타"};
         findings.forEach(item=>{
           const card=document.createElement("article");card.className="ai-finding";
           const top=document.createElement("div");top.className="ai-finding-top";
           const title=document.createElement("b");title.textContent=item.title||categoryNames[item.category]||"검토 항목";
           const priority=document.createElement("span");priority.className="ai-priority "+(item.priority||"medium");priority.textContent=(item.priority==="high"?"중요":item.priority==="low"?"참고":"확인");
           top.append(title,priority);
           const body=document.createElement("p");body.textContent=item.finding||"";
           const evidence=document.createElement("blockquote");evidence.textContent=(item.page>0?"["+item.page+"페이지] ":"")+(item.evidence||"원문 인용 없음");
           const category=document.createElement("small");category.textContent=categoryNames[item.category]||"기타";
           card.append(top,category,body,evidence);list.append(card);
         });
         aiReviewPanel.append(list);
       }
       const checks=data.checks||[];
       if(checks.length){
         const ch=document.createElement("h4");ch.textContent="항목별 확인 상태";aiReviewPanel.append(ch);
         const list=document.createElement("div");list.className="ai-checks";
         checks.forEach(item=>{
           const row=document.createElement("div");row.className="ai-check-row";
           const topic=document.createElement("b");topic.textContent=item.topic||"검토 항목";
           const state=document.createElement("span");state.textContent=item.status==="identified"?"근거 발견":item.status==="not_found"?"문서에서 미발견":"추가 확인";state.className=item.status||"unclear";
           const evidence=document.createElement("p");evidence.className="source-evidence";evidence.textContent=(item.page>0?"["+item.page+"페이지] ":"")+(item.evidence||"근거 문구 없음");
           row.append(topic,state,evidence);list.append(row);
         });
         aiReviewPanel.append(list);
       }
       if((data.conflicts||[]).length){
         const ch=document.createElement("h4");ch.textContent="서로 다른 내용 또는 충돌 후보";aiReviewPanel.append(ch);
         data.conflicts.forEach(item=>{
           const row=document.createElement("div");row.className="ai-conflict";
           const title=document.createElement("b");title.textContent=item.topic||"충돌 후보";
           const issue=document.createElement("p");issue.textContent=item.issue||"";
           const a=document.createElement("p");a.className="source-evidence";a.textContent=(item.pageA>0?"["+item.pageA+"페이지] ":"")+(item.evidenceA||"");
           const b=document.createElement("p");b.className="source-evidence";b.textContent=(item.pageB>0?"["+item.pageB+"페이지] ":"")+(item.evidenceB||"");
           row.append(title,issue,a,b);aiReviewPanel.append(row);
         });
       }
       const limits=document.createElement("p");limits.className="ai-limit-note";limits.textContent=data.limitations||"AI 검토는 참고용이며 원문 공고와 공급기관 확인이 우선합니다.";
       aiReviewPanel.append(limits);
       aiReviewPanel.scrollIntoView({behavior:"smooth",block:"start"});
     }

     aiReviewButton.addEventListener("click",async()=>{
       if(!aiEnabled||!currentAiPages.length)return;
       aiReviewButton.disabled=true;aiReviewButton.textContent="AI가 공고 내용을 검토하고 있습니다…";
       aiReviewPanel.replaceChildren();
       const loading=document.createElement("p");loading.className="api-status";loading.textContent="페이지별 원문 텍스트를 바탕으로 일정·자격·금액·제한사항을 교차 검토합니다.";aiReviewPanel.append(loading);
       try{
         const response=await fetch("/api/notice-ai-review",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({pages:currentAiPages,language:document.documentElement.lang==="en"?"en":"ko"})});
         const payload=await response.json();
         if(!response.ok)throw new Error(payload.message||"AI 문맥검토에 실패했습니다.");
         currentAnalysisData.aiAudit=payload.analysis;
         currentAnalysisData.aiModel=payload.model;
         currentAnalysisData.aiReviewedAt=payload.reviewedAt;
         currentAnalysisData.aiSourceTruncated=payload.sourceTruncated;
         renderAiAudit(payload.analysis,payload);refreshJsonDownload();
       }catch(error){
         aiReviewPanel.replaceChildren();
         const message=document.createElement("p");message.className="api-status";message.textContent=error.message||"AI 문맥검토에 실패했습니다.";aiReviewPanel.append(message);
       }finally{
         aiReviewButton.disabled=false;aiReviewButton.textContent="AI 문맥검토 다시 실행";
       }
     });

     async function renderPdfAnalysis(parsed,fileName){
       const initialText=parsed.pages.join("\n");
       const sparsePages=parsed.pages.filter(page=>String(page||"").replace(/\s/g,"").length<35).length;
       if(sparsePages){
         pdfStatus.textContent="검색 가능한 텍스트가 없는 페이지 "+sparsePages+"개를 찾아 OCR을 진행합니다. 첫 실행은 언어 데이터 다운로드로 시간이 걸릴 수 있습니다.";
         try{await ocrSparsePages(parsed,message=>{pdfStatus.textContent=message})}
         catch(error){
           if(initialText.replace(/\s/g,"").length<80)throw new Error("스캔 PDF OCR을 시작하지 못했습니다. "+(error.message||"")+" 원문 PDF를 확인해주세요.");
           pdfStatus.textContent="일부 페이지 OCR 실패 · 기존 PDF 텍스트를 기준으로 분석을 계속합니다.";
         }
       }
       const text=parsed.pages.join("\n");
       if(text.replace(/\s/g,"").length<80)throw new Error("PDF에서 분석 가능한 텍스트를 추출하지 못했습니다. OCR 결과가 부족할 수 있어 원문을 확인해주세요.");
       const fields=noticeFields(parsed,d,models),keyRows=extractKeyRows(parsed.pages);
       const tables=extractTableCandidates(parsed),checks=noticeChecks(parsed,d,models);
       pdfResults.replaceChildren();pdfKeyRows.replaceChildren();pdfReview.replaceChildren();
       const pdfHeading=document.createElement("h3");pdfHeading.className="pdf-result-heading";pdfHeading.textContent="입주자모집공고 PDF 추가 분석 결과";pdfResults.append(pdfHeading);
       fields.forEach(f=>{
         const card=fact(f.label,f.value);if(f.raw)card.querySelector("b").className="source-evidence";
         const source=document.createElement("em");
         source.textContent=f.pageNumberLabel+" · "+f.sourceType;
         card.append(source);
         if(f.evidence){const quote=document.createElement("small");quote.className="source-evidence";quote.textContent=(document.documentElement.lang==="en"?"Original text: ":"원문 근거: ")+f.evidence;card.append(quote)}
         pdfResults.append(card);
       });

       const reviewHeading=document.createElement("h3");reviewHeading.textContent=en?"Applyhome and Notice Cross-Check":"청약홈·공고문 교차확인";pdfReview.append(reviewHeading);
       const reviewGrid=document.createElement("div");reviewGrid.className="review-grid";
       const checkText=v=>!en||/불일치/.test(v)?v:v.replace(/([\d,]+)\s*세대/,"$1 units").replace(/(\d+)개 주택형/,"$1 unit types").replace(/(\d+)개$/,"$1 dates").replace("해당 없음","No").replace("해당","Yes").replace("미적용","Not applied").replace("적용","Applied");
       const checkLabel=v=>!en?v:({"총 공급세대":"Total units","주택형별 일반·특별 세대수":"General and special units by type","주택형별 최고 분양가":"Highest price by unit type","투기과열지구":"Speculation-overheated district","분양가상한제":"Price cap"}[v]||(/날짜/.test(v)?"Application and contract dates":v));
       checks.forEach(check=>{
         const card=document.createElement("div");card.className="review-card";
         const label=document.createElement("b"),state=document.createElement("span"),detailText=document.createElement("p");
         label.textContent=checkLabel(check.label);state.textContent=check.matched?(en?"Matches":"일치"):(en?"Differs · check the notice":"다름 · 원문 확인");state.className=check.matched?"review-found":"review-missing";
         detailText.className="source-evidence";detailText.textContent=(en?"Applyhome ":"청약홈 ")+checkText(check.official)+(en?" · Notice ":" · 공고문 ")+checkText(check.notice)+(check.page?" (p."+check.page+")":"");
         card.append(label,state,detailText);reviewGrid.append(card);
       });
       if(!checks.length){const none=document.createElement("p");none.className="api-status";none.textContent=en?"No items could be compared automatically. Check the notice.":"자동으로 비교할 수 있는 항목을 찾지 못했습니다. 원문을 직접 확인하세요.";reviewGrid.append(none)}
       pdfReview.append(reviewGrid);

       const keyHeading=document.createElement("h4");keyHeading.textContent="주요 조건 원문 행";
       const keyMore=document.createElement("details"),keySummary=document.createElement("summary");keySummary.append(keyHeading);keyMore.append(keySummary);pdfKeyRows.append(keyMore);
       if(keyRows.length){
         keyRows.forEach(row=>{
           const line=document.createElement("div");line.className="pdf-key-row";
           const page=document.createElement("small");page.textContent=row.page+"페이지";
           const lineText=document.createElement("p");lineText.textContent=row.text;
           line.append(page,lineText);keyMore.append(line);
         });
       }else{
         const empty=document.createElement("p");empty.className="api-status";
         empty.textContent="주요 제한·납부조건 관련 문장을 자동 식별하지 못했습니다. 원문을 직접 확인하세요.";
         keyMore.append(empty);
       }

       if(pdfResults.isConnected){analysisDetail.hidden=false;analysisJump.hidden=false}
       pdfStatus.textContent=fileName+" · "+parsed.total+"페이지 · 텍스트 추출 "+(parsed.total-parsed.ocrPages.length)+"페이지 · OCR "+parsed.ocrPages.length+"페이지 · 항목 후보 "+fields.filter(f=>f.value!=="원문에서 자동 추출되지 않음").length+"/"+fields.length+"개";
       if(parsed.ocrSkipped)pdfStatus.textContent+=" · OCR 처리 한도 초과 페이지 "+parsed.ocrSkipped+"개";
       currentAiPages=parsed.pages.slice(0,120);
       currentAnalysisData={service:"KREI 청약 인사이트",reportType:"notice-pdf-analysis",fileName,pageCount:parsed.total,analyzedAt:new Date().toISOString(),fields,reviewChecks:checks,keyRows,tables,ocrPages:parsed.ocrPages,ocrSkipped:parsed.ocrSkipped,text};
       latestParsed={parsed,fileName};
       useForMatch({parsed,fileName,detail:d,models,name:safe(d.HOUSE_NM)});
       refreshJsonDownload();
       if(parsed.pdf?.destroy)parsed.pdf.destroy();
     }

     let acquiredPdfUrl=null;
     const analyzeSourcePdf=async()=>{
       autoButton.disabled=true;autoButton.textContent="청약홈에서 원문 PDF를 찾는 중…";
       pdfStatus.textContent="공고 상세 화면의 첨부파일 정보를 확인하고 있습니다.";
       try{
         const params=new URLSearchParams({houseManageNo,pblancNo,houseNm:safe(d.HOUSE_NM)||safe(item.HOUSE_NM)});
         const response=await fetch("/api/notice-pdf?"+params.toString(),{headers:{Accept:"application/pdf,application/json"}});
         if(!response.ok){
           let message="청약홈 원문 PDF 자동 확보에 실패했습니다.";
           try{const error=await response.json();message=error.message||message}catch{}
           throw new Error(message);
         }
         const blob=await response.blob();
         if((await blob.slice(0,5).text())!=="%PDF-")throw new Error("청약홈에서 받은 파일이 PDF 형식이 아닙니다. 원문 페이지에서 직접 확인해주세요.");
         const fileName=(safe(d.HOUSE_NM)||"청약공고").replace(/[^\w가-힣.-]/g,"_").slice(0,70)+"_모집공고문.pdf";
         if(acquiredPdfUrl)URL.revokeObjectURL(acquiredPdfUrl);
         acquiredPdfUrl=URL.createObjectURL(blob);
         sourceDownload.href=acquiredPdfUrl;sourceDownload.download=fileName;sourceDownload.hidden=false;
         pdfStatus.textContent="원문 PDF 확보 완료 · 브라우저에서 페이지별 분석을 진행합니다.";
         const parsed=await parse(blob);
         await renderPdfAnalysis(parsed,fileName,blob);
         pdfStatus.textContent="청약홈 원문 PDF 자동 확보·분석 완료 · "+parsed.total+"페이지. 추출값은 반드시 원문과 대조하세요.";
       }catch(err){
         pdfStatus.textContent=(err.message||"자동 분석에 실패했습니다.")+" 청약홈 상세 페이지에서 직접 다운로드하거나 PDF를 첨부해주세요.";
       }finally{
         autoButton.disabled=false;autoButton.textContent="원문 PDF 다시 가져와 분석하기";
       }
     };
     autoButton.addEventListener("click",analyzeSourcePdf);

     pdfInput.addEventListener("change",async()=>{
       const file=pdfInput.files&&pdfInput.files[0];if(!file)return;
       if(file.size>20*1024*1024){pdfStatus.textContent="PDF는 20MB 이하 파일만 첨부할 수 있습니다.";return}
       if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf")){pdfStatus.textContent="PDF 파일만 첨부할 수 있습니다.";return}
       pdfStatus.textContent="첨부한 원문 PDF를 읽고 있습니다. 문서 페이지별 텍스트를 추출합니다.";
       try{await renderPdfAnalysis(await parse(file),file.name,file)}
       catch(err){pdfStatus.textContent=err.message||"PDF 분석에 실패했습니다."}
     });

     // Detailed official API sections follow the first-screen summary and actions.
     const basics=document.createElement("div");basics.className="detail-facts";
     [["총 공급세대",value(d,"TOT_SUPLY_HSHLDCO")+(d.TOT_SUPLY_HSHLDCO?"세대":"")],["입주 예정월",formatDate(d.MVN_PREARNGE_YM)],["당첨자 발표",formatDate(d.PRZWNER_PRESNATN_DE)],["문의처",value(d,"MDHS_TELNO")],["사업주체",value(d,"BSNS_MBY_NM")],["시공사",value(d,"CNSTRCT_ENTRPS_NM")]].forEach(x=>basics.append(fact(x[0],x[1])));
     detailHost.append(section("2. 단지 기본정보",basics));

     const dates=document.createElement("div");dates.className="detail-facts";
     [["특별공급",dateRange(d.SPSPLY_RCEPT_BGNDE,d.SPSPLY_RCEPT_ENDDE)],["일반공급",dateRange(d.GNRL_RCEPT_BGNDE||d.RCEPT_BGNDE,d.GNRL_RCEPT_ENDDE||d.RCEPT_ENDDE)],["계약기간",dateRange(d.CNTRCT_CNCLS_BGNDE,d.CNTRCT_CNCLS_ENDDE)]].forEach(x=>dates.append(fact(x[0],x[1])));
     detailHost.append(section("3. 청약 및 계약 일정",dates));

     const rulesGrid=document.createElement("div");rulesGrid.className="detail-facts";
     [["주택구분",value(d,"HOUSE_SECD_NM")],["분양구분",value(d,"RENT_SECD_NM")],["공급지역",regionDisplay(value(d,"SUBSCRPT_AREA_CODE_NM"))],["투기과열지구",flagValue(d,"SPECLT_RDN_EARTH_AT")],["분양가상한제",flagValue(d,"PARCPRC_ULS_AT")],["조정대상지역",areaFlagValue(d,"MDAT_TRGET_AREA_SECD")],["공공주택지구",value(d,"PUBLIC_HOUSE_EARTH_AT")],["대규모 택지개발지구",value(d,"LRSCL_BLDLND_AT")],["수도권 내 민영 공공주택지구",value(d,"NPLN_PRVOPR_PUBLIC_HOUSE_AT")],["정비사업 여부",value(d,"IMPRMN_BSNS_AT")],["전매제한·거주의무·재당첨제한","입주자모집공고 PDF 원문 확인 필요"]].forEach(x=>rulesGrid.append(fact(x[0],x[1])));
     detailHost.append(section("4. 청약 규제 및 자격 확인",rulesGrid));

     const rankRange=(a,b)=>!a&&!b?"미제공":(!b||a===b?formatDate(a):dateRange(a,b));
     const rankDates=document.createElement("div");rankDates.className="detail-facts";
     [["1순위 해당지역",rankRange(d.GNRL_RNK1_CRSPAREA_RCPTDE,d.GNRL_RNK1_CRSPAREA_ENDDE)],["1순위 기타지역",rankRange(d.GNRL_RNK1_ETC_AREA_RCPTDE,d.GNRL_RNK1_ETC_AREA_ENDDE)],["1순위 경기지역",rankRange(d.GNRL_RNK1_ETC_GG_RCPTDE,d.GNRL_RNK1_ETC_GG_ENDDE)],["2순위 해당지역",rankRange(d.GNRL_RNK2_CRSPAREA_RCPTDE,d.GNRL_RNK2_CRSPAREA_ENDDE)],["2순위 기타지역",rankRange(d.GNRL_RNK2_ETC_AREA_RCPTDE,d.GNRL_RNK2_ETC_AREA_ENDDE)],["2순위 경기지역",rankRange(d.GNRL_RNK2_ETC_GG_RCPTDE,d.GNRL_RNK2_ETC_GG_ENDDE)]].forEach(x=>rankDates.append(fact(x[0],x[1])));
     detailHost.append(section("5. 일반공급 순위별 접수일",rankDates));

     const modelBody=models.length?modelTable(models):document.createElement("p");
     if(!models.length)modelBody.textContent="주택형별 공급정보가 API에서 제공되지 않았습니다. 공고문 원문을 확인해 주세요.";
     detailHost.append(section("6. 주택형별 공급 및 분양가",modelBody));

     const note=document.createElement("div");note.className="detail-note";
     note.textContent="주택형별 공급금액은 청약홈 API의 최고가 기준입니다. 공급면적 기준 평당가는 참고용 단순 환산값입니다. 발코니 확장비·유상옵션·납부일정·중도금 대출조건 등은 원문 PDF를 기준으로 확인해야 합니다.";
     detailHost.append(note);

     const url=value(d,"HMPG_ADRES");
     if(url!=="공고문 원문 확인 필요"&&/^https:\/\//i.test(url)){
       const a=document.createElement("a");a.className="button";a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="분양 홈페이지 열기 ↗";detailHost.append(a);
     }
     detailHost.append(actions);
     noticeStatus.textContent="1차 공고 분석 완료 · 청약홈 공식 API 데이터 "+(models.length?"및 "+models.length+"개 주택형 정보":"수신");
   }catch(e){
     detailHost.replaceChildren();const msg=document.createElement("p");msg.className="notice-empty";
     msg.textContent=e.message||"공고 상세 분석에 실패했습니다.";detailHost.append(msg);
     noticeStatus.textContent="공고 분석에 실패했습니다.";
   }
 }

 noticeList.addEventListener("click",e=>{const b=e.target.closest(".notice-detail-button");if(!b)return;const item=currentNoticeRows[Number(b.dataset.noticeIndex)];if(item)openNoticeDetail(item)});

 async function fetchNotices(){
   clearTimeout(noticeSearchTimer);
   const request=++noticeRequest,term=noticeSearchTerm();
   loadNotices.disabled=true;noticePrev.disabled=true;noticeNext.disabled=true;noticeStatus.textContent="한국부동산원 청약홈에서 공고를 불러오는 중입니다.";
   if(term&&noticeSearchStatus)noticeSearchStatus.textContent=document.documentElement.lang==="en"?"Searching all notices…":"전체 공고에서 검색하는 중입니다.";
   const params=new URLSearchParams({page:String(noticePage),perPage:term?"100":"20"});
   if(term)params.set("name",term);
   const start=document.getElementById("notice-start").value,end=document.getElementById("notice-end").value,region=document.getElementById("notice-region").value;
   if(start)params.set("startDate",start);if(end)params.set("endDate",end);if(region)params.set("region",region);
   try{const response=await fetch("/api/notices?"+params.toString(),{headers:{Accept:"application/json"}});
     const data=await response.json();if(request!==noticeRequest)return;if(!response.ok)throw new Error(data.message||"공고 조회에 실패했습니다.");
     renderNotices(data,term);noticeStatus.textContent="공식 API 조회 완료 · 데이터 출처: 한국부동산원 청약홈";
   }catch(error){if(request!==noticeRequest)return;noticeList.replaceChildren();const empty=document.createElement("div");empty.className="notice-empty";empty.textContent=error.message;noticeList.append(empty);noticeStatus.textContent="공고를 불러오지 못했습니다.";if(noticeSearchStatus)noticeSearchStatus.textContent=""}
   finally{if(request===noticeRequest)loadNotices.disabled=false}
 }
 const searchNotices=()=>{noticePage=1;fetchNotices()};
 noticeSearch?.addEventListener("input",()=>{clearTimeout(noticeSearchTimer);noticeSearchTimer=setTimeout(searchNotices,500)});
 noticeSearch?.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();searchNotices()}});
 loadNotices.addEventListener("click",()=>{noticePage=1;fetchNotices()});
 noticePrev.addEventListener("click",()=>{if(noticePage>1){noticePage--;fetchNotices()}});
 noticeNext.addEventListener("click",()=>{if(noticePage<noticeTotalPages){noticePage++;fetchNotices()}});


 // Applicant profile checklist and purchase funding calculator (browser-only).
 const byId=id=>document.getElementById(id);
 const profileButton=byId("profile-check");
 if(profileButton){
   profileButton.addEventListener("click",()=>{
     const val=id=>byId(id)?.value??"";
     const home=val("p-home"),region=val("p-region"),residence=Number(val("p-residence")),years=Number(val("p-account-years")),payments=Number(val("p-payments")),household=Number(val("p-household")),marriage=val("p-marriage"),children=Number(val("p-children")),first=val("p-first"),income=Number(val("p-income")),assets=Number(val("p-assets"));
     const checks=[
       ["무주택 요건",home==="none"?"현재 무주택으로 입력됨":home==="past"?"과거 주택 보유 이력 확인 필요":"현재 주택 보유로 입력됨","세대원 전원의 주택 보유 이력과 모집공고일 기준을 확인하세요."],
       ["거주지역·거주기간",region?(document.documentElement.lang==="en"?"Residential area "+regionDisplay(region)+" · Residence period "+residence+" years":region+" 거주 "+residence+"년"):"거주지역 미입력","해당 지역 우선공급 여부와 거주기간 산정 기준을 공고문에서 확인하세요."],
       ["청약통장",years+"년 가입 · "+payments+"회 납입","가입기간, 납입횟수, 예치금 및 지역·면적별 기준은 서로 다르므로 각각 확인하세요."],
       ["세대 구성",household+"명 · 미성년 자녀 "+children+"명","세대주 여부, 세대원 관계, 자녀의 연령·태아 포함 여부 등 공고별 기준을 확인하세요."],
       ["혼인·특별공급 검토",marriage==="married"?"혼인으로 입력됨":marriage==="single"?"미혼으로 입력됨":"기타로 입력됨","신혼부부·생애최초·다자녀 등은 별도 세부 요건과 소득·자산 기준이 적용됩니다."],
       ["생애최초",first==="yes"?"해당한다고 입력됨":first==="no"?"해당하지 않는다고 입력됨":"확인 필요로 입력됨","과거 주택 소유 이력, 세대원 요건, 소득세 납부 등 세부 요건을 공고문에서 확인하세요."],
       ["소득·자산","월 가구소득 "+income.toLocaleString("ko-KR")+"만원 · 자산 "+assets.toLocaleString("ko-KR")+"만원","공급유형별 소득 산정방식, 자산 기준일·평가항목을 확인해야 합니다."]
     ];
     const host=byId("profile-results");host.replaceChildren();
     const summary=document.createElement("p");summary.className="profile-summary";summary.textContent="입력하신 프로필을 정리했습니다. 아래 내용은 청약 자격을 확정하는 판정이 아니라, 모집공고 원문과 대조해야 할 체크리스트입니다.";host.append(summary);
     checks.forEach(([title,status,note])=>{
       const card=document.createElement("article");card.className="profile-check-card";
       const h=document.createElement("b");h.textContent=title;
       const s=document.createElement("span");s.textContent=status;
       const p=document.createElement("p");p.textContent=note;
       card.append(h,s,p);host.append(card);
     });
     const reminder=document.createElement("p");reminder.className="profile-reminder";reminder.textContent="현재 프로필은 이 기기에서 계산할 뿐 저장·전송하지 않습니다. 공고문 원문과 세대원 전체의 이력 확인이 필요합니다.";host.append(reminder);
   });
 }
 const financeButton=byId("finance-calc");
 if(financeButton){
   financeButton.addEventListener("click",()=>{
     const n=id=>Number(byId(id)?.value||0);
     const price=n("f-price"),contract=n("f-contract"),interim=n("f-interim"),balance=n("f-balance"),options=n("f-options"),cash=n("f-cash"),loan=n("f-loan"),rate=n("f-rate"),years=n("f-years");
     const host=byId("finance-results");host.replaceChildren();
     const sum=contract+interim+balance;
     const fmt=value=>Math.round(value).toLocaleString("ko-KR")+"만원";
     const row=(label,value,sub="")=>{const el=document.createElement("div");el.className="finance-result-row";const l=document.createElement("span");l.textContent=label;const v=document.createElement("b");v.textContent=value;el.append(l,v);if(sub){const s=document.createElement("small");s.textContent=sub;el.append(s)}host.append(el)};
     if(price<=0||contract<0||interim<0||balance<0||[contract,interim,balance].some(v=>v>100)||sum>100.01||sum<99.99||options<0||cash<0||loan<0||rate<0||years<=0){
       const error=document.createElement("p");error.className="finance-error";error.textContent="분양대금 비율 합계가 100%인지, 금액·이율·기간이 올바른지 확인해 주세요.";host.append(error);return;
     }
     const total=price+options,contractAmount=price*contract/100,interimAmount=price*interim/100,balanceAmount=price*balance/100,gap=total-cash-loan;
     const monthlyRate=rate/1200,months=years*12;
     const monthly=monthlyRate===0?loan/months:loan*monthlyRate/(1-Math.pow(1+monthlyRate,-months));
     const interest=monthly*months-loan;
     const heading=document.createElement("p");heading.className="profile-summary";heading.textContent="입력한 가정에 따른 분양대금 및 자금 흐름";host.append(heading);
     row("분양가",fmt(price));row("추가비용",fmt(options));row("총 사업비 가정",fmt(total));
     row("계약금 ("+contract+"%)",fmt(contractAmount));row("중도금 ("+interim+"%)",fmt(interimAmount));row("잔금 ("+balance+"%)",fmt(balanceAmount));
     row("자기자금 + 예상대출",fmt(cash+loan));row(gap>0?"추가로 필요한 자금":"계산상 남는 자금",fmt(Math.abs(gap)));
     row("월 원리금 균등상환액",fmt(monthly), "대출 "+fmt(loan)+" · 연 "+rate+"% · "+years+"년 가정");
     row("총 이자 추정",fmt(interest),"거치기간·중도금 이자·변동금리·수수료 제외");
     row("대출 총상환액",fmt(loan+interest),"대출 원금 + 총 이자 추정");
     row("이자 포함 총금액",fmt(total+interest),"분양가 + 추가비용 + 총 이자 추정");host.lastElementChild.classList.add("finance-result-total");
     const note=document.createElement("p");note.className="profile-reminder";note.textContent="주의: 계약금·중도금·잔금은 분양가 기준 단순 배분이며 실제 납부 회차와 일정은 공고문을 따릅니다. 대출액은 사용자가 입력한 가정으로, 규제 한도나 대출 가능액을 산출한 값이 아닙니다. 취득세·등기비·이사비 등 기타 비용은 포함하지 않았습니다.";host.append(note);
   });
 }


 // 민영주택 일반공급 가점 계산 및 PDF 원문 문구 대조.
 const scoreButton=byId("score-calc");
 if(scoreButton){
   const scoreDate=byId("s-date");
   const localToday=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
   scoreDate.value=localToday();
   const dateObj=value=>{if(!value)return null;const parts=value.split("-").map(Number);if(parts.length!==3||parts.some(n=>!n))return null;const d=new Date(parts[0],parts[1]-1,parts[2]);return Number.isNaN(d.getTime())?null:d};
   const monthSpan=(start,end)=>{if(!start||!end||end<start)return -1;let months=(end.getFullYear()-start.getFullYear())*12+(end.getMonth()-start.getMonth());if(end.getDate()<start.getDate())months--;return Math.max(0,months)};
   const yearsOld=(birth,at)=>{let age=at.getFullYear()-birth.getFullYear();if(at.getMonth()<birth.getMonth()||(at.getMonth()===birth.getMonth()&&at.getDate()<birth.getDate()))age--;return age};
   const accountPoints=months=>{if(months<0)return 0;if(months<6)return 1;if(months<12)return 2;if(months>=180)return 17;return Math.min(16,3+Math.floor((months-12)/12))};
   const noHomePoints=months=>months<0?0:months<12?2:months>=180?32:Math.min(30,(Math.floor(months/12)+1)*2);
   const dependentPoints=count=>count<=0?5:count===1?10:count===2?15:count===3?20:count===4?25:count===5?30:35;
   const appendScoreRow=(host,label,value,note)=>{const row=document.createElement("div");row.className="score-row";const title=document.createElement("b"),points=document.createElement("strong"),detail=document.createElement("small");title.textContent=label;points.textContent=value;detail.textContent=note;row.append(title,points,detail);host.append(row)};
   scoreButton.addEventListener("click",()=>{
     const host=byId("score-results"),matchHost=byId("notice-match-results");host.replaceChildren();matchHost.replaceChildren();matchHost.dataset.scored="1";
     const notice=dateObj(byId("s-date").value),birth=dateObj(byId("s-birth").value),marriage=dateObj(byId("s-married").value),account=dateObj(byId("s-account-date").value),spouseAccount=dateObj(byId("s-spouse-account-date").value),freeDate=dateObj(byId("s-free-date").value);
     const history=byId("s-history").value,housefree=byId("s-housefree").value,dependents=Number(byId("s-dependents").value),region=byId("s-region").value,residence=Number(byId("s-residence-years").value||0);
     const applicantNationality=byId("s-nationality")?.value||"";
     if(!applicantNationality){
       const p=document.createElement("p");p.className="profile-reminder";
       p.textContent=document.documentElement.lang==="en"?"Please select the applicant’s nationality before calculating a subscription score.":"청약 가점을 계산하기 전에 신청자의 국적을 선택하시기 바랍니다.";
       host.append(p);return;
     }
     if(applicantNationality==="foreign"){
       const english=document.documentElement.lang==="en";
       const p=document.createElement("p");p.className="profile-reminder";
       p.textContent=english
         ?"This score calculator estimates the Korean 84-point framework for general supply of private-sector housing only. It does not calculate a score for foreign nationals or determine whether a foreign national may apply. Eligibility can depend on immigration or registration status, household circumstances, housing type and the specific recruitment notice. Please confirm directly with the housing provider and the original notice."
         :"본 가점 계산기는 민영주택 일반공급의 국내 84점 가점 체계를 참고한 추정 도구입니다. 외국 국적 신청자의 가점이나 청약 신청 가능 여부를 계산·판정하지 않습니다. 외국인의 신청 가능 여부는 체류·등록 자격, 세대 구성, 주택 유형 및 개별 모집공고에 따라 달라질 수 있으므로 공급기관에 별도로 확인하시기 바랍니다.";
       host.append(p);
       const q=document.createElement("p");q.className="profile-reminder";q.textContent=english?"The PDF comparison feature remains available as a source-text checklist. It is not an official eligibility determination.":"PDF 대조 기능은 원문 문구를 확인하는 체크리스트로 계속 이용할 수 있습니다. 공식적인 청약 자격 판정은 아닙니다.";
       matchHost.append(q);return;
     }
     const errors=[];
     if(!notice||!birth||!account)errors.push("가점 기준일, 생년월일, 본인 청약통장 최초 가입일을 입력하세요.");
     if(notice&&birth&&birth>notice)errors.push("생년월일이 가점 기준일보다 늦습니다.");
     if(notice&&account&&account>notice)errors.push("청약통장 가입일이 가점 기준일보다 늦습니다.");
     if(marriage&&notice&&marriage>notice)errors.push("혼인신고일은 가점 기준일 이후일 수 없습니다.");
     if(spouseAccount&&notice&&spouseAccount>notice)errors.push("배우자 청약통장 가입일이 가점 기준일보다 늦습니다.");
     if(history==="yes"&&!freeDate)errors.push("과거 주택 보유 이력이 있다면 신청자 또는 배우자가 최근 무주택자가 된 날을 입력하세요.");
     if(freeDate&&notice&&freeDate>notice)errors.push("무주택 전환일이 가점 기준일보다 늦습니다.");
     if(!Number.isInteger(dependents)||dependents<0||dependents>20)errors.push("부양가족 수는 0~20명 사이 정수로 입력하세요.");
     if(errors.length){const error=document.createElement("p");error.className="finance-error";error.textContent=errors.join(" ");host.append(error);return}
     const age=yearsOld(birth,notice),marriedBefore30=Boolean(marriage&&marriage<new Date(birth.getFullYear()+30,birth.getMonth(),birth.getDate()));
     const unmarriedUnder30=age<30&&!marriage;
     const baseline=marriedBefore30?marriage:new Date(birth.getFullYear()+30,birth.getMonth(),birth.getDate());
     let noHomeStart=baseline;
     if(history==="yes"&&freeDate&&freeDate>noHomeStart)noHomeStart=freeDate;
     let noHomeMonths=monthSpan(noHomeStart,notice);
     const noHomeScore=unmarriedUnder30?0:noHomePoints(noHomeMonths);
     const ownMonths=monthSpan(account,notice),ownAccountScore=accountPoints(ownMonths);
     let spouseMonths=spouseAccount?monthSpan(spouseAccount,notice):-1;
     const spouseWeightedMonths=spouseMonths>=0?Math.floor(spouseMonths/2):-1;
     const spouseExtra=spouseMonths>=0?Math.min(3,accountPoints(spouseWeightedMonths)):0;
     const accountTotal=Math.min(17,ownAccountScore+spouseExtra);
     const familyScore=dependentPoints(dependents);
     const canConfirmHomefree=housefree==="yes"&&history!=="unknown"&&(history!=="yes"||Boolean(freeDate));
     const allScore=canConfirmHomefree?noHomeScore+familyScore+accountTotal:null;
     const summary=document.createElement("p");summary.className="profile-summary";
     summary.textContent=allScore===null?"입력한 부양가족·통장 기준의 부분 점수는 계산했지만, 세대원 전원 무주택 여부 또는 과거 주택 보유 이력을 확인할 수 없어 총점 산출을 보류합니다.":"입력 기준 추정 가점은 "+allScore+"점 / 84점입니다. 실제 청약 전 세대원·가족관계·주택소유 이력을 다시 확인하세요.";
     host.append(summary);
     appendScoreRow(host,"무주택기간",canConfirmHomefree?noHomeScore+" / 32점":"확인 보류",unmarriedUnder30?"모집공고일 현재 만 30세 미만 미혼으로 입력되어 0점 적용":(noHomeMonths<0?"무주택기간 기산일이 기준일보다 늦거나 확인되지 않음":"기산일 "+noHomeStart.toLocaleDateString("ko-KR")+" · "+Math.floor(noHomeMonths/12)+"년 "+(noHomeMonths%12)+"개월"));
     appendScoreRow(host,"부양가족 수",familyScore+" / 35점",dependents+"명 입력 · 본인 제외. 배우자는 법령상 부양가족 요건을 충족하는 경우 포함해 입력");
     appendScoreRow(host,"본인 청약통장",ownAccountScore+"점",Math.floor(ownMonths/12)+"년 "+(ownMonths%12)+"개월 기준");
     if(spouseMonths>=0)appendScoreRow(host,"배우자 통장 추가점수","+"+spouseExtra+"점","배우자 가입기간의 50%를 기준으로 계산 · 최대 3점, 총 가입기간 점수는 최대 17점");
     appendScoreRow(host,"청약통장 가입기간 합계",accountTotal+" / 17점","배우자 통장 추가점수 반영 후 17점 상한 적용");
     if(allScore!==null)appendScoreRow(host,"총 가점",allScore+" / 84점","무주택 32 + 부양가족 35 + 청약통장 17");
     else appendScoreRow(host,"총 가점","계산 보류","세대원 전원 무주택 여부와 과거 주택 보유 이력을 확인해야 합니다.");
     // 분석한 공고문의 조건을 입력값과 비교한다. 입력만으로 판단할 수 없는 항목은 직접 확인으로 남긴다.
     const en=document.documentElement.lang==="en",T=(ko,english)=>en?english:ko;
     const source=matchSource;
     if(!source){
       const empty=document.createElement("p");empty.className="profile-reminder";empty.textContent="가점은 계산했지만 분석된 모집공고 PDF가 없습니다. 청약공고를 선택해 원문 PDF를 분석한 뒤 다시 실행하면 관련 조항의 원문 문구를 대조합니다.";matchHost.append(empty);
     }else{
       let x={};try{x=window.KREIReport?.extract(source.parsed,source.detail||{},source.models||[])||{}}catch(error){console.warn("KREI notice extraction failed",error)}
       const g=x.general||{},specials=x.specials||[],models=source.models||[];
       const find=(pattern,from=1)=>{const pages=source.parsed.pages||[];for(let i=Math.max(0,from-1);i<pages.length;i++){const line=String(pages[i]||"").split(/\n+/).map(v=>v.replace(/\s+/g," ").trim()).find(v=>v.length>5&&pattern.test(v));if(line)return {page:i+1,text:line}}return null};
       const cite=item=>item?"p."+item.page+" "+(item.text.length>220?item.text.slice(0,220)+"…":item.text):"";
       const typeNames={"기관추천":"Institution recommendation","다자녀가구":"Multi-child family","신혼부부":"Newlyweds","노부모부양":"Supporting elderly parents","생애최초":"First-time homebuyer","신생아":"Newborn","청년":"Youth","이전기관":"Relocated institution","기타":"Other"};
       const typeName=v=>en?typeNames[v]||v:v;
       const limit=v=>en?v.replace(/전용면적\s*/g,"").replace(/모든 ?면적/g,"all sizes").replace(/([\d.]+(?:㎡|%))\s*초과\s*~?\s*([\d.]+(?:㎡|%))\s*이하/g,"over $1 to $2").replace(/([\d.]+(?:㎡|%))\s*이하/g,"up to $1").replace(/([\d.]+(?:㎡|%))\s*초과/g,"over $1"):v;
       const wonOf=v=>{const m=String(v).replace(/[,\s]/g,"").match(/^(?:(\d+)억)?(?:(\d+)만)?원$/);return m&&(m[1]||m[2])?Number(m[1]||0)*1e8+Number(m[2]||0)*1e4:null};
       const wonText=v=>en&&wonOf(v)!==null?wonOf(v).toLocaleString("en-US")+" KRW":v;
       const man=v=>en?(v*1e4).toLocaleString("en-US")+" KRW":v.toLocaleString("ko-KR",{maximumFractionDigits:0})+"만원";
       const OK=["ok",T("맞음","Meets")],NO=["no",T("맞지 않음","Does not meet")],CHECK=["check",T("직접 확인","Please check")],INFO=["info",T("참고","Reference")];
       const make=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el};
       const line=(label,state,mine,rule,evidence="")=>({label,state,mine,rule,evidence});
       const count=(rows,key)=>rows.filter(r=>r.state[0]===key).length;
       const tally=rows=>T("맞음 ","Meets ")+count(rows,"ok")+" · "+T("맞지 않음 ","Does not meet ")+count(rows,"no")+" · "+T("직접 확인 ","Check ")+count(rows,"check");
       const drawRow=row=>{
         const el=make("div","match-row"),head=make("div","match-row-head");head.append(make("b","",row.label),make("span","match-"+row.state[0],row.state[1]));el.append(head);
         [[T("내 조건","You"),row.mine],[T("공고 기준","Notice"),row.rule]].forEach(([k,v])=>{if(!v)return;const p=make("p");p.append(make("strong","",k),document.createTextNode(v));el.append(p)});
         if(row.evidence)el.append(make("blockquote","source-evidence",T("원문 근거: ","Original source: ")+row.evidence));
         return el;
       };
       const drawGroup=(title,rows,open)=>{const box=make("details","match-group");box.open=open;const s=make("summary");s.append(make("b","",title),make("small","",tally(rows)));box.append(s,...rows.map(drawRow));return box};

       const iso=String(source.detail?.RCRIT_PBLANC_DE||"").replace(/^(\d{4})[-.]?(\d{2})[-.]?(\d{2}).*$/,"$1-$2-$3"),noticeDay=/^\d{4}-\d{2}-\d{2}$/.test(iso)?iso:"";
       const base=dateObj(noticeDay)||notice,mineDay=byId("s-date").value;
       const head=byId("s-head")?.value||"unknown",won=byId("s-won")?.value||"unknown",depositText=String(byId("s-deposit")?.value||"").trim(),deposit=depositText===""?null:Number(depositText);
       const yn=(value,yes,no)=>value==="yes"?yes:value==="no"?no:T("확인 필요로 입력됨","Entered as needs verification");
       const headText=yn(head,T("세대주","Head of household"),T("세대원(세대주 아님)","Household member, not head"));
       const homes=yn(housefree,T("세대원 전원 무주택","No home owned in the household"),T("세대원 중 주택 보유","A household member owns a home"));
       const months=monthSpan(account,base),spanText=m=>Math.floor(m/12)+T("년 "," years ")+(m%12)+T("개월"," months"),mineBook=spanText(months)+T(" 가입","");

       // ── 일반공급 1순위
       const first=[];
       const FULL={서울:"서울특별시",경기:"경기도",인천:"인천광역시",부산:"부산광역시",대구:"대구광역시",광주:"광주광역시",대전:"대전광역시",울산:"울산광역시",세종:"세종특별자치시",강원:"강원",충북:"충청북도",충남:"충청남도",전북:"전북|전라북도",전남:"전라남도",경북:"경상북도",경남:"경상남도",제주:"제주"};
       const mineArea=(region?regionDisplay(region):T("거주지역 미입력","area not entered"))+" · "+residence+T("년 거주"," years");
       const parts=g.region?g.region.text.split(/→|▶|⇒/):[];
       if(region&&FULL[region]&&parts.length===2){
         const mine=new RegExp(FULL[region]),[local,other]=parts,need=local.match(/(\d+)\s*(년|개월)\s*이상/),needYears=need?Number(need[1])/(need[2]==="년"?1:12):0;
         const wide=/(특별시|광역시|특별자치시|[가-힣]도(?:[\s,)]|$))/.test(local);
         let state=CHECK,rule;
         if(mine.test(local)&&wide){
           if(residence>=needYears){state=OK;rule=T("해당지역 거주자(우선공급) 기준에 맞습니다.","You meet the local-area (priority) residence rule.")}
           else{state=["check",T("기타지역으로 분류","Other-area applicant")];rule=T("해당지역 기준 "+need[0]+"에 못 미쳐 기타지역으로 분류될 수 있습니다.","You are below the local-area residence period, so you may be treated as an other-area applicant.")}
         }else if(mine.test(other)){rule=wide?T("기타지역 거주자에 해당합니다. 해당지역 신청자가 먼저 당첨됩니다.","You are in the other-area group. Local-area applicants are selected first."):T("입력한 시·도는 기타지역에 있습니다. 해당지역은 시·군 단위이므로 거주하는 시·군을 확인하세요.","Your province is in the other-area group. The local area is a specific city or county, so check where you live.");if(wide)state=["ok",T("기타지역 해당","Other-area applicant")]}
         else rule=T("공고의 지역 문구에서 입력한 거주지역을 찾지 못했습니다. 신청 가능한 지역인지 확인하세요.","Your area was not found in the notice's area rule. Check whether you may apply.");
         first.push(line(T("지역·거주기간","Area and residence period"),state,mineArea,rule,cite(g.region)));
       }else first.push(line(T("지역·거주기간","Area and residence period"),CHECK,mineArea,T("원문의 거주지역 조건과 비교하세요.","Compare with the area rule in the notice."),cite(g.region||g.who||x.where||find(/(해당지역|기타지역|거주기간|계속하여.*거주)/))));

       const bookLine=g.passbook?find(new RegExp("가입하여\\s*"+g.passbook+"\\s*개월"),g.page||1):find(/(가입기간|예치금)/);
       first.push(line(T("청약통장 가입기간","Account period"),g.passbook&&months>=0?(months>=g.passbook?OK:NO):CHECK,mineBook,g.passbook?T("가입 후 "+g.passbook+"개월 이상","At least "+g.passbook+" months"):T("가입기간 기준을 자동으로 찾지 못했습니다.","The required period was not found automatically."),cite(bookLine)));

       let depositState=CHECK;
       const depositMine=deposit===null?T("예치금 미입력","deposit not entered"):T("예치금 ","deposit ")+man(deposit);
       const column=["서울","부산"].includes(region)?"a":["인천","대구","대전","울산"].includes(region)?"b":region&&FULL[region]&&!["세종","광주","전남"].includes(region)?"c":"";
       if(g.deposit?.length){
         const tiers=column?g.deposit.map(v=>({max:/모든/.test(v.area)?Infinity:Number(v.area.match(/(\d+)\s*㎡/)?.[1]),amount:Number(v[column].replace(/[^\d]/g,""))})):[];
         const sizes=(x.supply?.length?x.supply.map(v=>v.exclusive??parseFloat(v.code)):models.map(m=>parseFloat(m.HOUSE_TY))).filter(Number.isFinite);
         let state=CHECK,mineText=deposit===null?T("예치금 미입력","Deposit not entered"):man(deposit),rule=column?g.deposit.map(v=>limit(v.area)+" "+wonText(v[column])).join(" · "):T("거주지역에 맞는 금액을 표에서 확인하세요.","Check the amount for your area in the table.");
         if(column&&deposit!==null&&sizes.length&&tiers.every(t=>t.max&&t.amount)){
           const can=size=>deposit>=tiers.find(t=>size<=t.max).amount,okSizes=sizes.filter(can);
           state=okSizes.length===sizes.length?OK:okSizes.length?["check",T("일부 면적만 가능","Some sizes only")]:NO;
           rule+="\n"+(okSizes.length===sizes.length?T("이 공고의 모든 주택형에 필요한 금액을 채웠습니다.","Enough for every unit size in this notice."):okSizes.length?T("전용 "+Math.max(...okSizes).toFixed(2)+"㎡ 이하 주택형만 신청 금액을 채웠습니다.","Enough only for units up to "+Math.max(...okSizes).toFixed(2)+"㎡."):T("가장 작은 주택형에도 "+man(tiers.find(t=>Math.min(...sizes)<=t.max).amount)+"이 필요합니다.","The smallest unit needs "+man(tiers.find(t=>Math.min(...sizes)<=t.max).amount)+"."));
         }
         depositState=state;
         first.push(line(T("청약통장 예치금","Account deposit"),state,mineText,rule,"p."+g.deposit[0].page+T(" 예치금액 표"," deposit table")));
       }
       const limits=g.limits||[],limitRef=v=>"p."+g.limitsPage+" "+v;
       if(limits.length)limits.forEach(v=>{
         const past=v.match(/과거\s*(\d+)\s*년/);
         if(/2주택/.test(v))first.push(line(T("세대 주택 수","Homes in the household"),housefree==="yes"?OK:CHECK,homes,T("2주택 이상 소유한 세대가 아닐 것","The household must not own two or more homes"),limitRef(v)));
         else if(past)first.push(line(T("과거 당첨 이력","Past wins"),past[1]!=="5"||won==="unknown"?CHECK:won==="no"?OK:NO,yn(won,T("과거 5년 이내 당첨 있음","A win in the past 5 years"),T("과거 5년 이내 당첨 없음","No win in the past 5 years")),T("과거 "+past[1]+"년 이내 당첨된 세대가 아닐 것","No household win in the past "+past[1]+" years"),limitRef(v)));
         else if(/세대주/.test(v))first.push(line(T("세대주 여부","Head of household"),head==="yes"?OK:head==="no"?NO:CHECK,headText,T("세대주일 것","Must be the head of household"),limitRef(v)));
         else first.push(en?line("Other first-priority limit",CHECK,"","Read the original condition below.",limitRef(v)):line("그 밖의 1순위 제한",CHECK,"",v,"p."+g.limitsPage));
       });else first.push(line(T("세대주·주택 수·당첨 이력","Household head, homes and past wins"),CHECK,headText+" · "+homes,T("공고문에서 1순위 제한 목록을 자동으로 찾지 못했습니다. 제한이 없다는 뜻은 아니므로 원문을 확인하세요.","No list of first-priority limits was found automatically. This does not mean there are none, so check the notice."),cite(g.who)));
       if(g.ratio?.length)first.push(line(T("가점제·추첨제 비율","Score and lottery ratio"),INFO,allScore===null?T("가점 계산 보류","Score withheld"):T("추정 가점 "+allScore+"점","Estimated score "+allScore),g.ratio.map(v=>limit(v.area)+T(" 가점 "," score ")+v.score+T("% · 추첨 ","% · lottery ")+v.lottery+"%").join("\n"),"p."+g.ratio[0].page+T(" 적용비율 표"," ratio table")));

       // ── 공고문의 가구원 수별 소득표(3인 이하~8인). 여섯 금액이 모두 있고 순서대로 커지는 행만 쓴다.
       const incomeTables=new Map();
       (()=>{
         const rows=source.parsed.pageRows||[];
         rows.forEach((r,i)=>{
           if(!/3\s*인\s*이하.*4\s*인.*5\s*인.*6\s*인.*7\s*인.*8\s*인/.test(r.text))return;
           const owner=specials.filter(s=>s.income?.length&&s.page<=r.page).pop();if(!owner||incomeTables.has(owner.name))return;
           const caps={};
           const body=[];for(const k of rows.slice(i+1,i+40)){if(k.page-r.page>1||/3\s*인\s*이하.*4\s*인/.test(k.text))break;body.push(k)}
           body.forEach(k=>{const p=k.text.match(/(\d{2,3})\s*%\s*이하/),a=(k.text.match(/\d{1,3}(?:,\d{3}){2}/g)||[]).map(v=>Number(v.replace(/,/g,"")));if(p&&a.length===6&&a.every((v,n)=>!n||v>a[n-1])&&!caps[p[1]])caps[p[1]]=a});
           const pcts=Object.keys(caps).map(Number).sort((a,b)=>a-b);
           if(pcts.length&&pcts.every(p=>Math.abs(caps[p][0]/p-caps[pcts[0]][0]/pcts[0])<=1))incomeTables.set(owner.name,{page:r.page,caps,pcts});
         });
       })();
       const income=Number(byId("p-income")?.value||0),assets=Number(byId("p-assets")?.value||0),family=Number(byId("p-household")?.value||0),children=Number(byId("p-children")?.value||0),firstHome=byId("p-first")?.value||"unknown";
       const fromProfile=T(" (① 나의 청약 프로필)"," (from My Subscription Profile)");
       const incomeRow=v=>{
         const table=incomeTables.get(v.name),mine=T("월 가구소득 ","Monthly household income ")+man(income)+" · "+T("세대원 "+family+"명",family+" household members")+fromProfile;
         const plain=T("월평균소득 ","average income ")+v.income.map(limit).join(", ");
         if(!table||family<1||family>8||income<=0)return line(T("소득","Income"),CHECK,mine,plain,"p."+v.page);
         const at=Math.max(3,family)-3,hit=table.pcts.find(p=>income*1e4<=table.caps[p][at]),top=table.pcts[table.pcts.length-1],size=at===0?T("3인 이하","up to 3 people"):T((at+3)+"인",(at+3)+" people");
         const list=table.pcts.map(p=>p+"% "+man(Math.floor(table.caps[p][at]/1e4))).join(" · "),dual=v.name==="신혼부부"&&hit&&hit>table.pcts[0];
         const result=!hit?T("입력한 소득은 "+top+"%를 넘습니다. 자산 기준으로 신청할 수 있는지 확인하세요.","Your income is above "+top+"%. Check whether you can apply under the asset rule."):T("입력한 소득은 "+hit+"% 이하 구간입니다.","Your income is within the "+hit+"% band.")+(dual?T(" 맞벌이 여부에 따라 적용 기준이 다릅니다."," The rule differs for dual-income couples."):"");
         return line(T("소득","Income"),hit&&!dual?["ok",T(hit+"% 이하 구간","Within "+hit+"%")]:CHECK,mine,size+T(" 기준 "," limit ")+list+"\n"+result,"p."+table.page+T(" 소득 기준표"," income table"));
       };
       const groups=specials.map(v=>{
         const rows=[],ref="p."+v.page;
         if(v.home)rows.push(line(T("무주택","No home owned"),housefree==="yes"?OK:housefree==="no"?NO:CHECK,homes,v.home==="무주택세대주"?T("무주택 세대일 것","The household must own no home"):T("무주택세대구성원일 것","Must be a member of a household that owns no home"),ref));
         if(v.home==="무주택세대주")rows.push(line(T("세대주","Head of household"),head==="yes"?OK:head==="no"?NO:CHECK,headText,T("무주택 세대의 세대주일 것","Must be the head of the household"),ref));
         if(v.passbook)rows.push(line(T("청약통장","Subscription account"),months<0||v.passbookMore?.length?CHECK:months<v.passbook||depositState===NO?(v.name==="기관추천"?CHECK:NO):depositState,mineBook+" · "+depositMine,T("가입 "+v.passbook+"개월 이상과 지역·면적별 예치금","At least "+v.passbook+" months and the deposit for your area")+(v.name==="기관추천"?T(" (통장이 필요 없는 추천 대상이 있을 수 있음)"," (some recommended groups may not need an account)"):""),ref));
         const used=new Set(),take=re=>{const k=v.key.find(t=>re.test(t)&&!used.has(t));if(k)used.add(k);return k};
         let k;
         if((k=take(/자녀\s*\d+\s*명 이상/))){const n=Number(k.match(/자녀\s*(\d+)\s*명/)[1]);rows.push(line(T("자녀 수","Children"),children>=n?OK:NO,T("미성년 자녀 "+children+"명",children+" minor children")+fromProfile,T("미성년 자녀 "+n+"명 이상(태아·입양 자녀 포함)","At least "+n+" minor children, including unborn and adopted children"),ref+" "+k))}
         if((k=take(/혼인기간.*\d+\s*년 이내/))){const n=Number(k.match(/(\d+)\s*년 이내/)[1]),m=marriage?monthSpan(marriage,base):-1;rows.push(line(T("혼인기간","Length of marriage"),m<0?CHECK:m<n*12?OK:m===n*12?CHECK:NO,m<0?T("혼인신고일 미입력","Marriage date not entered"):T("혼인 "+spanText(m),"Married for "+spanText(m)),T("혼인신고일부터 "+n+"년 이내","Within "+n+" years of marriage registration"),ref+" "+k))}
         if((k=take(/생애최초로 주택을 구입/)))rows.push(line(T("생애최초","First home"),firstHome==="yes"?OK:firstHome==="no"?NO:CHECK,yn(firstHome,T("생애최초에 해당한다고 입력","Entered as first-time buyer"),T("해당하지 않는다고 입력","Entered as not a first-time buyer"))+fromProfile,T("세대원 모두 주택을 소유한 적이 없을 것","No household member has ever owned a home"),ref+" "+k));
         if(v.income?.length){rows.push(incomeRow(v));take(/소득기준 또는 자산기준/)}
         if(v.asset){const cap=wonOf(v.asset),under=cap!==null&&assets>0&&assets*1e4<=cap;rows.push(line(T("자산(부동산)","Assets (property)"),under?OK:CHECK,T("가구 보유자산 ","Household assets ")+man(assets)+fromProfile,T("소득 기준을 넘을 때 부동산가액 ","If over the income limit: property value ")+wonText(v.asset)+T(" 이하"," or less")+(under?T(". 입력한 전체 자산이 이 금액보다 적습니다.",". Your total assets are below this."):T(". 부동산만 따로 계산해 비교하세요.",". Compare using property value only.")),ref))}
         v.key.filter(t=>!used.has(t)).forEach(t=>rows.push(en?line("Other condition",CHECK,"","Read the original condition below.",ref+" "+t):line("그 밖의 조건",CHECK,"",t,ref)));
         if(v.name==="기관추천")rows.push(line(T("기관 추천","Recommendation"),CHECK,"",T("해당 기관의 추천을 받아야 신청할 수 있습니다.","You need a recommendation from the relevant institution."),ref));
         return {name:v.name,title:typeName(v.name)+(v.units===null?"":" · "+v.units+T("세대"," units"))+" · p."+v.page,rows};
       });

       // ── 화면: 요약 → 기준일 → 1순위 → 특별공급 유형별
       const summaryBox=make("div","match-summary");summaryBox.append(make("b","",T("대조한 공고: ","Compared notice: ")+(source.name||source.fileName)+" · "+source.parsed.total+T("쪽"," pages")));
       const sum=(title,rows)=>{const row=make("div");row.append(make("span","",title));[["ok",T("맞음","Meets")],["no",T("맞지 않음","Does not meet")],["check",T("직접 확인","Check")]].forEach(([key,label])=>{const n=count(rows,key);row.append(make("i",n?"match-"+key:"match-zero",label+" "+n))});summaryBox.append(row)};
       sum(T("일반공급 1순위","General supply, first priority"),first);groups.forEach(v=>sum(T("특별공급 ","Special: ")+typeName(v.name),v.rows));
       matchHost.append(summaryBox);
       if(noticeDay!==mineDay){
         const day=drawRow(line(T("가점 기준일","Score reference date"),noticeDay?["no",T("기준일이 다름","Different date")]:CHECK,mineDay,noticeDay?T("모집공고일 ","Announcement date ")+noticeDay+T(" (청약홈)"," (Applyhome)"):T("첨부한 PDF의 모집공고일을 직접 확인하세요.","Check the announcement date in the attached PDF.")));
         if(noticeDay){const fix=make("button","button secondary",T("모집공고일로 맞추고 다시 계산","Use the announcement date and recalculate"));fix.type="button";fix.addEventListener("click",()=>{byId("s-date").value=noticeDay;scoreButton.click()});day.append(fix)}
         day.classList.add("match-day");matchHost.append(day);
       }
       matchHost.append(drawGroup(T("일반공급 1순위","General supply, first priority"),first,true));
       if(groups.length)groups.forEach(v=>matchHost.append(drawGroup(T("특별공급 ","Special: ")+v.title,v.rows,true)));
       else{const none=models.length&&models.every(m=>!Number(m.SPSPLY_HSHLDCO||0));matchHost.append(make("p","profile-reminder",none?T("이 공고에는 특별공급 물량이 없습니다. (청약홈)","This notice has no special supply units. (Applyhome)"):T("특별공급 유형별 조건을 자동으로 정리하지 못했습니다. 원문을 확인하세요.","Special supply rules were not found automatically. Check the notice.")))}
       matchHost.append(make("p","profile-reminder",T("입력값과 공고문에서 자동으로 찾은 기준을 비교한 참고 결과이며 청약 자격을 확정하지 않습니다. 모든 항목이 '맞음'이어도 공고문의 다른 조건이 있을 수 있으니 표·각주·정정공고를 원문에서 확인하세요.","This compares your inputs with rules found automatically in the notice. It does not confirm eligibility. Other conditions may apply even if every item shows 'Meets', so check tables, footnotes and corrections in the original.")));
     }
     const legal=document.createElement("p");legal.className="profile-reminder";legal.textContent="산식 참고: 주택공급에 관한 규칙 별표 1. 무주택기간은 청약 신청자와 배우자 기준이며, 만 30세 또는 30세 전 혼인신고일을 기산점으로 하되 신청자·배우자가 주택을 소유한 경우 최근 무주택자가 된 날부터 산정합니다. 부양가족은 세대등재, 직계존속 3년·세대주 요건, 30세 이상 직계비속 1년 등 별도 기준이 있으므로 인원만 입력해 자동으로 인정하지 않습니다.";
     host.append(legal);
   });
   byId("s-history").addEventListener("change",()=>{const field=byId("s-free-date");field.disabled=byId("s-history").value!=="yes";if(field.disabled)field.value=""});
   byId("s-free-date").disabled=true;
 }

})();