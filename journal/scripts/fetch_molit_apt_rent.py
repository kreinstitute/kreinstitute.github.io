#!/usr/bin/env python3
"""Download official MOLIT apartment rent/lease transaction XML by district/month."""
import argparse
import csv
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.client import RemoteDisconnected
from pathlib import Path

ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent"
MAX_ATTEMPTS = 3
RETRYABLE_HTTP = (408, 429, 500, 502, 503, 504)


def read_codes(path):
    codes = []
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not {"lawd_cd", "region_name"}.issubset(reader.fieldnames or []):
            raise ValueError("codes CSV must contain lawd_cd,region_name columns")
        for row in reader:
            code = (row.get("lawd_cd") or "").strip()
            name = (row.get("region_name") or "").strip()
            if not code and not name:
                continue
            if len(code) != 5 or not code.isdigit() or not name:
                raise ValueError(f"invalid district row: {row}")
            codes.append((code, name))
    if not codes:
        raise ValueError("no district codes provided")
    if len({code for code, _ in codes}) != len(codes):
        raise ValueError("duplicate lawd_cd values")
    return codes


def normalize_service_key(value):
    return urllib.parse.unquote(value.strip())


def build_request_url(service_key, lawd_cd, deal_ymd, page_no, num_rows):
    params = urllib.parse.urlencode({
        "serviceKey": normalize_service_key(service_key),
        "LAWD_CD": lawd_cd,
        "DEAL_YMD": deal_ymd,
        "pageNo": page_no,
        "numOfRows": num_rows,
    })
    return ENDPOINT + "?" + params


def fetch_page(service_key, lawd_cd, deal_ymd, page_no, num_rows, attempts=MAX_ATTEMPTS):
    request = urllib.request.Request(
        build_request_url(service_key, lawd_cd, deal_ymd, page_no, num_rows),
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; KREI-JOURNAL/1.0)",
            "Accept": "application/xml,text/xml,*/*",
            "Connection": "close",
        },
    )
    last_error = None
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                return response.read()
        except urllib.error.HTTPError as exc:
            body = exc.read()
            if exc.code not in RETRYABLE_HTTP:
                detail = body[:500].decode("utf-8", errors="replace")
                raise RuntimeError(f"HTTP {exc.code}: {detail}") from exc
            last_error = RuntimeError(
                f"HTTP {exc.code}: {body[:300].decode('utf-8', errors='replace')}"
            )
        except (urllib.error.URLError, TimeoutError, RemoteDisconnected, ConnectionError) as exc:
            last_error = exc

        if attempt < attempts:
            delay = min(2 ** (attempt - 1), 16)
            print(
                f"Temporary connection failure {lawd_cd} page {page_no}; "
                f"retry {attempt}/{attempts - 1} in {delay}s: {last_error}",
                file=sys.stderr,
                flush=True,
            )
            time.sleep(delay)
    raise RuntimeError(f"connection failed after {attempts} attempts: {last_error}") from last_error


def fetch_district(service_key, code, name, month, output_dir, num_rows):
    page = 1
    total = None
    saved = 0
    page_records = []
    while total is None or saved < total:
        payload = fetch_page(service_key, code, month, page, num_rows)
        root = ET.fromstring(payload)
        result_code = (root.findtext(".//header/resultCode") or "").strip()
        result_message = (root.findtext(".//header/resultMsg") or "").strip()
        if result_code not in ("00", "000"):
            raise RuntimeError(f"API result {result_code}: {result_message}")

        total = int(root.findtext(".//body/totalCount", "0"))
        items = root.findall(".//body/items/item")
        if not items:
            if total:
                raise RuntimeError(f"API returned no items although totalCount={total}")
            return {
                "lawd_cd": code, "region_name": name, "status": "no_data",
                "total_count": 0, "item_count": 0, "page_count": 0, "records": [],
            }

        filename = f"{code}_page_{page:04d}.xml"
        (output_dir / filename).write_bytes(payload)
        saved += len(items)
        page_records.append({
            "lawd_cd": code, "region_name": name, "deal_ymd": month,
            "page": page, "item_count": len(items), "total_count": total,
            "raw_file": filename, "result_code": result_code,
        })
        page += 1
        if saved < total:
            time.sleep(0.2)

    if saved != total:
        raise RuntimeError(f"received {saved} items but API totalCount={total}")
    return {
        "lawd_cd": code, "region_name": name, "status": "collected",
        "total_count": total, "item_count": saved, "page_count": len(page_records),
        "records": page_records,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", required=True)
    parser.add_argument("--codes", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--num-rows", type=int, default=1000)
    parser.add_argument("--workers", type=int, default=6, help="Concurrent district requests (1-12)")
    args = parser.parse_args()

    if len(args.month) != 6 or not args.month.isdigit() or not 1 <= int(args.month[4:]) <= 12:
        raise SystemExit("ERROR: --month must be a valid YYYYMM")
    if not 1 <= args.num_rows <= 1000:
        raise SystemExit("ERROR: --num-rows must be between 1 and 1000")
    if not 1 <= args.workers <= 12:
        raise SystemExit("ERROR: --workers must be between 1 and 12")

    service_key = os.environ.get("MOLIT_SERVICE_KEY", "").strip()
    if not service_key:
        raise SystemExit("ERROR: set MOLIT_SERVICE_KEY as a GitHub Actions secret/environment variable")
    try:
        districts = read_codes(args.codes)
    except (OSError, ValueError) as exc:
        raise SystemExit(f"ERROR: {exc}") from exc

    output = args.output_dir / args.month
    output.mkdir(parents=True, exist_ok=True)
    results = []
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        futures = {
            executor.submit(
                fetch_district, service_key, code, name, args.month, output, args.num_rows
            ): (code, name)
            for code, name in districts
        }
        for index, future in enumerate(as_completed(futures), 1):
            code, name = futures[future]
            try:
                results.append(future.result())
            except Exception as exc:
                results.append({
                    "lawd_cd": code, "region_name": name, "status": "failed",
                    "total_count": None, "item_count": 0, "page_count": 0,
                    "records": [], "error": str(exc),
                })
            if index % 25 == 0 or index == len(districts):
                print(
                    f"Processed {index}/{len(districts)}; with data "
                    f"{sum(row['status'] == 'collected' for row in results)}; no data "
                    f"{sum(row['status'] == 'no_data' for row in results)}; failed "
                    f"{sum(row['status'] == 'failed' for row in results)}.",
                    flush=True,
                )

    results.sort(key=lambda row: row["lawd_cd"])
    records = [record for row in results for record in row["records"]]
    failures = [
        f"{row['lawd_cd']} ({row['region_name']}): {row.get('error', 'unknown error')}"
        for row in results if row["status"] == "failed"
    ]
    manifest = {
        "month": args.month,
        "district_count": len(districts),
        "workers": args.workers,
        "districts": [{key: value for key, value in row.items() if key != "records"} for row in results],
        "records": records,
        "failures": failures,
    }
    (output / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(
        f"Saved {len(records)} XML page(s); with data "
        f"{sum(row['status'] == 'collected' for row in results)}; no data "
        f"{sum(row['status'] == 'no_data' for row in results)}; "
        f"failures {len(failures)}; output {output}"
    )
    if failures:
        print("\n".join(failures), file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
