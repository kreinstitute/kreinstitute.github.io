#!/usr/bin/env python3
"""Download official MOLIT apartment sale transaction XML by district/month.

Requires MOLIT_SERVICE_KEY in the environment. Raw XML is retained unchanged
for audit; this script does not estimate or silently normalize transaction data.
"""
import argparse
import csv
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"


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


def fetch_page(service_key, lawd_cd, deal_ymd, page_no, num_rows):
    params = urllib.parse.urlencode({
        "serviceKey": service_key,
        "LAWD_CD": lawd_cd,
        "DEAL_YMD": deal_ymd,
        "pageNo": page_no,
        "numOfRows": num_rows,
    })
    request = urllib.request.Request(
        ENDPOINT + "?" + params,
        headers={"User-Agent": "KREI-JOURNAL/1.0 (+https://github.com/kreinstitute/kreinstitute.github.io)"},
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        return response.read()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", required=True, help="Contract month, YYYYMM")
    parser.add_argument("--codes", type=Path, required=True, help="CSV with lawd_cd,region_name")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--num-rows", type=int, default=1000)
    args = parser.parse_args()

    if len(args.month) != 6 or not args.month.isdigit() or not 1 <= int(args.month[4:]) <= 12:
        raise SystemExit("ERROR: --month must be a valid YYYYMM")
    if not 1 <= args.num_rows <= 1000:
        raise SystemExit("ERROR: --num-rows must be between 1 and 1000")
    service_key = os.environ.get("MOLIT_SERVICE_KEY", "").strip()
    if not service_key:
        raise SystemExit("ERROR: set MOLIT_SERVICE_KEY as a GitHub Actions secret/environment variable")
    try:
        districts = read_codes(args.codes)
    except (OSError, ValueError) as exc:
        raise SystemExit(f"ERROR: {exc}")

    month_dir = args.output_dir / args.month
    month_dir.mkdir(parents=True, exist_ok=True)
    manifest = []
    failures = []
    for lawd_cd, region_name in districts:
        page_no = 1
        total_count = None
        saved = 0
        while total_count is None or saved < total_count:
            try:
                payload = fetch_page(service_key, lawd_cd, args.month, page_no, args.num_rows)
                root = ET.fromstring(payload)
                result_code = root.findtext(".//header/resultCode")
                result_msg = root.findtext(".//header/resultMsg", "")
                if result_code not in ("00", "000"):
                    raise RuntimeError(f"API result {result_code}: {result_msg}")
                total_text = root.findtext(".//body/totalCount", "0")
                total_count = int(total_text)
                items = root.findall(".//body/items/item")
                if not items:
                    break
                out = month_dir / f"{lawd_cd}_page_{page_no:04d}.xml"
                out.write_bytes(payload)
                saved += len(items)
                manifest.append({
                    "lawd_cd": lawd_cd, "region_name": region_name,
                    "deal_ymd": args.month, "page": page_no,
                    "item_count": len(items), "total_count": total_count,
                    "raw_file": out.name, "result_code": result_code,
                })
                page_no += 1
                if saved < total_count:
                    time.sleep(0.15)
            except (urllib.error.URLError, TimeoutError, ET.ParseError, ValueError, RuntimeError) as exc:
                failures.append(f"{lawd_cd} ({region_name}) page {page_no}: {exc}")
                break

    import json
    (month_dir / "manifest.json").write_text(
        json.dumps({"month": args.month, "records": manifest, "failures": failures},
                   ensure_ascii=False, indent=2) + "\\n",
        encoding="utf-8",
    )
    print(f"Saved {len(manifest)} page(s); failures: {len(failures)}; output: {month_dir}")
    if failures:
        print("\\n".join(failures), file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
