#!/usr/bin/env python3
"""Download official MOLIT apartment sale transaction XML by district/month."""
import argparse, csv, json, os, sys, threading, time, urllib.error, urllib.parse, urllib.request, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.client import IncompleteRead, RemoteDisconnected
from pathlib import Path
ENDPOINT="https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
MAX_ATTEMPTS=5
RECOVERY_DELAYS=(60,180)
MAX_RECOVERY_DISTRICTS=30

class DailyLimitError(RuntimeError):
    """The service key used up its requests for today; no request works until the limit resets."""

DAILY_LIMIT_CODE = b"LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS"
DAILY_LIMIT_MESSAGE = "daily request limit reached"
daily_limit_reached = threading.Event()

class TransientFetchError(RuntimeError):
    """A district request failed only because of temporary connection or server errors."""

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
        if daily_limit_reached.is_set(): raise DailyLimitError(DAILY_LIMIT_MESSAGE)
        try:
            with urllib.request.urlopen(req,timeout=45) as response: return response.read()
        except urllib.error.HTTPError as exc:
            body=exc.read()
            if DAILY_LIMIT_CODE in body:
                daily_limit_reached.set()
                raise DailyLimitError(DAILY_LIMIT_MESSAGE) from exc
            if exc.code not in (408,429,500,502,503,504):
                raise RuntimeError(f"HTTP {exc.code}: {body[:500].decode('utf-8',errors='replace')}") from exc
            last=RuntimeError(f"HTTP {exc.code}: {body[:300].decode('utf-8',errors='replace')}")
        except (urllib.error.URLError,TimeoutError,RemoteDisconnected,ConnectionError,IncompleteRead) as exc:
            last=exc
        if attempt==attempts: break
        delay=min(2**(attempt-1),16)
        print(f"Temporary connection failure {lawd_cd} page {page_no}; retry {attempt}/{attempts-1} in {delay}s: {last}",file=sys.stderr,flush=True)
        time.sleep(delay)
    raise TransientFetchError(f"connection failed after {attempts} attempts: {last}") from last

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

def attempt_district(key,code,name,month,output_dir,num_rows):
    try: return fetch_district(key,code,name,month,output_dir,num_rows)
    except Exception as exc:
        return {"lawd_cd":code,"region_name":name,"status":"failed","total_count":None,"item_count":0,"page_count":0,"records":[],"error":str(exc),"transient":isinstance(exc,TransientFetchError)}

def recover_failed_districts(results,key,month,output_dir,num_rows):
    """Collect temporarily failed districts again, one at a time, after a pause."""
    for number,delay in enumerate(RECOVERY_DELAYS,1):
        pending=[i for i,x in enumerate(results) if x["status"]=="failed" and x["transient"]]
        if not pending: return
        if len(pending)>MAX_RECOVERY_DISTRICTS:
            print(f"{len(pending)} districts failed temporarily; the API looks unavailable, so recovery is skipped.",file=sys.stderr,flush=True)
            return
        print(f"Recovery {number}/{len(RECOVERY_DELAYS)}: collecting {len(pending)} failed district(s) again in {delay}s.",flush=True)
        time.sleep(delay)
        for i in pending:
            x=results[i]; results[i]=attempt_district(key,x["lawd_cd"],x["region_name"],month,output_dir,num_rows)
            print(f"Recovery {x['lawd_cd']} ({x['region_name']}): {results[i]['status']}",flush=True)

def check_connection(key,code,name,month,output_dir,num_rows):
    """Collect the first district before the rest, so an unreachable API ends the run early.

    A district that stays unreachable through every pause would fail the month anyway.
    """
    result=attempt_district(key,code,name,month,output_dir,num_rows)
    for number,delay in enumerate(RECOVERY_DELAYS,1):
        if result["status"]!="failed" or not result["transient"]: break
        print(f"Connection check {number}/{len(RECOVERY_DELAYS)}: {code} ({name}) is unreachable; trying again in {delay}s.",flush=True)
        time.sleep(delay)
        result=attempt_district(key,code,name,month,output_dir,num_rows)
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument("--month",required=True); p.add_argument("--codes",type=Path,required=True); p.add_argument("--output-dir",type=Path,required=True); p.add_argument("--num-rows",type=int,default=1000); p.add_argument("--workers",type=int,default=6,help="Concurrent district requests (1-12)"); a=p.parse_args()
    if len(a.month)!=6 or not a.month.isdigit() or not 1<=int(a.month[4:])<=12: raise SystemExit("ERROR: --month must be a valid YYYYMM")
    if not 1<=a.num_rows<=1000: raise SystemExit("ERROR: --num-rows must be between 1 and 1000")
    if not 1<=a.workers<=12: raise SystemExit("ERROR: --workers must be between 1 and 12")
    key=os.environ.get("MOLIT_SERVICE_KEY","").strip()
    if not key: raise SystemExit("ERROR: set MOLIT_SERVICE_KEY as a GitHub Actions secret/environment variable")
    try: districts=read_codes(a.codes)
    except (OSError,ValueError) as exc: raise SystemExit(f"ERROR: {exc}") from exc
    outdir=a.output_dir/a.month; outdir.mkdir(parents=True,exist_ok=True)
    first=check_connection(key,*districts[0],a.month,outdir,a.num_rows); results=[first]
    unreachable=first["status"]=="failed" and first["transient"]
    if unreachable: print("The API is unreachable from this runner; the remaining districts are not requested. Re-run the job to get a new runner.",file=sys.stderr,flush=True)
    with ThreadPoolExecutor(max_workers=a.workers) as executor:
        futures=[executor.submit(attempt_district,key,code,name,a.month,outdir,a.num_rows) for code,name in ([] if unreachable else districts[1:])]
        for idx,future in enumerate(as_completed(futures),2):
            results.append(future.result())
            if idx%25==0 or idx==len(districts):
                print(f"Processed {idx}/{len(districts)}; with data {sum(x['status']=='collected' for x in results)}; no data {sum(x['status']=='no_data' for x in results)}; failed {sum(x['status']=='failed' for x in results)}.",flush=True)
            if sum(x["status"]=="failed" and x["transient"] for x in results)>MAX_RECOVERY_DISTRICTS:
                print(f"Stopped after {idx}/{len(districts)} districts: too many temporary failures to recover.",file=sys.stderr,flush=True)
                for pending in futures: pending.cancel()
                break
    if not unreachable: recover_failed_districts(results,key,a.month,outdir,a.num_rows)
    results.sort(key=lambda x:x["lawd_cd"]); records=[r for x in results for r in x["records"]]
    failures=[f"{x['lawd_cd']} ({x['region_name']}): {x.get('error','unknown error')}" for x in results if x["status"]=="failed"]
    manifest={"month":a.month,"district_count":len(districts),"workers":a.workers,"districts":[{k:v for k,v in x.items() if k not in ("records","transient")} for x in results],"records":records,"failures":failures}
    (outdir/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"Saved {len(records)} XML page(s); with data {sum(x['status']=='collected' for x in results)}; no data {sum(x['status']=='no_data' for x in results)}; failures {len(failures)}; output {outdir}")
    if failures: print("\n".join(failures),file=sys.stderr); raise SystemExit(1)
if __name__=="__main__": main()
