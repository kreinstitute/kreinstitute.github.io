#!/usr/bin/env python3
"""Download official MOLIT apartment lease transaction XML by district/month."""
import argparse, csv, json, os, sys, threading, time, urllib.error, urllib.parse, urllib.request, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.client import RemoteDisconnected
from pathlib import Path

ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent"
MAX_ATTEMPTS = 5
RECOVERY_DELAYS = (60, 180)
MAX_RECOVERY_DISTRICTS = 30

class DailyLimitError(RuntimeError):
    """The service key used up its requests for today; no request works until the limit resets."""

DAILY_LIMIT_CODE = b"LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS"
DAILY_LIMIT_MESSAGE = "daily request limit reached"
daily_limit_reached = threading.Event()

def read_codes(path):
    rows = []
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not {"lawd_cd", "region_name"}.issubset(reader.fieldnames or []):
            raise ValueError("codes CSV must contain lawd_cd,region_name columns")
        for row in reader:
            code, name = (row.get("lawd_cd") or "").strip(), (row.get("region_name") or "").strip()
            if not code and not name: continue
            if len(code) != 5 or not code.isdigit() or not name:
                raise ValueError(f"invalid district row: {row}")
            rows.append((code, name))
    if not rows: raise ValueError("no district codes provided")
    if len({code for code, _ in rows}) != len(rows): raise ValueError("duplicate lawd_cd values")
    return rows

def build_request_url(service_key, lawd_cd, deal_ymd, page_no, num_rows):
    key = urllib.parse.unquote(service_key.strip())
    params = urllib.parse.urlencode({"serviceKey": key, "LAWD_CD": lawd_cd, "DEAL_YMD": deal_ymd, "pageNo": page_no, "numOfRows": num_rows})
    return ENDPOINT + "?" + params

def fetch_page(service_key, lawd_cd, deal_ymd, page_no, num_rows, attempts=MAX_ATTEMPTS):
    request = urllib.request.Request(build_request_url(service_key, lawd_cd, deal_ymd, page_no, num_rows),
        headers={"User-Agent":"Mozilla/5.0 (compatible; KREI-JOURNAL/1.0)", "Accept":"application/xml,text/xml,*/*", "Connection":"close"})
    last_error = None
    for attempt in range(1, attempts + 1):
        if daily_limit_reached.is_set(): raise DailyLimitError(DAILY_LIMIT_MESSAGE)
        try:
            with urllib.request.urlopen(request, timeout=60) as response: return response.read()
        except urllib.error.HTTPError as exc:
            body = exc.read()
            if DAILY_LIMIT_CODE in body:
                daily_limit_reached.set()
                raise DailyLimitError(DAILY_LIMIT_MESSAGE) from exc
            if exc.code not in (408, 429, 500, 502, 503, 504):
                raise RuntimeError(f"HTTP {exc.code}: {body[:500].decode('utf-8', errors='replace')}") from exc
            last_error = RuntimeError(f"HTTP {exc.code}: {body[:300].decode('utf-8', errors='replace')}")
        except (urllib.error.URLError, TimeoutError, RemoteDisconnected, ConnectionError) as exc:
            last_error = exc
        if attempt < attempts:
            delay = min(2 ** (attempt - 1), 16)
            print(f"Temporary failure {lawd_cd} page {page_no}; retry {attempt}/{attempts-1} in {delay}s: {last_error}", file=sys.stderr, flush=True)
            time.sleep(delay)
    raise RuntimeError(f"connection failed after {attempts} attempts: {last_error}") from last_error

def check_service_access(service_key, lawd_cd, month):
    """Check API authentication once before launching nationwide requests."""
    payload = fetch_page(service_key, lawd_cd, month, 1, 1)
    root = ET.fromstring(payload)
    result = (root.findtext(".//header/resultCode") or "").strip()
    message = (root.findtext(".//header/resultMsg") or "").strip()
    if result not in ("00", "000"):
        raise RuntimeError(f"API result {result}: {message}")
    return True

def fetch_district(service_key, code, name, month, output_dir, num_rows):
    page, total, saved, page_records = 1, None, 0, []
    while total is None or saved < total:
        payload = fetch_page(service_key, code, month, page, num_rows)
        root = ET.fromstring(payload)
        result = (root.findtext(".//header/resultCode") or "").strip()
        message = (root.findtext(".//header/resultMsg") or "").strip()
        if result not in ("00", "000"): raise RuntimeError(f"API result {result}: {message}")
        total = int(root.findtext(".//body/totalCount", "0"))
        items = root.findall(".//body/items/item")
        if not items:
            if total: raise RuntimeError(f"API returned no items although totalCount={total}")
            return {"lawd_cd":code,"region_name":name,"status":"no_data","total_count":0,"item_count":0,"page_count":0,"records":[]}
        filename = f"{code}_page_{page:04d}.xml"
        (output_dir / filename).write_bytes(payload)
        saved += len(items)
        page_records.append({"lawd_cd":code,"region_name":name,"deal_ymd":month,"page":page,"item_count":len(items),"total_count":total,"raw_file":filename,"result_code":result})
        page += 1
        if saved < total: time.sleep(.2)
    if saved != total: raise RuntimeError(f"received {saved} items but API totalCount={total}")
    return {"lawd_cd":code,"region_name":name,"status":"collected","total_count":total,"item_count":saved,"page_count":len(page_records),"records":page_records}

