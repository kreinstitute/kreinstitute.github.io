// KREI 청약 분석 리포트: 입주자모집공고 원문 추출 · 검산 · A4 리포트 생성
// 원칙: 검산을 통과한 숫자만 싣고, 찾지 못한 항목은 추정하지 않고 "공고문 확인 필요"로 표시합니다.
(() => {
 const NEED="공고문 확인 필요";
 const str=v=>String(v??"").trim();
 const esc=v=>str(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const num=v=>{const s=str(v).replace(/,/g,"");return s===""||!Number.isFinite(Number(s))?null:Number(s)};
 const ko=n=>Number(n).toLocaleString("ko-KR",{maximumFractionDigits:4});
 const sum=list=>list.reduce((a,b)=>a+b,0);
 const uniq=list=>[...new Set(list)];

 function tidy(value){
   return str(value).replace(/\s*\|\s*/g," ").replace(/\s+/g," ")
     .replace(/제\s+(\d)/g,"제$1")
     .replace(/(\d)\s+(?=(?:년|월|일|개월|층|세대|만원|억|천만|원|순위|건|인|세|주택|회|단계|대|동|호|차|％|%|㎡|명|점|조|항)(?:[^가-힣]|[가-힣]|$))/g,"$1")
     .replace(/([(「‘“[])\s+/g,"$1").replace(/\s+([)」’”\],.;])/g,"$1").replace(/\s*[·ㆍ･ﾷ․]\s*/g,"·")
     .replace(/(\d)\s*~\s*(\d)/g,"$1~$2").trim();
 }
 function clip(text,limit){
   const t=tidy(text);if(t.length<=limit)return t;
   const cut=t.slice(0,limit),stop=Math.max(cut.lastIndexOf("다. "),cut.lastIndexOf(") "));
   return (stop>limit*.6?cut.slice(0,stop+1).trim():cut.slice(0,cut.lastIndexOf(" ")).trim())+" … (이하 원문)";
 }
 const isoDate=v=>{const m=str(v).match(/^(\d{4})[-.]?(\d{2})[-.]?(\d{2})$/);return m?m[1]+"-"+m[2]+"-"+m[3]:""};
 function datesIn(text){
   const out=[];const re=/(?:(20\d{2})|[’‘'`]\s*(\d{2}))\s*[.\-]\s*(\d{1,2})\s*[.\-]\s*(\d{1,2})(?!\d)/g;let m;
   while((m=re.exec(text)))out.push((m[1]||"20"+m[2])+"-"+m[3].padStart(2,"0")+"-"+m[4].padStart(2,"0"));
   return out;
 }
 const money=text=>(text.match(/\d{1,3}(?:,\d{3})+/g)||[]).map(x=>Number(x.replace(/,/g,"")));

 function rowsOf(parsed){
   const ocr=new Set(parsed?.ocrPages||[]),rows=[];
   (parsed?.pageRows||[]).forEach(r=>{if(!ocr.has(r.page))rows.push({page:r.page,text:str(r.text),cells:r.cells||[r.text]})});
   ocr.forEach(page=>str(parsed.pages?.[page-1]).split(/\n+/).forEach(line=>{const t=line.replace(/\s+/g," ").trim();if(t)rows.push({page,text:t,cells:[t]})}));
   return rows.filter(r=>r.text&&!/^-\s*\d+\s*-$/.test(r.text)).sort((a,b)=>a.page-b.page);
 }
 const SIDE=/^(구분|내용|구분 내용|대상자|당첨자|선정방법|비고|추천기관|청약통장|자격요건|청약통장자격|청약통장 자격요건|요건|공급기준|무주택요건|주의사항)$/;
 const MARK=/^(?:■|▣|•|▪|⋅|⦁|●|○|※|＊|\*{1,2} |- |\(\d+\)|[①-⑳])/;
 function paragraphs(rows){
   const list=[];let current=null;
   rows.forEach(r=>{
     let t=r.text;
     if(SIDE.test(t))return;
     const side=t.match(/^([가-힣\s]{2,12}?)\s*(■|•|▪|※|- )/);
     if(side&&!MARK.test(t))t=t.slice(side[0].length-side[2].length);
     if(MARK.test(t)||!current||r.page-current.last>1){current={page:r.page,last:r.page,text:t};list.push(current)}
     else{current.text+=" "+t;current.last=r.page}
   });
   return list.map(p=>({page:p.page,raw:p.text,text:tidy(p.text.replace(/^(?:■|▣|•|▪|⋅|⦁|●|○|※|＊|\*{1,2}|-)\s*/,""))}));
 }
 const pick=(list,re,not)=>list.find(p=>re.test(p.text)&&!(not&&not.test(p.text)))||null;

 // "■ 공급대상" 표: 총 = 특별 + 일반, 특별 = 유형별 합계가 모두 맞는 행만 사용
 function supplyTable(rows){
   const found=new Map();
   rows.forEach(r=>{
     const t=r.text.split(/[\s|]+/).filter(Boolean),i=t.findIndex(x=>/^\d{2,3}\.\d{2,4}[A-Za-z]{0,2}\d?$/.test(x));
     if(i<0||i>3||!/^\d{1,2}$/.test(t[i-1]||""))return;
     const code=t[i],short=/^\d{2,3}[A-Za-z0-9-]*$/.test(t[i+1]||"")?t[i+1]:"";
     const tail=[];for(let k=t.length-1;k>i&&/^(?:\d{1,3}(?:,\d{3})?|-|–)$/.test(t[k])&&!(k===i+1&&short);k--)tail.unshift(/^[-–]$/.test(t[k])?0:num(t[k]));
     const areas=t.slice(i+1).filter(x=>/^\d+\.\d+$/.test(x)).map(Number);
     if(tail.length<2||areas.length<3||Math.abs(areas[0]+areas[1]-areas[2])>.02)return;
     let special=null,general=null,types=null;
     for(let j=2;j<tail.length-1;j++)if(sum(tail.slice(1,j))===tail[j]&&tail[j]+tail[j+1]===tail[0]){special=tail[j];general=tail[j+1];types=tail.slice(1,j);break}
     if(special===null&&tail[0]===tail[1]){special=0;general=tail[1];types=[]}
     if(special===null||found.has(code))return;
     found.set(code,{code,short:short||code,exclusive:areas[0],supply:areas[2],total:tail[0],special,general,types,page:r.page});
   });
   return [...found.values()];
 }

 // "공급금액" 표: 대지비 + 건축비(+부가세) = 공급금액 = 납부액 합계가 모두 맞는 행만 사용
 function splitPrice(values){
   for(let i=1;i<values.length;i++){
     const rest=values.slice(i+1);
     if(rest.length&&sum(values.slice(0,i))===values[i]&&sum(rest)===values[i])return {price:values[i],pays:rest};
   }
   return null;
 }
 function priceTable(rows,supply){
   const totalUnits=sum(supply.map(s=>s.total));
   const starts=rows.map((r,i)=>/^(?:■|▣|□|●)?\s*공급\s*금액\s*(?:및|표|$)/.test(r.text)&&!/[다요]\s*\.?$/.test(r.text)?i:-1).filter(i=>i>=0);
   for(const start of starts){
     const list=[],head=[];let units=0;
     for(let i=start;i<rows.length&&rows[i].page<=rows[start].page+9;i++){
       const r=rows[i],values=money(r.text).filter(v=>v>=100000),hit=splitPrice(values);
       if(!hit){if(!list.length)head.push(r.text);continue}
       const prefix=r.text.slice(0,r.text.search(/\d{1,3}(?:,\d{3})+/)).replace(/\|/g," ").trim();
       const count=prefix.match(/(?:^|\s)(\d{1,3})(?:\s*세대)?$/);
       const floor=prefix.match(/(\d+(?:\s*[~∼,\-]\s*\d+)*)\s*층(\s*(?:이상|이하))?/),ho=prefix.match(/(\d{3,4})\s*호/);
       list.push({page:r.page,count:count?Number(count[1]):null,floor:floor?floor[1].replace(/\s/g,"")+"층"+(floor[2]?" "+floor[2].trim():""):(ho?ho[1]+"호":""),price:hit.price,pays:hit.pays});
       units+=count?Number(count[1]):0;
       if(totalUnits&&units>=totalUnits)break;
     }
     if(!list.length)continue;
     const complete=totalUnits>0&&units===totalUnits&&list.every(x=>x.count);
     const byType=new Map();
     if(complete){
       let k=0,ok=true;
       for(const s of supply){const mine=[];let c=0;while(k<list.length&&c<s.total){c+=list[k].count;mine.push(list[k++])}if(c!==s.total){ok=false;break}byType.set(s.code,mine)}
       if(!ok)byType.clear();
     }
     return {list,head:head.join(" "),complete,byType,page:list[0].page,lastPage:list[list.length-1].page};
   }
   return null;
 }
 function paymentPlan(prices,text){
   if(!prices)return null;
   const head=prices.head,pct=name=>{const m=head.match(new RegExp(name+"\\s*\\(?\\s*(\\d+(?:\\.\\d+)?)\\s*[%％]"));return m?Number(m[1]):null};
   const contract=pct("계약금"),middle=pct("중도금"),balance=pct("잔금");
   if(contract===null||balance===null||contract+(middle||0)+balance!==100)return null;
   const size=prices.list[0].pays.length;
   if(!prices.list.every(x=>x.pays.length===size))return null;
   const parts=size-1;let first=0;
   for(let k=1;k<=parts&&!first;k++)if(prices.list.every(x=>Math.abs(sum(x.pays.slice(0,k))-x.price*contract/100)<=1))first=k;
   if(!first||!prices.list.every(x=>Math.abs(x.pays[size-1]-x.price*balance/100)<=1))return null;
   const midCount=parts-first,dates=datesIn(head),range=get=>{const v=prices.list.map(get);return [Math.min(...v),Math.max(...v)]};
   if((middle||0)>0!==midCount>0)return null;
   const later=head.match(/(\d+)\s*(일|개월)\s*이내/);
   const steps=[];
   for(let k=0;k<first;k++)steps.push({group:"계약금",name:first>1?"계약금 "+(k+1)+"차":"계약금",amount:range(x=>x.pays[k]),when:k===0?(/계약\s*(?:시|체결\s*시)/.test(head)||/계약일에 계약금을 납부/.test(text)?"계약 시":NEED):(later&&first===2?"계약 후 "+later[1]+later[2]+" 이내":NEED)});
   for(let k=0;k<midCount;k++)steps.push({group:"중도금",name:"중도금 "+(k+1)+"회",amount:range(x=>x.pays[first+k]),pct:middle/midCount,when:dates.length===midCount?dates[k]:NEED});
   steps.push({group:"잔금",name:"잔금",amount:range(x=>x.pays[size-1]),pct:balance,when:/입주\s*지정/.test(head)?"입주지정일":(/입주/.test(head)?"입주 시":NEED)});
   return {contract,middle:middle||0,balance,first,midCount,steps,contractTotal:range(x=>sum(x.pays.slice(0,first))),page:prices.page};
 }

 function pricedRows(rows,from,to){
   const out=[];
   for(let i=from;i<to;i++){
     const v=money(rows[i].text).filter(x=>x>=10000);if(!v.length)continue;
     const ok=v.length===1||sum(v.slice(1))===v[0];if(!ok)continue;
     out.push({page:rows[i].page,label:rows[i].text.slice(0,rows[i].text.search(/\d{1,3}(?:,\d{3})+/)).replace(/\|/g," ").trim(),amount:v[0],verified:v.length>1});
   }
   return out;
 }
 function expansionTable(rows,supply){
   const included=rows.length?paragraphs(rows).find(p=>/공급금액[은에]?.{0,12}발코니 확장.{0,80}포함되어 있습니다/.test(p.text)&&!/포함되어 있지|미포함/.test(p.text)):null;
   const start=rows.findIndex(r=>/발코니\s*확장\s*(?:공사비|공사\s*금액|공사|비용|금액)/.test(r.text)&&/단위/.test(r.text));
   if(start<0)return {included,items:[],page:included?.page||null,end:-1};
   let end=start+1;while(end<rows.length&&end<start+60&&!/^(?:■|※|•|▪|\d+\)\s)/.test(rows[end].text))end++;
   const priced=pricedRows(rows,start,end).filter(x=>x.verified),items=[];
   const norm=v=>str(v).replace(/[㎡\s]/g,"").toUpperCase();
   for(let i=start;i<end;i++){
     let at=null,vals=[];const flush=()=>{if(at&&vals.length>1&&sum(vals.slice(1))===vals[0]&&!items.some(v=>v.code===at.code))items.push({code:at.code,amount:vals[0],page:rows[i].page});vals=[]};
     rows[i].cells.forEach(c=>{const s=supply.find(k=>norm(k.code)===norm(c)||norm(k.short)===norm(c));if(s){if(at&&s.code!==at.code)flush();at=s}else if(at)vals.push(...money(c))});flush();
   }
   supply.filter(s=>!items.some(v=>v.code===s.code)).forEach(s=>{
     const hit=priced.filter(p=>{const labels=p.label.replace(/㎡/g,"").replace(/(\d)\s+(?=[A-Za-z])/g,"$1").split(/[\s,/·]+/);return labels.includes(s.short)||labels.includes(s.code)||/^전\s*(?:타입|주택형|세대)/.test(p.label)});
     if(hit.length===1)items.push({code:s.code,amount:hit[0].amount,page:hit[0].page});
   });
   return {included,items,page:rows[start].page,end};
 }
 function optionList(rows,from){
   const direct=rows.findIndex(r=>/^■.*(?:유상\s*옵션|선택\s*품목).*단위/.test(r.text));
   if(from<0||(direct>=0&&direct<from))from=direct;
   if(from<0)return [];
   const groups=[];let current=null;
   for(let i=from;i<rows.length&&rows[i].page<=rows[from].page+16;i++){
     const t=rows[i].text,h=t.match(/^(?:\d{1,2}\s*\)|\(\d{1,2}\)|[①-⑳])\s*(.{2,60})/);
     if(h&&!money(t).length){current={title:tidy(h[1].split(/[|[]/)[0]).replace(/[_-]?\s*발코니\s*확장\s*시.*$/,"").replace(/\(?단위.*$/,"").trim(),page:rows[i].page,rows:[]};groups.push(current);continue}
     if(/^■.*(?:유상\s*옵션|선택\s*품목).*단위/.test(t)){current={title:tidy(t.replace(/^■\s*/,"").split(/[|(]/)[0]),page:rows[i].page,rows:[]};groups.push(current);continue}
     if(/^(?:■|\d{1,2}\s*\|\s*[가-힣])/.test(t)&&!money(t).length){current=null;continue}
     if(current)current.rows.push(...pricedRows(rows,i,i+1).filter(x=>x.verified&&!/^(?:합\s*)?계(?:\s|\(|$)/.test(x.label)));
   }
   return groups.filter(g=>g.title&&g.rows.length&&!/발코니\s*확장/.test(g.title)).map(g=>({title:g.title,page:g.page,min:Math.min(...g.rows.map(x=>x.amount)),max:Math.max(...g.rows.map(x=>x.amount))}));
 }

 function sliceBetween(rows,startRe,endRe){
   const a=rows.findIndex(r=>startRe.test(r.text));if(a<0)return [];
   const rel=rows.slice(a+1).findIndex(r=>endRe.test(r.text));
   return rows.slice(a,rel<0?rows.length:a+1+rel);
 }
 const SPECIAL=[["기관추천",/기관추천/,"INSTT_RECOMEND_HSHLDCO"],["다자녀가구",/다자녀/,"MNYCH_HSHLDCO"],["신혼부부",/신혼부부/,"NWWDS_HSHLDCO"],["노부모부양",/노부모/,"OLD_PARNTS_SUPORT_HSHLDCO"],["생애최초",/생애최초/,"LFE_FRST_HSHLDCO"],["신생아",/신생아/,"NWBB_HSHLDCO"],["청년",/^청년/,"YGMN_HSHLDCO"],["이전기관",/이전기관/,"TRANSR_INSTT_ENFSN_HSHLDCO"],["기타",/^기타/,"ETC_HSHLDCO"]];
 function specialSections(rows){
   const heads=[];
   rows.forEach((r,i)=>{const m=r.text.match(/^\d\s*-\s*\d\s*\|?\s*(.{2,16}?)\s*특별공급/);if(m)heads.push({i,name:m[1],row:r})});
   const stop=rows.findIndex((r,i)=>heads.length&&i>heads[heads.length-1].i&&/^\d\s*\|?\s*일반공급/.test(r.text));
   return heads.map((h,n)=>{
     const part=rows.slice(h.i,heads[n+1]?.i??(stop>0?stop:h.i+90)),list=paragraphs(part.slice(1));
     const order=pick(list,/당첨자 선정 ?(?:순서|기준) ?:? ?\[? ?①/),orderAt=order?list.indexOf(order):list.length;
     const def=SPECIAL.find(s=>s[1].test(h.name));
     const joined=list.slice(0,orderAt).map(p=>p.text).join("\n");
     const before=list.slice(0,orderAt);let base=before.filter(p=>/^■/.test(p.raw));if(!base.length)base=before.filter(p=>/^[①-⑳]/.test(p.raw)).map(p=>({...p,text:p.text.replace(/^[①-⑳]\s*/,"")}));
     const key=base.filter(p=>!/최초 입주자모집공고일 현재.*(거주|추천)|청약통장 가입기간|제28조 ?제1항|장기복무|^장애인|^중소기업|서울지방|우선순위에 따라|확정대상자|예비대상자|아래 .{0,3}가|운용지침|먼저 해당기관/.test(p.text)).slice(0,4);
     const passbooks=uniq([...part.map(r=>tidy(r.text)).join(" ").matchAll(/청약통장 가입기간이? ?(\d+)개월/g)].map(m=>Number(m[1])));
     const units=h.row.text.match(/:\s*(\d+)\s*세대/);
     const income=uniq((part.map(r=>tidy(r.text)).join(" ").match(/월평균소득의 \d+%\s?(?:초과\s?\d+% 이하|이하|초과)/g)||[]).map(x=>x.replace("월평균소득의 ",""))).slice(0,5);
     const asset=part.map(r=>tidy(r.text)).join(" ").match(/부동산가액 ?([\d억천백,만\s]+원) ?이하/);
     return {name:def?def[0]:tidy(h.name),page:h.row.page,units:units?Number(units[1]):null,home:(joined.match(/무주택세대주|무주택세대구성원/)||[""])[0],passbook:passbooks.length?passbooks[0]:null,passbookMore:passbooks.slice(1),key:[...(/해당 기관의 추천/.test(joined)?["해당 기관의 추천 및 인정서류를 받으신 분"]:[]),...key.map(p=>p.text.replace(/\s*\*+\s*/g," "))],income,asset:asset?tidy(asset[1]).replace(/\s/g,""):"",order:order?order.text.replace(/^당첨자 선정 ?(?:순서|기준)\s*:?\s*/,"").replace(/^\[\s*|\s*\]$/g,""):"",orderPage:order?.page||null};
   });
 }

 function extractNotice(parsed,d,models){
   const rows=rowsOf(parsed),all=paragraphs(rows),x={pages:parsed.total||parsed.pages?.length||0,ocrPages:parsed.ocrPages||[]};
   const box=sliceBetween(rows,/단지\s*주요정보/,/^\d\s*\|\s*공통|공통\s*유의사항/),boxText=box.map(r=>r.text).join("\n");
   x.boxPage=box[0]?.page||null;
   const ruleAt=box.findIndex(r=>/재당첨\s*제한/.test(r.text)&&/전매\s*제한/.test(r.text)&&/거주\s*의무/.test(r.text));
   if(ruleAt>=0&&box[ruleAt+1]){const h=box[ruleAt].cells,v=box[ruleAt+1].cells;if(h.length===v.length){const get=re=>{const i=h.findIndex(c=>re.test(c));return i>=0?tidy(v[i]):""};x.rules={rewin:get(/재당첨/),resale:get(/전매/),residence:get(/거주/),cap:get(/상한/),land:get(/택지/)}}}
   x.area=/비규제\s*지역/.test(boxText)?"비규제지역":uniq((boxText.match(/투기과열지구|청약과열지역/g)||[])).join(" · ");
   const boxDates=datesIn(boxText);
   x.allBoxDates=uniq(boxDates);
   const known=uniq([d.RCRIT_PBLANC_DE,d.SPSPLY_RCEPT_BGNDE,d.SPSPLY_RCEPT_ENDDE,d.GNRL_RNK1_CRSPAREA_RCPTDE,d.GNRL_RNK1_CRSPAREA_ENDDE,d.GNRL_RNK1_ETC_AREA_RCPTDE,d.GNRL_RNK1_ETC_AREA_ENDDE,d.GNRL_RNK1_ETC_GG_RCPTDE,d.GNRL_RNK1_ETC_GG_ENDDE,d.GNRL_RNK2_CRSPAREA_RCPTDE,d.GNRL_RNK2_ETC_AREA_RCPTDE,d.GNRL_RNK2_ETC_GG_RCPTDE,d.PRZWNER_PRESNATN_DE,d.CNTRCT_CNCLS_BGNDE,d.CNTRCT_CNCLS_ENDDE].map(isoDate).filter(Boolean));
   const win=isoDate(d.PRZWNER_PRESNATN_DE),sign=isoDate(d.CNTRCT_CNCLS_BGNDE);
   const rest=x.allBoxDates.filter(v=>!known.includes(v)&&win&&sign&&v>win&&v<sign).sort();
   if(rest.length===2)x.documents={from:rest[0],to:rest[1],page:x.boxPage};

   x.supply=supplyTable(rows);x.prices=priceTable(rows,x.supply);x.plan=paymentPlan(x.prices,all.map(p=>p.text).join("\n"));
   x.expansion=expansionTable(rows,x.supply);x.options=optionList(rows,x.expansion.end);
   const names=box.find(r=>/기관추천/.test(r.text)&&/1\s*순위/.test(r.text));void names;
   const first40=rows.filter(r=>r.page<=4),qual=first40.find(r=>/기관추천/.test(r.text)&&/2\s*순위/.test(r.text));
   if(qual){const line=re=>{const r=first40.find(k=>re.test(k.text)&&k.cells.length===qual.cells.length+1);return r?r.cells.slice(1).map(tidy):null};x.matrix={page:qual.page,names:qual.cells.map(tidy),head:line(/^세대주\s*요건/),income:line(/^소득\s*또는\s*자산/)}}
   x.specials=specialSections(rows);
   const general=sliceBetween(rows,/^\d\s*\|?\s*일반공급(?!\s*[12])/,/^\d\s*\|\s*(?:청약신청|청약\s*신청|당첨자)/),gp=paragraphs(general),g={page:general[0]?.page||null};
   const firstAt=gp.findIndex(p=>/조건을 만족해야 1순위/.test(p.text));
   if(firstAt>=0){g.limits=[];g.limitsPage=gp[firstAt].page;for(let i=firstAt+1;i<gp.length&&/^-/.test(gp[i].raw);i++){if(gp[i].text.length>8)g.limits.push(gp[i].text)}}
   g.who=pick(gp,/입주자모집공고일 현재.*거주.*(19세|성년)/);
   const joined=general.map(r=>tidy(r.text)).join(" "),months=joined.match(/주택청약종합저축에 가입하여 (\d+)개월/);
   if(months)g.passbook=Number(months[1]);
   g.second=pick(gp,/^2순위\s*:.*(가입|예치)/);
   g.orders=gp.filter(p=>/^(?:1순위 (?:가점제|추첨제)|2순위)\s*:\s*\[?\s*①/.test(p.text)).map(p=>({text:p.text.replace(/\[\s*①/,"①").replace(/\s*\].*$/,""),page:p.page}));
   g.region=pick(gp,/^①\s*지역\s*:/);
   const ratioAt=general.findIndex(r=>/가점제\s*\/?\s*추첨제\s*적용\s*비율/.test(r.text));g.ratio=[];
   if(ratioAt>=0)for(const r of general.slice(ratioAt+1,ratioAt+9)){const c=r.cells,p=r.text.match(/(\d+)\s*%\D+(\d+)\s*%\s*$/);if(p&&/㎡/.test(c[0])&&Number(p[1])+Number(p[2])===100)g.ratio.push({area:tidy(c[0]),score:Number(p[1]),lottery:Number(p[2]),page:r.page})}
   const free=general.find(r=>/추첨제\s*물량의\s*75\s*%/.test(r.text));if(free)g.free={page:free.page};
   g.deposit=[];const inGeneral=general.length?general:rows;
   inGeneral.forEach(r=>{const m=tidy(r.text).match(/^(전용면적 \d+㎡ 이하|모든 ?면적) ([\d,]+만원) ([\d,]+만원) ([\d,]+만원)$/);if(m&&g.deposit.length<4)g.deposit.push({area:m[1],a:m[2],b:m[3],c:m[4],page:r.page})});
   x.general=g;
   x.where=pick(all,/본 (?:주택|아파트).*(?:거주).*경쟁이 있을 경우.*우선/)||g.who;
   x.resale=(()=>{const i=rows.findIndex(r=>/^전매\s*제한\s*기간/.test(r.text)&&r.page>1);return i>=0?{page:rows[i].page,text:tidy(rows[i].cells.slice(1).join(" "))}:null})();
   x.rewin=(()=>{const i=rows.findIndex(r=>/^-?\s*(?:투기과열지구|청약과열지역|분양가상한제|토지임대).*(?:공급되는|적용).*주택.*\d+\s*년\s*(?:간)?$/.test(r.text));return i>=0?{page:rows[i].page,text:tidy(rows[i].text.replace(/^-\s*/,""))}:null})();
   x.ineligible=pick(all,/부적격.*(?:수도권 및 투기|1년,).*(?:입주자로 선정될 수 없|제한)/);
   x.duplicate=pick(all,/1인 ?1건만 신청이 가능/);x.duplicateBoth=pick(all,/특별공급과 일반공급 각 1건씩 중복청약이 가능/);
   x.used=pick(all,/청약통장은 계약 ?여부와 관계없이 재사용이 불가/);
   x.permit=pick(all,/토지거래허가/);x.residence=pick(all.filter(p=>p.page>1),/거주의무(?:기간)?.*(?:\d+년|적용|부과)/,/전매.*불법|위장전입/);
   x.penalty=pick(all,/위약금/);x.giveup=pick(all,/계약기간 내 계약 ?미체결.*포기|계약을 포기한 것으로 간주/);
   x.scoreLimit=pick(all,/가점제로 당첨.*2년|2년 이내 가점제로 당첨/);x.funding=pick(all,/자금조달계획/);
   const loans=all.filter(p=>/중도금 ?대출/.test(p.text)&&p.text.length>18);
   x.loan=uniq([pick(loans,/이자 ?후불제|무이자|유이자/),pick(loans,/계약금.{0,12}완납 ?(?:이후|후)/),pick(loans,/(?:불가|제한|축소).*(?:직접|본인|계약자).*납부/)].filter(Boolean));
   {const joined=loans.map(p=>p.text).join("\n"),m=[...joined.matchAll(/총 ?(?:분양 ?대금|공급 ?대금)의 ?(?:중도금 ?)?(\d+)% ?\)? ?범위/g)].map(v=>Number(v[1]));if(uniq(m).length===1)x.loanLimit=m[0]}
   x.included=pick(all,/공급금액.*(?:취득세).*(?:포함되어 있지|미포함)/);
   x.movein=(()=>{const p=pick(all,/^입주(?:시기|예정(?:월|시기|일)?)\s*:/);return p})();
   x.scale=pick(all,/^공급규모\s*:/);
   return x;
 }

 function crossCheck(d,models,x){
   const out=[],add=(label,api,doc,page)=>out.push({label,api,doc,page,ok:api===doc});
   const units=m=>(num(m.SUPLY_HSHLDCO)||0)+(num(m.SPSPLY_HSHLDCO)||0),code=v=>str(v).replace(/\s/g,"").toUpperCase();
   if(x.supply.length){
     const page=x.supply[0].page;
     add("총 공급세대",ko(num(d.TOT_SUPLY_HSHLDCO)||0)+"세대",ko(sum(x.supply.map(s=>s.total)))+"세대",page);
     if(models.length){
       const same=models.filter(m=>{const s=x.supply.find(k=>code(k.code)===code(m.HOUSE_TY));return s&&s.total===units(m)&&s.special===(num(m.SPSPLY_HSHLDCO)||0)}).length;
       add("주택형별 일반·특별 세대수",models.length+"개 주택형",same+"개 주택형",page);
     }
   }
   if(x.prices?.byType.size&&models.length){
     const same=models.filter(m=>{const s=x.supply.find(k=>code(k.code)===code(m.HOUSE_TY)),list=s&&x.prices.byType.get(s.code);return list&&Math.max(...list.map(v=>v.price))===num(m.LTTOT_TOP_AMOUNT)*10000}).length;
     add("주택형별 최고 분양가",models.length+"개 주택형",same+"개 주택형",x.prices.page);
   }
   if(x.allBoxDates.length){
     const list=[["모집공고일",d.RCRIT_PBLANC_DE],["특별공급 접수일",d.SPSPLY_RCEPT_BGNDE],["1순위 해당지역",d.GNRL_RNK1_CRSPAREA_RCPTDE],["1순위 기타지역",d.GNRL_RNK1_ETC_AREA_RCPTDE],["2순위",d.GNRL_RNK2_CRSPAREA_RCPTDE],["당첨자 발표일",d.PRZWNER_PRESNATN_DE],["계약 시작일",d.CNTRCT_CNCLS_BGNDE],["계약 종료일",d.CNTRCT_CNCLS_ENDDE]].map(([l,v])=>[l,isoDate(v)]).filter(v=>v[1]);
     const miss=list.filter(v=>!x.allBoxDates.includes(v[1]));
     out.push({label:"청약·계약 일정 "+list.length+"개 날짜",api:list.length+"개",doc:miss.length?miss.map(v=>v[0]+" 불일치").join(", "):list.length+"개",page:x.boxPage,ok:!miss.length});
   }
   if(x.area){const yes=str(d.SPECLT_RDN_EARTH_AT).toUpperCase();if(yes)add("투기과열지구",yes==="Y"?"해당":"해당 없음",/투기과열지구/.test(x.area)?"해당":"해당 없음",x.boxPage)}
   if(x.rules?.cap){const yes=str(d.PARCPRC_ULS_AT).toUpperCase();if(yes)add("분양가상한제",yes==="Y"?"적용":"미적용",/미적용|없음/.test(x.rules.cap)?"미적용":"적용",x.boxPage)}
   return out;
 }

 // ── 화면 구성 ─────────────────────────────────────────────
 const dday=["일","월","화","수","목","금","토"];
 const day=v=>{const s=isoDate(v);if(!s)return "";const t=new Date(s+"T00:00:00Z");return s.replace(/-/g,".")+" ("+dday[t.getUTCDay()]+")"};
 const phone=v=>{const s=str(v);return /^\d{8}$/.test(s)?s.replace(/(\d{4})(\d{4})/,"$1-$2"):/^02\d{7,8}$/.test(s)?s.replace(/^(02)(\d+)(\d{4})$/,"$1-$2-$3"):/^0\d{9,10}$/.test(s)?s.replace(/^(\d{3})(\d+)(\d{4})$/,"$1-$2-$3"):s};
 const span=(a,b)=>{const p=day(a),q=day(b);return !p?"":(!q||p===q?p:p+" ~ "+q)};
 const ref=page=>page?'<i class="kr-ref">p.'+page+"</i>":"";
 const api='<i class="kr-ref api">청약홈</i>';
 const need='<span class="kr-need">'+NEED+"</span>";
 const won=n=>{const e=Math.floor(n/1e8),m=(n%1e8)/1e4;return (e?ko(e)+"억":"")+(m?(e?" ":"")+ko(m)+"만":"")+"원"};
 const man=n=>ko(n/1e4),range=(a,f)=>a[0]===a[1]?f(a[0]):f(a[0])+" ~ "+f(a[1]);
 const table=(head,rows,cls="",widths)=>'<table class="kr-table '+cls+'">'+(widths?"<colgroup>"+widths.map(w=>'<col style="width:'+w+'%">').join("")+"</colgroup>":"")+"<thead><tr>"+head.map(h=>"<th>"+h+"</th>").join("")+"</tr></thead><tbody>"+rows.map(r=>(r.total?'<tr class="total">':"<tr>")+(r.cells||r).map(c=>"<td>"+c+"</td>").join("")+"</tr>").join("")+"</tbody></table>";
 const h3=(t,note="")=>'<h3 class="kr-h3">'+t+(note?"<small>"+note+"</small>":"")+"</h3>";
 const facts=list=>'<table class="kr-facts"><tbody>'+list.map(([k,v])=>"<tr><th>"+k+"</th><td>"+v+"</td></tr>").join("")+"</tbody></table>";
 const list=(items,cls="")=>'<ul class="kr-list '+cls+'">'+items.map(i=>"<li>"+i+"</li>").join("")+"</ul>";

 function buildSections(d,models,x,meta){
   const code=v=>str(v).replace(/\s/g,"").toUpperCase(),has=Boolean(x),S=has?x.supply:[];
   const checks=has?crossCheck(d,models,x):[],bad=checks.filter(c=>!c.ok);
   const verifiedSupply=S.length>0&&(!models.length||models.every(m=>S.some(s=>code(s.code)===code(m.HOUSE_TY))));
   const types=verifiedSupply?S.map(s=>{const m=models.find(k=>code(k.HOUSE_TY)===code(s.code));return {...s,model:m}}):models.map(m=>{const g=num(m.SUPLY_HSHLDCO),sp=num(m.SPSPLY_HSHLDCO);return {code:str(m.HOUSE_TY),short:str(m.HOUSE_TY).replace(/^0/,""),exclusive:num(str(m.HOUSE_TY).match(/[\d.]+/)?.[0]),supply:num(m.SUPLY_AR),general:g,special:sp,total:g===null&&sp===null?null:(g||0)+(sp||0),model:m}});
   const supplyRef=verifiedSupply?ref(S[0].page):api,n=v=>v===null||v===undefined?need:ko(v);
   const total=types.length&&types.every(t=>t.total!==null)?sum(types.map(t=>t.total)):num(d.TOT_SUPLY_HSHLDCO);
   const general=types.length?sum(types.map(t=>t.general||0)):null,special=types.length?sum(types.map(t=>t.special||0)):null;
   const P=has?x.prices:null,plan=has?x.plan:null;
   const top=t=>num(t.model?.LTTOT_TOP_AMOUNT),priceOf=t=>{const l=P?.byType.get(t.code);if(l)return {min:Math.min(...l.map(v=>v.price)),max:Math.max(...l.map(v=>v.price)),rows:l};return top(t)?{min:null,max:top(t)*1e4,rows:null}:null};
   const allMax=types.map(t=>priceOf(t)?.max).filter(Boolean),allMin=P?.complete?Math.min(...P.list.map(v=>v.price)):null;
   const priceHead=allMax.length?(allMin?won(allMin)+" ~ "+won(Math.max(...allMax)):"최고 "+won(Math.max(...allMax))):NEED;
   const move=str(d.MVN_PREARNGE_YM).match(/^(\d{4})(\d{2})/),moveText=move?move[1]+"년 "+Number(move[2])+"월 예정":"";
   const R=has?x.rules:null,g=has?x.general:null,boxRef=has?ref(x.boxPage):"";
   const noDoc='<div class="kr-alert"><b>공고문 원문을 분석하지 못한 리포트입니다</b><p>한국부동산원 청약홈 공개 정보만 표시했습니다. 청약 자격, 납부 일정, 전매·거주 조건은 반드시 입주자모집공고 원문에서 확인하세요.</p></div>';
   const flag=v=>/^(?:없음|미적용|해당\s*없음|-)$/.test(v);
   const status=(v,page)=>!v?need:'<span class="kr-tag '+(flag(v)?"off":"on")+'">'+(flag(v)?"해당 없음":"해당")+"</span> "+esc(v)+" "+ref(page);
   const apiFlag=(v,on,off)=>{const k=str(v).toUpperCase();return k==="Y"?on:k==="N"?off:""},tagApi=v=>v?'<span class="kr-tag '+(/^해당$|^적용$/.test(v)?'on">해당':'off">해당 없음')+"</span> "+api:need;
   const apiZone=apiFlag(d.SPECLT_RDN_EARTH_AT,"해당","해당 없음"),apiHot=apiFlag(d.MDAT_TRGET_AREA_SECD,"해당","해당 없음"),apiCap=apiFlag(d.PARCPRC_ULS_AT,"적용","미적용");
   const zoneText=has&&x.area?x.area:(apiZone||apiHot?[apiZone==="해당"?"투기과열지구":"",apiHot==="해당"?"청약과열지역":""].filter(Boolean).join(" · ")||"비규제지역":"");
   const sections=[];

   // 1. 핵심 요약
   const p1=[];
   p1.push('<div class="kr-title"><p>'+esc(d.HOUSE_DTL_SECD_NM?d.HOUSE_DTL_SECD_NM+"주택 · ":"")+esc(d.SUBSCRPT_AREA_CODE_NM||"")+'</p><h1>'+esc(d.HOUSE_NM||"단지명 미제공")+'</h1><div><span>'+esc(d.HSSPLY_ADRES||NEED)+'</span><span>모집공고일 '+(day(d.RCRIT_PBLANC_DE)||NEED)+'</span><span>분석 기준일 '+esc(meta.date)+"</span></div></div>");
   if(!has)p1.push(noDoc);
   if(bad.length)p1.push('<div class="kr-alert"><b>공고문과 청약홈 정보가 다른 항목이 있습니다</b><p>'+bad.map(c=>esc(c.label)+": 공고문 "+esc(c.doc)+" / 청약홈 "+esc(c.api)).join(" · ")+" — 공고문 원문을 기준으로 확인하세요.</p></div>");
   p1.push('<div class="kr-cards"><div><small>총 공급</small><b>'+(total===null?NEED:ko(total)+"<em>세대</em>")+"</b>"+supplyRef+"</div><div><small>특별공급</small><b>"+(special===null?NEED:ko(special)+"<em>세대</em>")+"</b>"+supplyRef+"</div><div><small>일반공급</small><b>"+(general===null?NEED:ko(general)+"<em>세대</em>")+"</b>"+supplyRef+'</div><div class="wide"><small>분양가 범위 (발코니 확장·옵션 별도 여부는 3장)</small><b>'+esc(priceHead)+"</b>"+(allMin?ref(P.page):api)+"</div></div>");
   p1.push(h3("청약 일정")+'<div class="kr-line">'+[["특별공급",special===0?"물량 없음":span(d.SPSPLY_RCEPT_BGNDE,d.SPSPLY_RCEPT_ENDDE)],["1순위 해당지역",span(d.GNRL_RNK1_CRSPAREA_RCPTDE,d.GNRL_RNK1_CRSPAREA_ENDDE)],["1순위 기타지역",span(d.GNRL_RNK1_ETC_AREA_RCPTDE,d.GNRL_RNK1_ETC_AREA_ENDDE)],["2순위",span(d.GNRL_RNK2_CRSPAREA_RCPTDE,d.GNRL_RNK2_CRSPAREA_ENDDE)],["당첨자 발표",day(d.PRZWNER_PRESNATN_DE)],["계약",span(d.CNTRCT_CNCLS_BGNDE,d.CNTRCT_CNCLS_ENDDE)]].map(([k,v])=>"<div><small>"+k+"</small><b>"+(v?esc(v).replace(" ~ ","<br>~ "):NEED)+"</b></div>").join("")+"</div>");
   const areas=types.filter(t=>t.exclusive).map(t=>t.exclusive);
   p1.push(h3("단지 개요")+facts([
     ["시행자",esc(d.BSNS_MBY_NM)?esc(d.BSNS_MBY_NM)+" "+api:need],["시공자",esc(d.CNSTRCT_ENTRPS_NM)?esc(d.CNSTRCT_ENTRPS_NM)+" "+api:need],
     ["공급 규모",has&&x.scale?esc(clip(x.scale.text.replace(/^공급규모\s*:\s*/,"").replace(/\[특별공급.*$/,""),120))+" "+ref(x.scale.page):need],
     ["주택형 · 전용면적",types.length?types.length+"개 주택형 · 전용 "+(areas.length?Math.min(...areas).toFixed(2)+" ~ "+Math.max(...areas).toFixed(2)+"㎡":NEED)+" "+supplyRef+'<br><span class="kr-sub">'+types.map(t=>esc(t.short)).join(" · ")+"</span>":need],
     ["입주 예정",moveText?moveText+" "+(has&&x.movein&&new RegExp(move[1]+"년 ?0?"+Number(move[2])+"월").test(x.movein.text)?ref(x.movein.page):api):need],["분양 문의",esc(phone(d.MDHS_TELNO))||need]]));
   p1.push(h3("핵심 규제")+'<div class="kr-rules">'+[["규제지역",zoneText],["재당첨 제한",R?.rewin],["전매 제한",R?.resale],["거주 의무",R?.residence],["분양가상한제",R?.cap||apiCap]].map(([k,v])=>"<div><small>"+k+"</small><b>"+(v?esc(v):NEED)+"</b></div>").join("")+"</div>");
   sections.push({title:"청약 핵심 요약",blocks:p1});

   // 2. 공급 · 일정
   const p2=[h3("주택형별 공급 세대수","단위: ㎡, 세대 "+supplyRef)];
   p2.push(types.length?table(["주택형","약식","전용면적","공급면적","특별공급","일반공급","합계"],types.map(t=>[esc(t.code),esc(t.short),t.exclusive?t.exclusive.toFixed(4):need,t.supply?t.supply.toFixed(4):need,n(t.special),n(t.general),"<b>"+n(t.total)+"</b>"]).concat([{total:true,cells:["합계","","","",n(special),n(general),n(total)]}]),"num"):need);
   const active=SPECIAL.filter(s=>models.some(m=>(num(m[s[2]])||0)>0));
   const eq=has&&verifiedSupply&&models.length&&S.every(s=>{const m=models.find(k=>code(k.HOUSE_TY)===code(s.code));const six=SPECIAL.slice(0,6).map(k=>num(m[k[2]])||0);return !s.types.length?sum(six)===0:s.types.length===6&&s.types.every((v,i)=>v===six[i])});
   p2.push(h3("특별공급 유형별 세대수","단위: 세대 "+(eq?ref(S[0].page):api)));
   p2.push(active.length?table(["주택형",...active.map(s=>s[0]),"계"],types.filter(t=>t.special>0).map(t=>[esc(t.short),...active.map(s=>{const v=num(t.model?.[s[2]]);return v?ko(v):"–"}),"<b>"+n(t.special)+"</b>"]).concat([{total:true,cells:["합계",...active.map(s=>ko(sum(models.map(m=>num(m[s[2]])||0)))),n(special)]}]),"num"):'<p class="kr-p">'+(special===0?"특별공급 물량이 없습니다. "+supplyRef:NEED)+"</p>");
   p2.push(h3("단계별 일정"));
   const docs=has?x.documents:null,gg=span(d.GNRL_RNK1_ETC_GG_RCPTDE,d.GNRL_RNK1_ETC_GG_ENDDE),dateRef=has&&checks.find(c=>/일정/.test(c.label))?.ok?boxRef:api;
   p2.push(table(["단계","일정","근거"],[["입주자모집공고",day(d.RCRIT_PBLANC_DE)||need,dateRef],["특별공급 접수",special===0?"물량 없음":span(d.SPSPLY_RCEPT_BGNDE,d.SPSPLY_RCEPT_ENDDE)||need,dateRef],["일반공급 1순위 · 해당지역",span(d.GNRL_RNK1_CRSPAREA_RCPTDE,d.GNRL_RNK1_CRSPAREA_ENDDE)||need,dateRef],...(gg?[["일반공급 1순위 · 경기지역",gg,api]]:[]),["일반공급 1순위 · 기타지역",span(d.GNRL_RNK1_ETC_AREA_RCPTDE,d.GNRL_RNK1_ETC_AREA_ENDDE)||need,dateRef],["일반공급 2순위",span(d.GNRL_RNK2_CRSPAREA_RCPTDE,d.GNRL_RNK2_CRSPAREA_ENDDE)||need,dateRef],["당첨자 발표",day(d.PRZWNER_PRESNATN_DE)||need,dateRef],["서류 접수",docs?span(docs.from,docs.to):need,docs?ref(docs.page):""],["계약 체결",span(d.CNTRCT_CNCLS_BGNDE,d.CNTRCT_CNCLS_ENDDE)||need,dateRef],["입주 예정",moveText||need,has&&x.movein?ref(x.movein.page):api]],"sched",[38,46,16]));
   sections.push({title:"공급 유형 및 청약 일정",blocks:p2});

   // 3. 분양가 · 자금
   const p3=[];if(!has)p3.push(noDoc);
   p3.push(h3("주택형별 분양가격","단위: 만원 · 발코니 확장비와 유상 옵션은 아래에 별도 표시 "+(P?.byType.size?ref(P.page):api)));
   p3.push(types.length?table(["주택형","최저가","최저가 층","최고가","최고가 층","가격 차이"],types.map(t=>{const p=priceOf(t);if(!p)return [esc(t.short),need,need,need,need,need];if(!p.rows)return [esc(t.short),need,"",man(p.max),"",need];const lo=uniq(p.rows.filter(v=>v.price===p.min).map(v=>v.floor).filter(Boolean)),hi=uniq(p.rows.filter(v=>v.price===p.max).map(v=>v.floor).filter(Boolean));return [esc(t.short),man(p.min),esc(lo.slice(0,2).join(", "))||"–","<b>"+man(p.max)+"</b>",esc(hi.slice(0,2).join(", "))||"–",p.max===p.min?"단일가":man(p.max-p.min)]}),"num"):need);
   p3.push(h3("분양대금 납부 일정",plan?"금액은 가장 낮은 분양가와 가장 높은 분양가의 납부액 "+ref(plan.page):""));
   if(plan){
     const rowsOut=plan.steps.filter(s=>s.group==="계약금").map(s=>[s.name,plan.first===1?plan.contract+"%":(s.amount[0]===s.amount[1]?"정액":"나머지"),range(s.amount,won),esc(s.when)]);
     if(plan.first>1)rowsOut.push({total:true,cells:["계약금 합계",plan.contract+"%",range(plan.contractTotal,won),""]});
     const mids=plan.steps.filter(s=>s.group==="중도금");
     if(mids.length){const same=mids.every(s=>s.amount[0]===mids[0].amount[0]&&s.amount[1]===mids[0].amount[1]);rowsOut.push(["중도금 "+mids.length+"회",plan.middle+"%"+(same?" (회당 "+ko(mids[0].pct)+"%)":""),same?"회당 "+range(mids[0].amount,won):need,mids.every(s=>s.when!==NEED)?'<span class="kr-sub">'+mids.map((s,i)=>(i+1)+"회 "+s.when.replace(/-/g,".")).join(" · ")+"</span>":need])}
     else rowsOut.push(["중도금","없음","–","–"]);
     const b=plan.steps[plan.steps.length-1];rowsOut.push(["잔금",plan.balance+"%",range(b.amount,won),esc(b.when)]);
     p3.push(table(["구분","납부 비율","납부 금액","납부 시점"],rowsOut,"pay",[16,17,31,36]));
   }else p3.push(table(["구분","납부 비율","납부 금액","납부 시점"],["계약금","중도금","잔금"].map(k=>[k,need,need,need]),"pay"));
   const E=has?x.expansion:null;
   p3.push(h3("발코니 확장비","단위: 만원 · 분양가와 별도 "+(E?.items.length?ref(E.page):"")));
   if(E?.items.length){const groups=[];types.forEach(t=>{const it=E.items.find(i=>i.code===t.code),key=it?man(it.amount):NEED;const at=groups.find(v=>v.key===key);if(at)at.names.push(t.short);else groups.push({key,names:[t.short]})});const cell=v=>v?[esc(v.names.join(", ")),v.key===NEED?need:"<b>"+v.key+"</b>"]:["",""],pairs=[];for(let i=0;i<groups.length;i+=2)pairs.push([...cell(groups[i]),...cell(groups[i+1])]);p3.push(groups.length>1?table(["주택형","확장비","주택형","확장비"],pairs,"opt",[33,17,33,17]):table(["주택형","확장비"],[cell(groups[0])],"pair",[70,30]))}
   else p3.push('<p class="kr-p">'+(E?.included?esc(clip(E.included.text,150))+" "+ref(E.included.page):need)+"</p>");
   p3.push(h3("유상 옵션","선택 사항 · 단위: 만원 · 주택형·품목별 최저~최고"));
   const O=has?x.options.slice(0,10):[];
   if(O.length){const pair=[];for(let i=0;i<O.length;i+=2){const c=o=>o?[esc(o.title)+" "+ref(o.page),range([o.min,o.max],man)]:["",""];pair.push([...c(O[i]),...c(O[i+1])])}p3.push(table(["품목","금액","품목","금액"],pair,"opt",[33,17,33,17])+(x.options.length>O.length?'<p class="kr-note">이 밖에 '+(x.options.length-O.length)+"개 품목이 더 있습니다. 공고문을 확인하세요.</p>":""))}
   else p3.push('<p class="kr-p">'+need+"</p>");
   p3.push(h3("중도금 대출 조건"));
   p3.push(plan&&!plan.middle?'<p class="kr-p">이 공고의 납부 일정에는 중도금이 없습니다. '+ref(plan.page)+"</p>":(has&&x.loan.length?list(x.loan.map(p=>esc(clip(p.text,190))+" "+ref(p.page))):'<p class="kr-p">'+need+"</p>"));
   sections.push({title:"분양가격 및 자금 계획",blocks:p3});

   // 4. 자격 · 선정
   const p4=[];if(!has)p4.push(noDoc);
   p4.push(h3("거주 요건과 지역 우선"));
   p4.push(has&&x.where?'<p class="kr-p">'+esc(clip(x.where.text.replace(/\s*\((?:주민등록표등본 기준|자녀양육[^)]*)\)/g,"").replace(/\s*\[[^\]]*\]/g,"").replace(/거 주자/g,"거주자").replace(/거주 (하는|하거나)/g,"거주$1").replace(/미성년자 의/g,"미성년자의"),320))+" "+ref(x.where.page)+"</p>":'<p class="kr-p">'+need+"</p>");
   const cond=[];if(g?.passbook)cond.push("청약통장 가입 "+g.passbook+"개월 경과, 지역별·면적별 예치금 충족 "+ref(g.page));
   (g?.limits||[]).forEach(t=>cond.push(esc(clip(t,110))+" "+ref(g.limitsPage)));
   p4.push('<div class="kr-two"><div>'+h3("① 일반공급 1순위")+(cond.length?list(cond):'<p class="kr-p">'+need+"</p>")+"</div><div>"+h3("② 일반공급 2순위")+(g?.second?list([esc(clip(g.second.text.replace(/^2순위\s*:\s*/,"").split("[")[0],120))+" "+ref(g.second.page)]):'<p class="kr-p">'+need+"</p>")+(g?.deposit.length?'<p class="kr-mini">예치금 '+ref(g.deposit[0].page)+"</p>"+table(["전용면적","서울·부산","기타 광역시","그 밖의 지역"],g.deposit.map(v=>[esc(v.area.replace("전용면적 ","")),v.a,v.b,v.c]),"num small"):"")+"</div></div>");
   p4.push(h3("③ 특별공급 유형별 조건","공고문 문구 기준"));
   const sp=has?x.specials.filter(s=>s.units!==0):[];
   if(sp.length)p4.push(table(["유형","세대","통장","주택·세대 요건","추가 요건 · 소득 · 자산"],sp.map(s=>["<b>"+esc(s.name)+"</b><br>"+ref(s.page),s.units===null?"–":ko(s.units),s.passbook?s.passbook+"개월"+(s.passbookMore.length?"<br>(일부 "+s.passbookMore.join("·")+"개월)":""):need,s.home||need,[...s.key.map(t=>esc(clip(t,120))),s.income.length?"소득 단계(도시근로자 월평균 대비): "+esc(s.income.join(" / ")):"",s.asset?"소득 초과 시 부동산가액 "+esc(s.asset)+" 이하":""].filter(Boolean).join("<br>")||need]),"special",[14,7,10,16,53]));
   else p4.push('<p class="kr-p">'+(special===0?"특별공급 물량이 없습니다. "+supplyRef:need)+"</p>");
   p4.push(h3("④ 당첨자 선정 방식"));
   if(g?.ratio.length)p4.push(table(["1순위 적용 비율","가점제","추첨제"],g.ratio.map(r=>[esc(r.area)+" "+ref(r.page),r.score+"%",r.lottery+"%"]),"num small"));
   const orders=(g?.orders||[]).map(o=>esc(o.text)+" "+ref(o.page));
   if(g?.free)orders.push("1순위 추첨제 물량의 75%는 무주택세대구성원에게 우선 공급 "+ref(g.free.page));
   sp.filter(s=>s.order).forEach(s=>orders.push(esc(s.name)+": "+esc(clip(s.order,110))+" "+ref(s.orderPage)));
   p4.push(orders.length?list(orders,"tight"):'<p class="kr-p">'+need+"</p>");
   sections.push({title:"청약 자격 및 당첨자 선정 방식",blocks:p4});

   // 5. 규제 · 유의사항
   const p5=[];if(!has)p5.push(noDoc);
   const cite=(p,limit=230)=>p?esc(clip(p.text,limit))+" "+ref(p.page):need;
   p5.push('<p class="kr-legend"><span class="kr-tag on">해당</span> 공고문에 적용된다고 적힌 항목 <span class="kr-tag off">해당 없음</span> 공고문에 없음·미적용으로 적힌 항목 '+need+" 자동으로 확인하지 못한 항목 (없다는 뜻이 아님)</p>");
   p5.push(h3("규제 적용 현황"));
   p5.push(table(["항목","적용 여부와 내용"],[
     ["투기과열지구",has&&x.area?'<span class="kr-tag '+(/투기/.test(x.area)?'on">해당':'off">해당 없음')+"</span> "+boxRef:tagApi(apiZone)],
     ["청약과열지역",has&&x.area?'<span class="kr-tag '+(/청약과열/.test(x.area)?'on">해당':'off">해당 없음')+"</span> "+boxRef:tagApi(apiHot)],
     ["재당첨 제한",status(R?.rewin,x?.boxPage)+(has&&x.rewin?'<br><span class="kr-sub">'+esc(x.rewin.text)+" "+ref(x.rewin.page)+"</span>":"")],
     ["전매 제한",status(R?.resale,x?.boxPage)+(has&&x.resale?'<br><span class="kr-sub">'+esc(clip(x.resale.text,130))+" "+ref(x.resale.page)+"</span>":"")],
     ["거주 의무",status(R?.residence,x?.boxPage)],
     ["분양가상한제",R?.cap?status(R.cap,x.boxPage):tagApi(apiCap)],
     ["실거주·허가 조건",has&&(x.permit||x.residence)?cite(x.permit||x.residence,260):need],
     ["가점제 당첨 제한",has&&x.scoreLimit?cite(x.scoreLimit,190):need]],"reg",[20,80]));
   p5.push(h3("당첨 이후 불이익이 생기는 경우"));
   p5.push(table(["항목","공고문 내용"],[["중복 청약",cite(x?.duplicate,230)+(x?.duplicateBoth?"<br>"+cite(x.duplicateBoth,170):"")],["부적격 당첨",cite(x?.ineligible,300)],["청약통장 사용",cite(x?.used,170)],["계약 포기",cite(x?.giveup,190)],["계약 해제·위약금",has&&x.penalty?cite(x.penalty,220):need+' <span class="kr-sub">공급계약서의 해제·위약금 조항을 계약 전에 확인하세요.</span>'],["자금조달계획서",has&&x.funding?cite(x.funding,220):need]],"reg",[20,80]));
   sections.push({title:"규제 및 주요 유의사항",blocks:p5});

   // 6. 종합
   const p6=[],residence=has&&x.where?(tidy(x.where.text).match(/\(?(\d{4}\.\d{2}\.\d{2})\.? 이전부터 계속 거주/)||[])[1]:"";
   const box=(t,items)=>'<div class="kr-check"><h3>'+t+"</h3><ul>"+items.map(i=>"<li>"+i+"</li>").join("")+"</ul></div>";
   p6.push('<div class="kr-checks">'+box("A. 청약 전 확인",["거주지역·거주기간"+(residence?": "+residence+" 이전부터 계속 거주했는지 "+ref(x.where.page):" (공고일 "+(day(d.RCRIT_PBLANC_DE)||NEED)+" 기준)"),"청약통장"+(g?.passbook?": 1순위 "+g.passbook+"개월 이상, 예치금 충족 "+ref(g.page):" 가입기간과 예치금"),"세대원 전원의 주택·분양권 소유와 과거 당첨 이력",special===0?"특별공급 물량 없음, 일반공급만 신청":"특별공급"+(sp.length?": "+esc(sp.map(s=>s.name).join("·"))+" 중 해당 유형":" 신청 가능 여부")])
     +box("B. 자금 확인",["계약금"+(plan?" "+range(plan.contractTotal,won)+" "+ref(plan.page):" 마련 가능 여부"),plan&&!plan.middle?"중도금 없음, 잔금 비중 "+plan.balance+"%":"중도금 대출 한도·이자 조건"+(has&&x.loan[0]?" "+ref(x.loan[0].page):""),"잔금"+(plan?" "+range(plan.steps[plan.steps.length-1].amount,won):" 마련 계획"),"발코니 확장비"+(E?.items.length?" "+range([Math.min(...E.items.map(i=>i.amount)),Math.max(...E.items.map(i=>i.amount))],won)+" "+ref(E.page):"")+"와 유상 옵션"])
     +box("C. 주요 위험요인",["자격: 신청 내용과 서류가 다르면 부적격 처리"+(has&&x.ineligible?" "+ref(x.ineligible.page):""),"처분 제한: 전매 "+(R?.resale?esc(R.resale):NEED)+", 거주의무 "+(R?.residence?esc(R.residence):NEED)+" "+boxRef,has&&x.loan.length&&/직접|본인|부담/.test(x.loan[x.loan.length-1].text)?"자금: 대출이 안 되면 계약자가 직접 납부 "+ref(x.loan[x.loan.length-1].page):"자금: 대출이 안 될 때의 납부 계획","재당첨 제한 "+(R?.rewin?esc(R.rewin):NEED)+" "+boxRef])+"</div>");
   const fact=[];
   if(total!==null&&special!==null&&total>0)fact.push("총 "+ko(total)+"세대 중 특별공급 "+(special?ko(special)+"세대("+(special/total*100).toFixed(1)+"%)":"0세대")+", 일반공급 "+ko(general)+"세대입니다. "+supplyRef);
   if(allMin)fact.push("분양가는 "+won(allMin)+"부터 "+won(Math.max(...allMax))+"까지입니다. "+ref(P.page));
   if(plan)fact.push("계약금 "+plan.contract+"%, 중도금 "+(plan.middle?plan.middle+"%":"없음")+", 잔금 "+plan.balance+"% 조건입니다. "+ref(plan.page));
   if(R)fact.push("재당첨 제한 "+esc(R.rewin)+", 전매 제한 "+esc(R.resale)+", 거주의무 "+esc(R.residence)+"으로 표기되어 있습니다. "+boxRef);
   const view=[];
   if(plan&&plan.first>1&&plan.steps[1].when!==NEED)view.push("계약일에 1차 계약금만 준비하면 부족합니다. "+esc(plan.steps[1].when)+"에 나머지까지, 모두 "+range(plan.contractTotal,won)+"이 필요하므로 계약 전에 이 금액을 확보하는 것이 안전합니다.");
   if(plan&&plan.middle&&has&&x.loanLimit&&x.loanLimit<plan.middle)view.push("중도금은 분양대금의 "+plan.middle+"%인데 대출 알선 범위는 "+x.loanLimit+"%까지로 적혀 있습니다. 나머지 "+(plan.middle-x.loanLimit)+"%("+range([allMin,Math.max(...allMax)].map(v=>v*(plan.middle-x.loanLimit)/100),won)+")는 자기자금으로 준비하는 계획이 필요합니다. "+ref(x.loan[0]?.page));
   if(plan&&!plan.middle)view.push("중도금 없이 잔금이 "+plan.balance+"%입니다. 계약부터 입주까지 기간이 짧으면 잔금 조달이 가장 큰 변수이므로, 청약 전에 대출 가능액을 확인하는 것이 좋습니다.");
   const best=g?.ratio.slice().sort((a,b)=>b.lottery-a.lottery)[0];
   if(best&&best.lottery>=50)view.push(esc(best.area)+"는 1순위 물량의 "+best.lottery+"%를 추첨으로 뽑습니다. 가점이 낮다면 이 면적대를 먼저 검토할 만합니다. 경쟁률을 반영한 판단은 아닙니다.");
   if(R&&!flag(R.rewin)&&!flag(R.resale))view.push("당첨 이후 재당첨과 전매가 함께 제한됩니다. 단기 처분보다 실제 거주나 장기 보유를 전제로 검토하는 것이 보수적입니다.");
   if(types.filter(t=>t.general!==null&&t.general>0&&t.general<=3).length)view.push("일반공급이 3세대 이하인 주택형("+esc(types.filter(t=>t.general>0&&t.general<=3).map(t=>t.short).join(", "))+")은 물량이 적습니다. 신청 전에 다른 주택형과 비교해 보세요.");
   p6.push('<div class="kr-opinion"><h2>KREI 분석 의견</h2><div><section class="fact"><h4>확인된 사실</h4>'+(fact.length?list(fact):'<p class="kr-p">'+need+'</p>')+'</section><section class="view"><h4>KREI 해석</h4>'+(view.length?list(view):'<p class="kr-p">원문에서 확인된 근거가 부족해 해석을 제시하지 않습니다.</p>')+"</section></div><p>주변 시세와 경쟁률은 이 리포트의 근거에 포함되지 않았습니다. 따라서 투자 가치와 당첨 가능성은 판단하지 않습니다.</p></div>");
   if(checks.length)p6.push(h3("원문 대조 결과","공고문 추출값과 청약홈 공개 정보 비교")+table(["항목","공고문","청약홈","결과"],checks.map(c=>[esc(c.label)+" "+ref(c.page),esc(c.doc),esc(c.api),c.ok?"일치":'<b class="kr-diff">차이 있음</b>']),"num small"));
   p6.push('<p class="kr-note">'+(has?"원문: "+esc(meta.fileName)+" ("+x.pages+"쪽)"+(x.ocrPages.length?" · 스캔 인식(OCR) "+x.ocrPages.length+"쪽 포함, 숫자 오인식 가능":"")+". p.숫자는 공고문 PDF의 쪽 번호이고, 청약홈은 한국부동산원 청약홈 공개 정보입니다. ":"출처: 한국부동산원 청약홈 공개 정보. ")+"이 리포트는 공고문 이해를 돕는 자료이며 청약 자격을 판정하지 않습니다. 정정공고가 있을 수 있으므로 신청 전에 최신 공고문과 사업주체 안내를 확인하세요.</p>");
   sections.push({title:"KREI 종합 분석 및 체크리스트",blocks:p6});
   return sections;
 }

 const CSS=`
html.krei-report-open body>*:not(#krei-report){display:none!important}
#krei-report{position:relative;min-height:100vh;overflow-x:clip;background:#dfe3e8;-webkit-text-size-adjust:100%;text-size-adjust:100%}
#krei-report *{box-sizing:border-box}
.kr-bar{position:sticky;top:0;z-index:2;display:flex;gap:8px;align-items:center;justify-content:flex-end;padding:10px 14px;background:#14283f;color:#fff;font:500 13px "Noto Sans KR",sans-serif}
.kr-bar span{margin-right:auto}.kr-bar button{white-space:nowrap}.kr-bar button{min-height:40px;padding:0 16px;border:1px solid #b3925c;background:#b3925c;color:#fff;font:700 13px "Noto Sans KR",sans-serif;cursor:pointer}.kr-bar button+button{background:transparent}
.kr-pages{width:210mm;margin:0 auto;transform-origin:0 0}
.kr-page{position:relative;width:210mm;height:296mm;margin:14px 0;padding:25mm 15mm 17mm;overflow:hidden;background:#fff;color:#2f3a45;font:400 9pt/1.5 "Noto Sans KR",sans-serif;word-break:keep-all;overflow-wrap:anywhere;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.kr-head{position:absolute;left:15mm;right:15mm;top:9mm;height:10mm;display:flex;align-items:center;gap:8px;border-bottom:1.2pt solid #14283f;font-size:8pt;color:#14283f}
.kr-mark{font:700 15pt/1 "Playfair Display",Georgia,serif;color:#14283f}.kr-mark span{color:#b3925c}.kr-head b{font-weight:700}.kr-head em{margin-left:auto;font-style:normal;color:#5d6a76}
.kr-foot{position:absolute;left:15mm;right:15mm;bottom:8mm;display:flex;justify-content:space-between;border-top:.5pt solid #c9d0d7;padding-top:4px;font-size:7.5pt;color:#5d6a76}
.kr-body{height:100%}.kr-h2.inline{margin-top:7mm}.compact .kr-table td{padding-top:.6mm;padding-bottom:.6mm;line-height:1.4}.compact .kr-table th{padding-top:.8mm;padding-bottom:.8mm}.compact .kr-h3{margin:3mm 0 1.1mm}.compact .kr-h2+.kr-h3{margin-top:0}.kr-h2{margin:0 0 3mm;font-size:14pt;line-height:1.3;color:#14283f;font-weight:800}.kr-h2 span{margin-right:7px;color:#b3925c}
.kr-title{margin:0 0 4mm;padding:5mm 6mm;background:#14283f;color:#fff}.kr-title p{margin:0;color:#d8bf92;font-size:9pt}.kr-title h1{margin:1mm 0 2.5mm;font-size:21pt;line-height:1.25;color:#fff;font-weight:800;letter-spacing:-.3px}.kr-title div{display:flex;flex-wrap:wrap;gap:1mm 6mm;font-size:8.5pt;color:#e3e8ee}
.kr-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:2.5mm;margin-bottom:1mm}.kr-cards>div{padding:3mm 4mm;border:.7pt solid #c9d0d7;border-top:2pt solid #14283f}.kr-cards .wide{grid-column:1/-1;border-top-color:#b3925c}.kr-cards small{display:block;font-size:8pt;color:#5d6a76}.kr-cards b{font-size:19pt;line-height:1.3;color:#14283f;font-weight:800;margin-right:5px}.kr-cards em{font-size:10pt;font-style:normal;margin-left:2px}
.kr-h3{margin:4mm 0 1.6mm;font-size:10.5pt;line-height:1.35;color:#14283f;font-weight:700}.kr-h3 small{margin-left:7px;font-size:7.5pt;font-weight:400;color:#5d6a76}.kr-h2+.kr-h3,.kr-two .kr-h3{margin-top:1mm}
.kr-line,.kr-rules{display:grid;grid-template-columns:repeat(6,1fr);border:.7pt solid #c9d0d7}.kr-rules{grid-template-columns:repeat(5,1fr)}.kr-line>div,.kr-rules>div{padding:2mm 2mm;border-left:.5pt solid #dfe4e8}.kr-line>div:first-child,.kr-rules>div:first-child{border-left:0}.kr-line small,.kr-rules small{display:block;font-size:7.5pt;color:#5d6a76}.kr-line b{display:block;font-size:8pt;line-height:1.45;color:#14283f}.kr-rules b{font-size:9.5pt;color:#14283f}
.kr-facts,.kr-table{width:100%;border-collapse:collapse;border-top:1.2pt solid #14283f;border-bottom:.7pt solid #14283f}.kr-facts th{width:33mm;text-align:left;color:#14283f;font-weight:600;background:#f4f6f8}.kr-facts th,.kr-facts td{padding:1.5mm 2.5mm;border-bottom:.4pt solid #dfe4e8;vertical-align:top}
.kr-table th{padding:1.3mm 1.8mm;background:#eef1f4;color:#14283f;font-size:8pt;font-weight:700;text-align:left;border-bottom:.7pt solid #14283f}.kr-table td{padding:1.15mm 1.8mm;border-bottom:.4pt solid #dfe4e8;font-size:8.5pt;line-height:1.45;vertical-align:top}.kr-table tr.total td{font-weight:700;color:#14283f;background:#faf7f1}
.kr-table.num td,.kr-table.num th{text-align:right;font-variant-numeric:tabular-nums}.kr-table.num td:first-child,.kr-table.num th:first-child{text-align:left}.kr-table.small td{font-size:8pt;padding:.9mm 1.5mm}.kr-table.pay td:nth-child(3){font-weight:600;color:#14283f}.kr-table.opt td:nth-child(even),.kr-table.opt th:nth-child(even),.kr-table.pair td:last-child,.kr-table.pair th:last-child{text-align:right;font-variant-numeric:tabular-nums}.kr-table.special td{font-size:7.9pt}.kr-table.reg td:first-child,.kr-table.sched td:first-child,.kr-table.pay td:first-child{font-weight:600;color:#14283f}
.kr-two{display:grid;grid-template-columns:1fr 1fr;gap:6mm}.kr-list{margin:0;padding:0 0 0 4mm;list-style:disc}.kr-list li{margin:0 0 .9mm;font-size:8.6pt;line-height:1.5}.kr-list.tight li{margin-bottom:.4mm;font-size:8.2pt}.kr-list li::marker{color:#b3925c}.kr-p{margin:0;font-size:8.7pt}.kr-mini{margin:1.5mm 0 1mm;font-size:8pt;font-weight:600;color:#14283f}
.kr-ref{display:inline-block;padding:0 3px;font:600 6.8pt/1.5 "Noto Sans KR",sans-serif;font-style:normal;color:#8a6b35;background:#f7f1e6;white-space:nowrap}.kr-ref.api{color:#47586a;background:#edf1f4}.kr-need{color:#a33a2c;font-weight:600}.kr-sub{font-size:7.8pt;color:#54616d}.kr-diff{color:#a33a2c}
.kr-alert{margin:0 0 3mm;padding:2.5mm 4mm;border:1pt solid #a33a2c;background:#fdf5f3}.kr-alert b{color:#a33a2c}.kr-alert p{margin:.5mm 0 0;font-size:8.4pt}
.kr-tag{display:inline-block;padding:0 5px;font-size:7.5pt;font-weight:700;color:#fff;background:#14283f}.kr-tag.off{color:#47586a;background:#e6eaee}.kr-legend{margin:0;padding:2mm 3mm;background:#f4f6f8;font-size:8pt}
.kr-checks{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}.kr-check{padding:3mm;border:.7pt solid #c9d0d7;border-top:2pt solid #14283f}.kr-check h3{margin:0 0 1.5mm;font-size:10pt;color:#14283f}.kr-check ul{margin:0;padding:0;list-style:none}.kr-check li{position:relative;padding:0 0 1.4mm 5mm;font-size:8.3pt;line-height:1.5}.kr-check li:before{content:"";position:absolute;left:0;top:1mm;width:2.8mm;height:2.8mm;border:.8pt solid #14283f}
.kr-opinion{margin-top:4mm;border:1pt solid #14283f}.kr-opinion h2{margin:0;padding:2mm 4mm;background:#14283f;color:#fff;font-size:11.5pt}.kr-opinion>div{display:grid;grid-template-columns:1fr 1fr}.kr-opinion section{padding:3mm 4mm}.kr-opinion .view{background:#fbf7ef;border-left:.7pt solid #d8c6a3}.kr-opinion h4{margin:0 0 1.5mm;font-size:9pt;color:#14283f}.kr-opinion .view h4{color:#8a6b35}.kr-opinion>p{margin:0;padding:2mm 4mm;border-top:.5pt solid #c9d0d7;font-size:8.2pt;font-weight:600}.kr-note{margin:2.5mm 0 0;font-size:7.4pt;line-height:1.5;color:#5d6a76}
@media print{@page{size:A4 portrait;margin:0}html,body{margin:0!important;padding:0!important;background:#fff!important}body>*:not(#krei-report){display:none!important}body #krei-report,body #krei-report *{visibility:visible!important}#krei-report{min-height:0!important;overflow:visible!important;background:#fff!important}.kr-bar{display:none!important}.kr-pages{transform:none!important;margin:0!important;height:auto!important}.kr-page{margin:0!important;break-after:page;break-inside:avoid}.kr-page:last-child{break-after:auto}.ios .kr-page{height:279mm;padding-top:16mm;padding-bottom:9mm}.ios .kr-head{top:0}.ios .kr-foot{bottom:0}}
`;

 function layout(host,sections,name){
   // 기본 배치로 7쪽을 넘으면 표 간격을 줄이고, 그래도 넘으면 이어지는 쪽의 남은 공간에서 다음 장을 시작합니다.
   for(const mode of [{},{compact:true},{compact:true,flow:true}]){
     host.replaceChildren();host.classList.toggle("compact",Boolean(mode.compact));
     const count=place(host,sections,name,Boolean(mode.flow));
     if(count<=7||mode.flow)return count;
   }
 }
 function place(host,sections,name,flow){
   let body=null,spilled=false;
   const newPage=(index,title,more)=>{
     const page=document.createElement("article");page.className="kr-page";
     page.innerHTML='<div class="kr-head"><span class="kr-mark">K<span>R</span>I</span><b>한국부동산투자연구회 KREI</b><span>청약 분석 리포트</span><em>'+esc(name)+'</em></div><div class="kr-body"></div><div class="kr-foot"><span>출처: 입주자모집공고 원문 · 한국부동산원 청약홈</span><span class="kr-no"></span></div>';
     host.append(page);body=page.querySelector(".kr-body");
     const h=document.createElement("h2");h.className="kr-h2";h.innerHTML="<span>"+(index+1)+"</span>"+esc(title)+(more?" (계속)":"");body.append(h);
   };
   const over=()=>body.scrollHeight>body.clientHeight;
   const filled=()=>{const b=body.getBoundingClientRect(),l=body.lastElementChild.getBoundingClientRect();return (l.bottom-b.top)/b.height};
   sections.forEach((s,index)=>{
     if(flow&&spilled&&filled()<.62&&index<sections.length-1){const h=document.createElement("h2");h.className="kr-h2 inline";h.innerHTML="<span>"+(index+1)+"</span>"+esc(s.title);body.append(h)}
     else newPage(index,s.title,false);
     spilled=false;
     s.blocks.forEach(html=>{
       const box=document.createElement("template");box.innerHTML=html;
       [...box.content.children].forEach(node=>{
         body.append(node);if(!over())return;
         const rows=node.matches("table")&&node.tBodies[0]?[...node.tBodies[0].rows]:[];
         let moved=[];
         if(rows.length>4){while(rows.length>2&&over()){const r=rows.pop();r.remove();moved.unshift(r)}if(over()||moved.length===0){node.tBodies[0].append(...moved);moved=[]}}
         if(moved.length){
           const rest=node.cloneNode(true);rest.tBodies[0].replaceChildren(...moved);
           newPage(index,s.title,true);spilled=true;body.append(rest);return;
         }
         const prev=node.previousElementSibling,heading=prev&&prev.classList.contains("kr-h3")?prev:null;
         node.remove();if(heading)heading.remove();
         newPage(index,s.title,true);spilled=true;if(heading)body.append(heading);body.append(node);
       });
     });
   });
   const pages=[...host.children];pages.forEach((p,i)=>{p.querySelector(".kr-no").textContent=(i+1)+" / "+pages.length});
   return pages.length;
 }

 let openState=null;
 function close(){if(!openState)return;openState.root.remove();openState.style.remove();document.title=openState.title;document.documentElement.classList.remove("krei-report-open");scrollTo({top:openState.scroll,behavior:"instant"});removeEventListener("resize",openState.fit);removeEventListener("keydown",openState.key);openState.focus?.focus?.({preventScroll:true});openState=null}
 async function open({detail,models,parsed,fileName,autoPrint=true}){
   close();
   const focus=document.activeElement;
   const d=detail||{},list=Array.isArray(models)?models:[],x=parsed?extractNotice(parsed,d,list):null,now=new Date();
   const date=now.getFullYear()+"."+String(now.getMonth()+1).padStart(2,"0")+"."+String(now.getDate()).padStart(2,"0");
   const style=document.createElement("style");style.textContent=CSS;document.head.append(style);
   const root=document.createElement("div");root.id="krei-report";root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label","KREI 청약 분석 리포트");root.lang="ko";
   // iOS는 @page 여백 0을 무시하고 자체 여백을 넣습니다. 쪽 높이를 줄이지 않으면 바닥글이 다음 장으로 넘어가 빈 쪽이 생깁니다.
   root.classList.toggle("ios",/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1));
   root.innerHTML='<div class="kr-bar"><span>인쇄 창에서 “PDF로 저장”을 선택하세요.</span><button type="button" class="kr-save">PDF 저장</button><button type="button" class="kr-close">닫기</button></div><div class="kr-pages"></div>';
   const state={root,style,title:document.title,scroll:scrollY,focus};
   document.body.append(root);document.documentElement.classList.add("krei-report-open");scrollTo({top:0,behavior:"instant"});
   openState=state;
   const pages=root.querySelector(".kr-pages");
   const sections=buildSections(d,list,x,{date,fileName:fileName||"입주자모집공고"});
   try{await Promise.race([Promise.all(["400","600","700","800"].map(w=>document.fonts.load(w+' 12px "Noto Sans KR"',"청약 분석 0123"))).then(()=>document.fonts.ready),new Promise(r=>setTimeout(r,4000))])}catch{}
   const count=layout(pages,sections,str(d.HOUSE_NM));
   const height=pages.offsetHeight,width=pages.offsetWidth;
   state.fit=()=>{const scale=Math.min(1,(root.clientWidth-16)/width);pages.style.transform=scale<1?"scale("+scale+")":"";pages.style.margin=scale<1?"0 0 0 8px":"";pages.style.height=scale<1?height*scale+"px":""};
   state.key=e=>{if(e.key==="Escape")close()};
   state.fit();scrollTo({top:0,behavior:"instant"});addEventListener("resize",state.fit);addEventListener("keydown",state.key);
   document.title="KREI_청약분석리포트_"+(str(d.HOUSE_NM)||"공고").replace(/[\\/:*?"<>|\s]+/g,"_")+"_"+date.replace(/\./g,"");
   root.querySelector(".kr-close").addEventListener("click",close);
   const save=root.querySelector(".kr-save");save.addEventListener("click",()=>window.print());save.focus();
   if(autoPrint)setTimeout(()=>window.print(),150);
   return {pages:count,extracted:x};
 }
 window.KREIReport={open,close,extract:extractNotice,crossCheck};
})();
