import { createHash, createHmac } from "node:crypto";

function sha(value){return createHash("sha256").update(value).digest("hex");}
function hmac(key,value){return createHmac("sha256",key).update(value).digest();}
function json(res,status,body){return res.status(status).json(body);}
function r2Config(){
  const account=String(process.env.R2_ACCOUNT_ID||"").trim(),bucket=String(process.env.R2_BUCKET||"").trim();
  const access=String(process.env.R2_ACCESS_KEY_ID||"").trim(),secret=String(process.env.R2_SECRET_ACCESS_KEY||"").trim();
  return account&&bucket&&access&&secret?{account,bucket,access,secret}:null;
}
async function signedGet(config,key){
  const host=config.account+".r2.cloudflarestorage.com";
  const uri="/"+config.bucket+"/"+key.split("/").map(encodeURIComponent).join("/");
  const now=new Date(),amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,""),dateStamp=amzDate.slice(0,8),payloadHash=sha("");
  const canonicalHeaders="host:"+host+"\n"+"x-amz-content-sha256:"+payloadHash+"\n"+"x-amz-date:"+amzDate+"\n";
  const signedHeaders="host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest=["GET",uri,"",canonicalHeaders,signedHeaders,payloadHash].join("\n");
  const scope=dateStamp+"/auto/s3/aws4_request";
  const stringToSign=["AWS4-HMAC-SHA256",amzDate,scope,sha(canonicalRequest)].join("\n");
  const kDate=hmac(Buffer.from("AWS4"+config.secret,"utf8"),dateStamp),kRegion=hmac(kDate,"auto"),kService=hmac(kRegion,"s3"),kSigning=hmac(kService,"aws4_request");
  const signature=createHmac("sha256",kSigning).update(stringToSign).digest("hex");
  const authorization="AWS4-HMAC-SHA256 Credential="+config.access+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature;
  return fetch("https://"+host+uri,{headers:{Authorization:authorization,"X-Amz-Date":amzDate,"X-Amz-Content-Sha256":payloadHash}});
}
export default async function handler(req,res){
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Cache-Control","public, max-age=3600, s-maxage=3600");
  const origin=req.headers.origin||"";
  const allowed=["https://kreinstitute.github.io","https://krei-subscription-insight.vercel.app"];
  if(allowed.includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
  if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET, OPTIONS");return res.status(204).end();}
  if(req.method!=="GET"){res.setHeader("Allow","GET, OPTIONS");return json(res,405,{error:"METHOD_NOT_ALLOWED"});}
  const dataset=String(req.query.dataset||""),month=String(req.query.month||"");
  if(!["sale","rent"].includes(dataset)||!/^[0-9]{4}(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2006)
    return json(res,400,{error:"INVALID_ARCHIVE_REQUEST"});
  const config=r2Config();if(!config)return json(res,503,{error:"ARCHIVE_NOT_CONFIGURED"});
  const key="molit/"+dataset+"/"+month.slice(0,4)+"/"+month+".csv.gz";
  try{
    const response=await signedGet(config,key);
    if(response.status===404)return json(res,404,{error:"ARCHIVE_MONTH_NOT_FOUND",dataset,month});
    if(!response.ok){console.error("R2 archive download failed:",response.status);return json(res,502,{error:"ARCHIVE_DOWNLOAD_FAILED"});}
    const body=Buffer.from(await response.arrayBuffer());
    res.setHeader("Content-Type","text/csv; charset=utf-8");
    res.setHeader("Content-Encoding","gzip");
    res.setHeader("Content-Disposition",'attachment; filename="krei-'+dataset+'-'+month+'.csv.gz"');
    res.setHeader("Content-Length",String(body.length));
    res.setHeader("X-Archive-Month",month);
    res.setHeader("X-Archive-Dataset",dataset);
    return res.status(200).send(body);
  }catch(error){console.error("Archive download error:",error?.message||"unknown");return json(res,502,{error:"ARCHIVE_DOWNLOAD_FAILED"});}
}