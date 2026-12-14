#!/usr/bin/env python3
"""Download official MOLIT apartment sale transaction XML by district/month."""
import argparse,csv,json,os,sys,time,urllib.error,urllib.parse,urllib.request,xml.etree.ElementTree as ET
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
    req=urllib.request.Request(build_request_url(service_key,lawd_cd,deal_ymd,page_no,num_rows),headers={"User-Agent":"Mozilla/5.0 (compatible; KREI-JOURNAL/1.1)","Accept":"application/xml,text/xml,*/*","Connection":"close"})
    last=None
    for attempt in range(1,attempts+1):
        try:
            with urllib.request.urlopen(req,timeout=60) as response: return response.read()
        except urllib.error.HTTPError as exc:
            body=exc.read()
            raise RuntimeError(f"HTTP {exc.code}: {body[:500].decode('utf-8',errors='replace')}") from exc
        except (urllib.error.URLError,TimeoutError,RemoteDisconnected,ConnectionError) as exc:
            last=exc
            if attempt==attempts: break
            delay=min(2**(attempt-1),16)
            print(f"Temporary connection failure {lawd_cd} page {page_no}; retry {attempt}/{attempts-1} in {delay}s: {exc}",file=sys.stderr,flush=True)
            time.sleep(delay)
    raise RuntimeError(f"connection failed after {attempts} attempts: {last}") from last

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument("--month",required=True); p.add_argument("--codes",type=Path,required=True); p.add_argument("--output-dir",type=Path,required=True); p.add_argument("--num-rows",type=int,default=1000); a=p.parse_args()
    if len(a.month)!=6 or not a.month.isdigit() or not 1<=int(a.month[4:])<=12: raise SystemExit("ERROR: --month must be a valid YYYYMM")
    if not 1<=a.num_rows<=1000: raise SystemExit("ERROR: --num-rows must be between 1 and 1000")
    key=os.environ.get("MOLIT_SERVICE_KEY","").strip()
    if not key: raise SystemExit("ERROR: set MOLIT_SERVICE_KEY as a GitHub Actions secret/environment variable")
    try: districts=read_codes(a.codes)
    except (OSError,ValueError) as exc: raise SystemExit(f"ERROR: {exc}")
    outdir=a.output_dir/a.month; outdir.mkdir(parents=True,exist_ok=True); manifest=[]; failures=[]
    for idx,(code,name) in enumerate(districts,1):
        page=1; total=None; saved=0
        while total is None or saved<total:
            try:
                payload=fetch_page(key,code,a.month,page,a.num_rows); root=ET.fromstring(payload)
                result=root.findtext(".//header/resultCode"); msg=root.findtext(".//header/resultMsg","")
                if result not in ("00","000"): raise RuntimeError(f"API result {result}: {msg}")
                total=int(root.findtext(".//body/totalCount","0")); items=root.findall(".//body/items/item")
                if not items: break
                filename=f"{code}_page_{page:04d}.xml"; (outdir/filename).write_bytes(payload); saved+=len(items)
                manifest.append({"lawd_cd":code,"region_name":name,"deal_ymd":a.month,"page":page,"item_count":len(items),"total_count":total,"raw_file":filename,"result_code":result})
                page+=1
                if saved<total: time.sleep(.25)
            except (urllib.error.URLError,TimeoutError,RemoteDisconnected,ConnectionError,ET.ParseError,ValueError,RuntimeError) as exc:
                failures.append(f"{code} ({name}) page {page}: {exc}"); break
        if idx%25==0 or idx==len(districts): print(f"Processed {idx}/{len(districts)} districts; saved {len(manifest)} page(s); failures {len(failures)}.",flush=True)
        time.sleep(.1)
    (outdir/"manifest.json").write_text(json.dumps({"month":a.month,"district_count":len(districts),"records":manifest,"failures":failures},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"Saved {len(manifest)} page(s); failures: {len(failures)}; output: {outdir}")
    if failures: print("\n".join(failures),file=sys.stderr); raise SystemExit(1)
if __name__=="__main__": main()
