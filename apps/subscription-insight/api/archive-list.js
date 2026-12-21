import { createHash, createHmac } from "node:crypto";

function send(res,status,body){return res.status(status).json(body);}
function sha(value){return createHash("sha256").update(value).digest("hex");}
function hmac(key,value){return createHmac("sha256",key).update(value).digest();}
function r2Config(){
  const account=String(process.env.R2_ACCOUNT_ID||"").trim();
  const bucket=String(process.env.R2_BUCKET||"").trim();
  const access=String(process.env.R2_ACCESS_KEY_ID||"").trim();
  const secret=String(process.env.R2_SECRET_ACCESS_KEY||"").trim();
  if(!account||!bucket||!access||!secret)return null;
  return {account,bucket,access,secret};
}
async function signedGet(config,canonicalUri,canonicalQuery=""){
  const host=config.account+".r2.cloudflarestorage.com";
  const now=new Date();
  const amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,"");
  const dateStamp=amzDate.slice(0,8);
  const payloadHash=sha("");
  const canonicalHeaders="host:"+host+"\n"+"x-amz-content-sha256:"+payloadHash+"\n"+"x-amz-date:"+amzDate+"\n";
  const signedHeaders="host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest=["GET",canonicalUri,canonicalQuery,canonicalHeaders,signedHeaders,payloadHash].join("\n");
  const scope=dateStamp+"/auto/s3/aws4_request";
  const stringToSign=["AWS4-HMAC-SHA256",amzDate,scope,sha(canonicalRequest)].join("\n");
  const kDate=hmac(Buffer.from("AWS4"+config.secret,"utf8"),dateStamp);
  const kRegion=hmac(kDate,"auto"),kService=hmac(kRegion,"s3"),kSigning=hmac(kService,"aws4_request");
  const signature=createHmac("sha256",kSigning).update(stringToSign).digest("hex");
  const authorization="AWS4-HMAC-SHA256 Credential="+config.access+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature;
  return fetch("https://"+host+canonicalUri+(canonicalQuery?"?"+canonicalQuery:""),{
    headers:{Authorization:authorization,"X-Amz-Date":amzDate,"X-Amz-Content-Sha256":payloadHash}
  });
}
function decodeXml(value){return String(value||"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'");}
function xmlValue(text,tag){const m=text.match(new RegExp("<"+tag+">(.*?)</"+tag+">","s"));return m?decodeXml(m[1]):"";}
export default async function handler(req,res){
  res.setHeader("Cache-Control","public, max-age=60, s-maxage=60");
  res.setHeader("X-Content-Type-Options","nosniff");
  const origin=req.headers.origin||"";
  const allowed=["https://kreinstitute.github.io","https://krei-subscription-insight.vercel.app"];
  if(allowed.includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
  if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");return res.status(204).end();}
  if(req.method!=="GET")return send(res,405,{error:"METHOD_NOT_ALLOWED"});
  const dataset=String(req.query.dataset||"");
  if(!["sale","rent"].includes(dataset))return send(res,400,{error:"INVALID_DATASET"});
  const config=r2Config();if(!config)return send(res,503,{error:"ARCHIVE_NOT_CONFIGURED"});
  try{
    const prefix="molit/"+dataset+"/";
    const uri="/"+config.bucket;
    const query="list-type=2&max-keys=1000&prefix="+encodeURIComponent(prefix);
    const response=await signedGet(config,uri,query);
    if(!response.ok){console.error("R2 archive list failed:",response.status);return send(res,502,{error:"ARCHIVE_LIST_FAILED"});}
    const xml=await response.text();
    const months=[];
    for(const match of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)){
      const entry=match[1],key=xmlValue(entry,"Key");
      const found=key.match(new RegExp("^molit/"+dataset+"/(\\d{4})/(\\d{6})\\.csv\\.gz$"));
      if(!found)continue;
      months.push({month:found[2],year:Number(found[1]),compressedBytes:Number(xmlValue(entry,"Size")||0),lastModified:xmlValue(entry,"LastModified")||null});
    }
    months.sort((a,b)=>b.month.localeCompare(a.month));
    const totalCompressedBytes=months.reduce((sum,item)=>sum+item.compressedBytes,0);\n    return send(res,200,{dataset,count:months.length,totalCompressedBytes,months,source:"KREI verified monthly MOLIT archive"});
  }catch(error){console.error("Archive list error:",error?.message||"unknown");return send(res,502,{error:"ARCHIVE_LIST_FAILED"});}
}