def recover_failed_districts(results, key, month, output, num_rows):
    """Collect districts that lost their connection again, one at a time, after a pause."""
    for number, delay in enumerate(RECOVERY_DELAYS, 1):
        pending = [i for i, row in enumerate(results) if row["status"] == "failed" and row["error"].startswith("connection failed")]
        if not pending or len(pending) > MAX_RECOVERY_DISTRICTS: return
        print(f"Recovery {number}/{len(RECOVERY_DELAYS)}: collecting {len(pending)} failed district(s) again in {delay}s.", flush=True)
        time.sleep(delay)
        for i in pending:
            code, name = results[i]["lawd_cd"], results[i]["region_name"]
            try: results[i] = fetch_district(key, code, name, month, output, num_rows)
            except Exception as exc: results[i] = {**results[i], "error": str(exc)}
            print(f"Recovery {code} ({name}): {results[i]['status']}", flush=True)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", required=True); parser.add_argument("--codes", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True); parser.add_argument("--num-rows", type=int, default=1000)
    parser.add_argument("--workers", type=int, default=3)
    args = parser.parse_args()
    if len(args.month) != 6 or not args.month.isdigit() or not 1 <= int(args.month[4:]) <= 12: raise SystemExit("ERROR: --month must be a valid YYYYMM")
    if not 1 <= args.num_rows <= 1000: raise SystemExit("ERROR: --num-rows must be between 1 and 1000")
    if not 1 <= args.workers <= 12: raise SystemExit("ERROR: --workers must be between 1 and 12")
    key = os.environ.get("MOLIT_SERVICE_KEY", "").strip()
    if not key: raise SystemExit("ERROR: set MOLIT_SERVICE_KEY as a GitHub Actions secret")
    try: districts = read_codes(args.codes)
    except (OSError, ValueError) as exc: raise SystemExit(f"ERROR: {exc}") from exc
    try:
        check_service_access(key, districts[0][0], args.month)
    except Exception as exc:
        detail = str(exc)
        if "timed out" in detail.lower() or "connection failed" in detail.lower():
            guidance = (
                "The request timed out before an API response was received. "
                "This does not by itself indicate an invalid service key or missing approval. "
                "Check data.go.kr gateway availability and retry later."
            )
        elif isinstance(exc, DailyLimitError):
            guidance = "The service key has no requests left today; retry after the limit resets."
        else:
            guidance = (
                "Check that API 15126474 is approved for this service key in data.go.kr "
                "and inspect the API result code below."
            )
        raise SystemExit(
            "ERROR: MOLIT apartment rent API access check failed. "
            + guidance + f" Details: {exc}"
        ) from exc
    output = args.output_dir / args.month; output.mkdir(parents=True, exist_ok=True); results = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(fetch_district,key,code,name,args.month,output,args.num_rows):(code,name) for code,name in districts}
        for index, future in enumerate(as_completed(futures), 1):
            code, name = futures[future]
            try: results.append(future.result())
            except Exception as exc: results.append({"lawd_cd":code,"region_name":name,"status":"failed","total_count":None,"item_count":0,"page_count":0,"records":[],"error":str(exc)})
            if index % 25 == 0 or index == len(districts):
                print(f"Processed {index}/{len(districts)}; collected {sum(x['status']=='collected' for x in results)}; no data {sum(x['status']=='no_data' for x in results)}; failed {sum(x['status']=='failed' for x in results)}", flush=True)
    recover_failed_districts(results, key, args.month, output, args.num_rows)
    results.sort(key=lambda row: row["lawd_cd"])
    records = [record for row in results for record in row["records"]]
    failures = [f"{row['lawd_cd']} ({row['region_name']}): {row.get('error','unknown error')}" for row in results if row["status"] == "failed"]
    manifest = {"month":args.month,"district_count":len(districts),"workers":args.workers,
        "districts":[{key:value for key,value in row.items() if key != "records"} for row in results],
        "records":records,"failures":failures}
    (output / "manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"Saved {len(records)} XML page(s); failures {len(failures)}; output {output}")
    if failures: print("\n".join(failures),file=sys.stderr); raise SystemExit(1)

if __name__ == "__main__": main()
