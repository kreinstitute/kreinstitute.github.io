(() => {
"use strict";
const $=id=>document.getElementById(id);
const loginPanel=$("login-panel"),dashboard=$("dashboard"),loginMessage=$("login-message"),configMessage=$("admin-config-message");
let supabase=null,session=null,adminEmail="",policyLoaded=false;
window.KREI_ADMIN={token:async()=>{const {data}=await supabase.auth.getSession();return data.session?.access_token||null;}};
function say(el,text,kind=""){el.textContent=text;el.className="admin-message"+(kind?" "+kind:"");}
async function verify(token){
 const r=await fetch("/api/admin-status",{headers:{Authorization:"Bearer "+token},cache:"no-store"});
 const d=await r.json().catch(()=>({}));
 if(!r.ok||!d.authorized)throw new Error(d.error==="ADMIN_FORBIDDEN"?"이 계정은 관리자 권한이 없습니다.":"관리자 인증을 확인하지 못했습니다.");
 return d;
}
function showAdmin(ok,email=""){
 loginPanel.classList.toggle("admin-hidden",ok);dashboard.classList.toggle("admin-hidden",!ok);
 $("admin-email-label").textContent=email;
 if(ok&&!policyLoaded&&window.KREI_POLICY_ADMIN){policyLoaded=true;window.KREI_POLICY_ADMIN.load();window.KREI_JOURNAL_ADMIN?.load();}
}
async function init(){
 try{
  const r=await fetch("/api/member-config",{cache:"no-store"}),cfg=await r.json();
  if(!r.ok||!cfg.enabled||!window.supabase?.createClient)throw new Error("Supabase 인증 설정이 준비되지 않았습니다.");
  supabase=window.supabase.createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  const {data,error}=await supabase.auth.getSession();if(error)throw error;session=data.session;
  if(session){const a=await verify(session.access_token);adminEmail=a.email;showAdmin(true,a.email)}
  else showAdmin(false);
  supabase.auth.onAuthStateChange(async(_event,next)=>{session=next; if(!next){showAdmin(false);return;}try{const a=await verify(next.access_token);adminEmail=a.email;showAdmin(true,a.email)}catch(e){await supabase.auth.signOut();showAdmin(false);say(loginMessage,e.message,"error")}});
  configMessage.textContent="관리자 인증 서비스 연결 완료.";
 }catch(e){say(configMessage,e.message,"error")}
}
$("admin-login-form").addEventListener("submit",async e=>{
 e.preventDefault();if(!supabase)return;
 const email=$("admin-email").value.trim().toLowerCase(),password=$("admin-password").value;
 const button=e.currentTarget.querySelector("button");
 button.disabled=true;say(loginMessage,"로그인하고 있습니다.");
 try{const {error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error;$("admin-password").value="";}
 catch(err){console.error("KREI admin login failed:",err);say(loginMessage,"로그인하지 못했습니다. 이메일과 비밀번호를 확인해 주세요.","error")}
 finally{button.disabled=false}
});
$("admin-logout").addEventListener("click",async()=>{await supabase?.auth.signOut();session=null;showAdmin(false);say(loginMessage,"로그아웃했습니다.")});
document.querySelectorAll("[data-dataset]").forEach(button=>button.addEventListener("click",async()=>{
 if(!session||button.disabled)return;
 const dataset=button.dataset.dataset,month=$("collection-month").value.replace("-","");
 if(dataset!=="reb"&&month&&!/^\d{6}$/.test(month)){say($("dispatch-message"),"계약년월을 확인해 주세요.","error");return;}
 const label={sale:"매매",rent:"전월세",reb:"가격지수"}[dataset];
 if(!confirm(label+" 수집 작업을 실행할까요?"))return;
 button.disabled=true;say($("dispatch-message"),label+" 수집 작업을 접수하고 있습니다.");
 try{
  const r=await fetch("/api/admin-dispatch",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({dataset,month}),cache:"no-store"});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.error==="ADMIN_DISPATCH_NOT_CONFIGURED"?"서버에 GitHub Actions 토큰 설정이 필요합니다.":d.error||"작업 접수 실패");
  say($("dispatch-message"),label+" 수집 실행 요청이 접수됐어. 완료 여부는 GitHub Actions 실행 결과에서 확인해야 해.","success");
 }catch(err){say($("dispatch-message"),err.message||"작업을 접수하지 못했습니다.","error")}
 finally{button.disabled=false;}
}));
function monthNumber(value){
 const match=String(value||"").match(/^(\d{4})-(0[1-9]|1[0-2])$/);
 return match?Number(match[1])*12+Number(match[2])-1:null;
}
document.querySelectorAll("[data-backfill]").forEach(button=>button.addEventListener("click",async()=>{
 if(!session||button.disabled)return;
 const start=$("archive-start-month").value,end=$("archive-end-month").value;
 const first=monthNumber(start),last=monthNumber(end);
 if(first===null||last===null||last<first){say($("backfill-message"),"시작 월과 종료 월을 올바르게 선택해 주세요.","error");return;}
 if(last-first+1>252){say($("backfill-message"),"한 번에 최대 21년(252개월) 범위까지 요청할 수 있어요.","error");return;}
 const today=new Date();const previousMonth=new Date(today.getFullYear(),today.getMonth(),1);previousMonth.setMonth(previousMonth.getMonth()-1);
 const latestCompleted=previousMonth.getFullYear()*12+previousMonth.getMonth();
 if(last>latestCompleted){say($("backfill-message"),"완료된 계약월까지만 수집할 수 있어요. 최신 대상월은 "+previousMonth.getFullYear()+"-"+String(previousMonth.getMonth()+1).padStart(2,"0")+"입니다.","error");return;}
 const dataset=button.dataset.backfill;
 const startMonth=start.replace("-",""),endMonth=end.replace("-","");
 const label=dataset==="sale"?"매매":"전월세";
 if(!confirm(label+" "+start+"부터 "+end+"까지 과거 자료를 수집할까요? 3개월 단위로 나누어 자동 진행하며, 한 구간이 실패하면 후속 구간은 중단됩니다."))return;
 button.disabled=true;say($("backfill-message"),label+" 과거자료 "+start+"~"+end+" 수집을 접수하고 있습니다. 3개월 단위로 자동 이어 실행됩니다.");
 try{
  const r=await fetch("/api/admin-dispatch",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({dataset:dataset+"-history",startMonth,endMonth,autoContinue:true}),cache:"no-store"});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.error==="ADMIN_DISPATCH_NOT_CONFIGURED"?"서버에 GitHub Actions 토큰 설정이 필요합니다.":d.error||"과거 자료 적재 요청 실패");
  say($("backfill-message"),label+" "+start+"~"+end+" 전체 기간 적재가 접수됐어. 3개월 단위로 자동 진행되며 실패 구간에서 멈춰.","success");
 }catch(err){say($("backfill-message"),err.message||"과거 자료 적재 요청을 접수하지 못했습니다.","error")}
 finally{button.disabled=false;}
}));
init();
})();