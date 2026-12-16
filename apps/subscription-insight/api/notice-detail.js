export default async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow","GET"); return res.status(405).json({message:"GET 요청만 지원합니다."}); }
  const key=process.env.DATA_GO_KR_SERVICE_KEY;
  if(!key)return res.status(503).json({message:"서버에 공공데이터포털 인증키가 등록되지 않았습니다."});
  const houseManageNo=String(req.query.houseManageNo||"").trim(), pblancNo=String(req.query.pblancNo||"").trim();
  if(!houseManageNo||!pblancNo||houseManageNo.length>30||pblancNo.length>30)return res.status(400).json({message:"공고 식별정보가 올바르지 않습니다."});
  const base="https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/";
  async function get(path){
    const q=new URLSearchParams({serviceKey:key,page:"1",perPage:"100",returnType:"JSON"});
    q.set("cond[HOUSE_MANAGE_NO::EQ]",houseManageNo);q.set("cond[PBLANC_NO::EQ]",pblancNo);
    const r=await fetch(base+path+"?"+q.toString(),{headers:{Accept:"application/json"}});
    const j=await r.json();if(!r.ok)throw new Error(j?.message||"청약홈 API 오류");
    return j;
  }
  try{
    const [d,m]=await Promise.all([get("getAPTLttotPblancDetail"),get("getAPTLttotPblancMdl")]);
    const detail=Array.isArray(d.data)?d.data[0]:(d.data?.[0]||d.response?.body?.items?.item?.[0]||{});
    const models=Array.isArray(m.data)?m.data:(Array.isArray(m.response?.body?.items?.item)?m.response.body.items.item:[]);
    if(!Object.keys(detail).length)return res.status(404).json({message:"해당 공고 상세정보를 찾지 못했습니다."});
    res.setHeader("Cache-Control","s-maxage=300, stale-while-revalidate=600");
    res.setHeader("X-Content-Type-Options","nosniff");
    return res.status(200).json({detail,models,source:"한국부동산원 청약홈"});
  }catch(e){return res.status(502).json({message:"공고 상세 API 조회에 실패했습니다. 인증키와 공고 식별정보를 확인해 주세요."});}
}