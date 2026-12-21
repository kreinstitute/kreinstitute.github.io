#!/usr/bin/env python3
"""Download official MOLIT apartment sale transaction XML by district/month."""
import argparse, csv, json, os, sys, time, urllib.error, urllib.parse, urllib.request, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.client import RemoteDisconnected
from pathlib import Path
ENDPOINT="https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
MAX_ATTEMPTS=5

def read_codes(path):
    codes=[]
    with path.open(encoding="utf-8-sig",newline="") as h:
        reader=csv.DictReader(h)
        if not {"lawd_cd","region_name"}.issubset(reader.fieldnames or []): raise ValueError("codes CSV must contain lawd_cd,region_name columns")
        for row in reader:
            code=(row.get("lawd_cd") or "").strip(); name=(row.get("region_name") or "").strip()
            if not code and not name: continue
            if len(code)!=5 or not code.isdigit() or not name: raise ValueError(f"invalid district row: {row}")
            codes.append((code,name))
    if not codes: raise ValueError("no district codes provided")
    if len({c for c,_ in codes})!=len(codes): raise ValueError("duplicate lawd_cd values")
    return codes

def normalize_service_key(value):
    return urllib.parse.unquote(value.strip())

def build_request_url(service_key,lawd_cd,deal_ymd,page_no,num_rows):
    params=urllib.parse.urlencode({"serviceKey":normalize_service_key(service_key),"LAWD_CD":lawd_cd,"DEAL_YMD":deal_ymd,"pageNo":page_no,"numOfRows":num_rows})
    return ENDPOINT+"?"+params

def fetch_page(service_key,lawd_cd,deal_ymd,page_no,num_rows,attempts=MAX_ATTEMPTS):
    req=urllib.request.Request(build_request_url(service_key,lawd_cd,deal_ymd,page_no,num_rows),headers={"User-Agent":"Mozilla/5.0 (compatible; KREI-JOURNAL/1.2)","Accept":"application/xml,text/xml,*/*","Connection":"close"})
    last=None
    for attempt in range(1,attempts+1):
        try:
            with urllib.request.urlopen(req,timeout=45) as response: return response.read()
        except urllib.error.HTTPError as exc:
            body=exc.read()
            if exc.code not in (408,429,500,502,503,504):
                raise RuntimeError(f"HTTP {exc.code}: {body[:500].decode('utf-8',errors='replace')}") from exc
            last=RuntimeError(f"HTTP {exc.code}: {body[:300].decode('utf-8',errors='replace')}")
        except (urllib.error.URLError,TimeoutError,RemoteDisconnected,ConnectionError) as exc:
            last=exc
            if attempt==attempts: break
            delay=min(2**(attempt-1),16)
            print(f"Temporary connection failure {lawd_cd} page {page_no}; retry {attempt}/{attempts-1} in {delay}s: {exc}",file=sys.stderr,flush=True)
            time.sleep(delay)
    raise RuntimeError(f"connection failed after {attempts} attempts: {last}") from last

def fetch_district(service_key,code,name,month,output_dir,num_rows):
    page=1; total=None; saved=0; page_records=[]
    while total is None or saved<total:
        payload=fetch_page(service_key,code,month,page,num_rows); root=ET.fromstring(payload)
        result=(root.findtext(".//header/resultCode") or "").strip()
        msg=(root.findtext(".//header/resultMsg") or "").strip()
        if result not in ("00","000"): raise RuntimeError(f"API result {result}: {msg}")
        total=int(root.findtext(".//body/totalCount","0")); items=root.findall(".//body/items/item")
        if not items:
            if total: raise RuntimeError(f"API returned no items although totalCount={total}")
            return {"lawd_cd":code,"region_name":name,"status":"no_data","total_count":0,"item_count":0,"page_count":0,"records":[]}
        filename=f"{code}_page_{page:04d}.xml"; (output_dir/filename).write_bytes(payload)
        saved+=len(items)
        page_records.append({"lawd_cd":code,"region_name":name,"deal_ymd":month,"page":page,"item_count":len(items),"total_count":total,"raw_file":filename,"result_code":result})
        page+=1
        if saved<total: time.sleep(.2)
    if saved!=total: raise RuntimeError(f"received {saved} items but API totalCount={total}")
    return {"lawd_cd":code,"region_name":name,"status":"collected","total_count":total,"item_count":saved,"page_count":len(page_records),"records":page_records}

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument("--month",required=True); p.add_argument("--codes",type=Path,required=True); p.add_argument("--output-dir",type=Path,required=True); p.add_argument("--num-rows",type=int,default=1000); p.add_argument("--workers",type=int,default=6,help="Concurrent district requests (1-12)"); a=p.parse_args()
    if len(a.month)!=6 or not a.month.isdigit() or not 1<=int(a.month[4:])<=12: raise SystemExit("ERROR: --month must be a valid YYYYMM")
    if not 1<=a.num_rows<=1000: raise SystemExit("ERROR: --num-rows must be between 1 and 1000")
    if not 1<=a.workers<=12: raise SystemExit("ERROR: --workers must be between 1 and 12")
    key=os.environ.get("MOLIT_SERVICE_KEY","").strip()
    if not key: raise SystemExit("ERROR: set MOLIT_SERVICE_KEY as a GitHub Actions secret/environment variable")
    try: districts=read_codes(a.codes)
    except (OSError,ValueError) as exc: raise SystemExit(f"ERROR: {exc}") from exc
    outdir=a.output_dir/a.month; outdir.mkdir(parents=True,exist_ok=True); results=[]
    with ThreadPoolExecutor(max_workers=a.workers) as executor:
        futures={executor.submit(fetch_district,key,code,name,a.month,outdir,a.num_rows):(code,name) for code,name in districts}
        for idx,future in enumerate(as_completed(futures),1):
            code,name=futures[future]
            try: results.append(future.result())
            except Exception as exc: results.append({"lawd_cd":code,"region_name":name,"status":"failed","total_count":None,"item_count":0,"page_count":0,"records":[],"error":str(exc)})
            if idx%25==0 or idx==len(districts):
                print(f"Processed {idx}/{len(districts)}; with data {sum(x['status']=='collected' for x in results)}; no data {sum(x['status']=='no_data' for x in results)}; failed {sum(x['status']=='failed' for x in results)}.",flush=True)
    results.sort(key=lambda x:x["lawd_cd"]); records=[r for x in results for r in x["records"]]
    failures=[f"{x['lawd_cd']} ({x['region_name']}): {x.get('error','unknown error')}" for x in results if x["status"]=="failed"]
    manifest={"month":a.month,"district_count":len(districts),"workers":a.workers,"districts":[{k:v for k,v in x.items() if k!="records"} for x in results],"records":records,"failures":failures}
    (outdir/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"Saved {len(records)} XML page(s); with data {sum(x['status']=='collected' for x in results)}; no data {sum(x['status']=='no_data' for x in results)}; failures {len(failures)}; output {outdir}")
    if failures: print("\n".join(failures),file=sys.stderr); raise SystemExit(1)
if __name__=="__main__": main()
