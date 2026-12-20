#!/usr/bin/env python3
"""Collect Korea Real Estate Board apartment real-transaction price index series."""
import argparse
import csv
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from http.client import RemoteDisconnected
from pathlib import Path

API_URL = "https://www.reb.or.kr/r-one/openapi/SttsApiTblData.do"
DEFAULT_PAGE_SIZE = 1000
MAX_ATTEMPTS = 3
FIELDS = [
    "series_id", "series_name_ko", "statbl_id", "frequency",
    "period", "period_label", "region_code", "region_name", "region_path",
    "item_code", "item_name", "value", "unit", "base_period",
    "source_url", "collected_at"
]


def parse_period(row):
    """Read YYYYMM from the official R-ONE period identifier."""
    raw = str(row.get("WRTTIME_IDTFR_ID") or "").strip()
    match = re.search(r"(?<!\d)(\d{4})[-.]?(\d{2})(?!\d)", raw)
    if match:
        year, month = int(match.group(1)), int(match.group(2))
        if 1 <= month <= 12:
            return f"{year:04d}-{month:02d}"
    label = str(row.get("WRTTIME_DESC") or "")
    match = re.search(r"(\d{4})\s*년\s*(\d{1,2})\s*월", label)
    if match:
        year, month = int(match.group(1)), int(match.group(2))
        if 1 <= month <= 12:
            return f"{year:04d}-{month:02d}"
    raise ValueError(f"cannot normalize R-ONE period: id={raw!r}, label={label!r}")


def extract_result(payload):
    """Parse JSON or XML R-ONE response, including its two error-root shapes."""
    if isinstance(payload, dict):
        result = payload.get("RESULT") or payload.get("result")
        if result:
            code = str(result.get("CODE") or result.get("code") or "")
            message = str(result.get("MESSAGE") or result.get("message") or "unknown R-ONE API response")
            if code and code not in ("INFO-000", "000"):
                raise RuntimeError(f"R-ONE API {code}: {message}")
        container = payload.get("SttsApiTblData")
        if isinstance(container, list):
            head_obj = next((item.get("head") for item in container if isinstance(item, dict) and "head" in item), [])
            row_obj = next((item.get("row") for item in container if isinstance(item, dict) and "row" in item), [])
        elif isinstance(container, dict):
            head_obj, row_obj = container.get("head", []), container.get("row", [])
        else:
            raise RuntimeError(f"unexpected R-ONE response keys: {sorted(payload.keys())}")
        head, rows = head_obj or [], row_obj or []
        if not isinstance(rows, list):
            raise RuntimeError("R-ONE row payload is not a list")
        total = None
        if head and isinstance(head[0], dict):
            raw_total = head[0].get("list_total_count")
            if raw_total not in (None, ""):
                total = int(raw_total)
        if total is None:
            raise RuntimeError("R-ONE response does not include list_total_count; refusing partial collection")
        return rows, total

    try:
        root = ET.fromstring(payload)
    except ET.ParseError as exc:
        raise RuntimeError(f"invalid R-ONE XML response: {exc}") from exc
    result_nodes = root.findall(".//RESULT")
    for result in result_nodes:
        code = (result.findtext("CODE") or "").strip()
        message = (result.findtext("MESSAGE") or "").strip()
        if code and code not in ("INFO-000", "000"):
            raise RuntimeError(f"R-ONE API {code}: {message or 'unknown API error'}")
    # Some error responses place RESULT directly at the document root.
    if root.tag == "RESULT":
        code = (root.findtext("CODE") or "").strip()
        message = (root.findtext("MESSAGE") or "").strip()
        raise RuntimeError(f"R-ONE API {code or 'unknown'}: {message or 'no data returned'}")
    raw_total = root.findtext(".//head/list_total_count") or root.findtext(".//list_total_count")
    if raw_total is None or not raw_total.strip():
        raise RuntimeError("R-ONE XML response does not include list_total_count; refusing partial collection")
    total = int(raw_total.strip())
    rows = []
    for element in root.findall(".//row"):
        rows.append({child.tag: (child.text or "").strip() for child in element})
    return rows, total


def build_url(api_key, series, start_year, end_year, page, page_size):
    params = {
        "KEY": api_key,
        "Type": "xml",
        "pIndex": page,
        "pSize": page_size,
        "STATBL_ID": series["statbl_id"],
        "DTACYCLE_CD": series["frequency"],
        "ITM_ID": series["item_id"],
        "START_WRTTIME": str(start_year),
        "END_WRTTIME": str(end_year),
    }
    return API_URL + "?" + urllib.parse.urlencode(params)


def fetch_response(url, attempts=MAX_ATTEMPTS):
    request = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; KREI-Research/1.0)",
        "Accept": "application/xml,text/xml,application/json",
        "Connection": "close",
    })
    last_error = None
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                content = response.read()
                content_type = (response.headers.get("Content-Type") or "").lower()
                charset = response.headers.get_content_charset() or "utf-8"
                if "json" in content_type or content.lstrip().startswith(b"{"):
                    return json.loads(content.decode(charset))
                return content
        except urllib.error.HTTPError as exc:
            body = exc.read()
            if exc.code not in (408, 429, 500, 502, 503, 504):
                raise RuntimeError(f"R-ONE HTTP {exc.code}: {body[:400].decode('utf-8', errors='replace')}") from exc
            last_error = RuntimeError(f"HTTP {exc.code}: {body[:250].decode('utf-8', errors='replace')}")
        except (urllib.error.URLError, TimeoutError, RemoteDisconnected, ConnectionError, json.JSONDecodeError, UnicodeDecodeError) as exc:
            last_error = exc
        if attempt < attempts:
            delay = min(2 ** (attempt - 1), 16)
            print(f"Temporary R-ONE request error; retry {attempt}/{attempts - 1} in {delay}s: {last_error}", file=sys.stderr, flush=True)
            time.sleep(delay)
    raise RuntimeError(f"R-ONE request failed after {attempts} attempts: {last_error}") from last_error


def normalize_row(row, series, collected_at):
    item_code = str(row.get("ITM_ID") or "").strip()
    if item_code and item_code != str(series["item_id"]):
        raise ValueError(f"unexpected item code for {series['series_id']}: {item_code}")
    raw_value = str(row.get("DTA_VAL") if row.get("DTA_VAL") is not None else "").strip()
    if not raw_value:
        # R-ONE may include period/region rows for which no index was published.
        # Preserve the omission in collection diagnostics instead of failing the
        # entire historical series; valid rows are still strictly validated below.
        return None
    try:
        value = Decimal(raw_value.replace(",", ""))
    except InvalidOperation as exc:
        raise ValueError(f"invalid index value {raw_value!r}") from exc
    if not value.is_finite():
        raise ValueError(f"non-finite index value {raw_value!r}")
    region_code = str(row.get("CLS_ID") or "").strip()
    region_name = str(row.get("CLS_NM") or "").strip()
    region_path = str(row.get("CLS_FULLNM") or region_name).strip()
    if not region_name:
        raise ValueError(f"missing region name for {series['series_id']}")
    return {
        "series_id": series["series_id"],
        "series_name_ko": series["name_ko"],
        "statbl_id": series["statbl_id"],
        "frequency": series["frequency"],
        "period": parse_period(row),
        "period_label": str(row.get("WRTTIME_DESC") or "").strip(),
        "region_code": region_code,
        "region_name": region_name,
        "region_path": region_path,
        "item_code": item_code or str(series["item_id"]),
        "item_name": str(row.get("ITM_NM") or "지수").strip(),
        "value": format(value, "f"),
        "unit": str(row.get("UI_NM") or "지수").strip(),
        "base_period": series["base_period"],
        "source_url": series["source_url"],
        "collected_at": collected_at,
    }


def collect_series(api_key, series, start_year, end_year, page_size, collected_at):
    page = 1
    expected_total = None
    raw_rows = []
    while expected_total is None or len(raw_rows) < expected_total:
        payload = fetch_response(build_url(api_key, series, start_year, end_year, page, page_size))
        rows, total = extract_result(payload)
        if expected_total is None:
            expected_total = total
        elif total != expected_total:
            raise RuntimeError(f"R-ONE total changed while paging {series['series_id']}: {expected_total} -> {total}")
        if total == 0:
            raise RuntimeError(f"R-ONE returned no rows for {series['series_id']}; check table code, item code and API key")
        if not rows:
            raise RuntimeError(f"R-ONE returned an empty page {page} before total {expected_total} was reached")
        raw_rows.extend(rows)
        if len(raw_rows) > expected_total:
            raise RuntimeError(f"R-ONE returned more rows than declared for {series['series_id']}")
        print(f"{series['series_id']}: page {page}, {len(raw_rows)}/{expected_total}", flush=True)
        page += 1
        if len(raw_rows) < expected_total:
            time.sleep(0.15)
    if len(raw_rows) != expected_total:
        raise RuntimeError(f"incomplete R-ONE collection for {series['series_id']}: {len(raw_rows)}/{expected_total}")
    normalized_all = [normalize_row(row, series, collected_at) for row in raw_rows]
    missing_value_count = sum(row is None for row in normalized_all)
    normalized = [row for row in normalized_all if row is not None]
    if not normalized:
        raise RuntimeError(f"R-ONE returned no rows with index values for {series['series_id']}")
    if missing_value_count:
        print(
            f"WARNING: skipped {missing_value_count} rows with blank DTA_VAL "
            f"for {series['series_id']}; these omissions are recorded in the summary.",
            file=sys.stderr,
            flush=True,
        )
    keys = [(row["period"], row["region_code"], row["region_name"]) for row in normalized]
    if len(keys) != len(set(keys)):
        raise RuntimeError(f"duplicate period/region rows in {series['series_id']}")
    normalized.sort(key=lambda row: (row["region_name"], row["period"]))
    return normalized, missing_value_count


def load_series(path):
    config = json.loads(path.read_text(encoding="utf-8"))
    series = config.get("series")
    if not isinstance(series, list) or not series:
        raise ValueError("series configuration must contain a non-empty 'series' list")
    required = {"series_id", "name_ko", "statbl_id", "frequency", "item_id", "start_year", "base_period", "source_url"}
    for item in series:
        missing = required - set(item)
        if missing:
            raise ValueError(f"series configuration missing {sorted(missing)}: {item}")
    if len({item["series_id"] for item in series}) != len(series):
        raise ValueError("duplicate series_id in configuration")
    return config, series


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--start-year", type=int, default=2006)
    parser.add_argument("--end-year", type=int, default=date.today().year)
    parser.add_argument("--page-size", type=int, default=DEFAULT_PAGE_SIZE)
    args = parser.parse_args()
    api_key = os.environ.get("REB_API_KEY", "").strip()
    if not api_key:
        raise SystemExit("ERROR: REB_API_KEY is not set. The unauthenticated sample mode is limited to a few rows and must not be published.")
    if args.start_year < 1900 or args.end_year < args.start_year:
        raise SystemExit("ERROR: invalid year range")
    if not 1 <= args.page_size <= 1000:
        raise SystemExit("ERROR: page size must be between 1 and 1000")
    try:
        config, series_list = load_series(args.config)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit(f"ERROR: {exc}") from exc

    collected_at = datetime.now().astimezone().date().isoformat()
    all_rows = []
    series_summary = []
    for series in series_list:
        series_start_year = max(args.start_year, int(series["start_year"]))
        if series_start_year > args.end_year:
            raise SystemExit("ERROR: end year precedes a configured series start year")
        rows, missing_value_count = collect_series(api_key, series, series_start_year, args.end_year, args.page_size, collected_at)
        all_rows.extend(rows)
        latest_period = max(row["period"] for row in rows)
        latest_rows = [row for row in rows if row["period"] == latest_period]
        national = next((row for row in latest_rows if row["region_name"] == "전국" or row["region_path"] == "전국"), None)
        series_summary.append({
            "series_id": series["series_id"],
            "series_name_ko": series["name_ko"],
            "statbl_id": series["statbl_id"],
            "record_count": len(rows),
            "blank_value_rows_skipped": missing_value_count,
            "region_count": len({row["region_code"] or row["region_name"] for row in rows}),
            "start_year": series_start_year,
            "first_period": min(row["period"] for row in rows),
            "latest_period": latest_period,
            "latest_national_value": national["value"] if national else None,
            "latest_national_unit": national["unit"] if national else None,
            "source_url": series["source_url"],
            "base_period": series["base_period"],
        })

    all_rows.sort(key=lambda row: (row["series_id"], row["region_name"], row["period"]))
    args.output_dir.mkdir(parents=True, exist_ok=True)
    csv_path = args.output_dir / "price-indices.csv"
    with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(all_rows)
    data = {
        "provider": config.get("provider", "한국부동산원"),
        "generated_at": collected_at,
        "start_year": min(int(item["start_year"]) for item in series_list),
        "end_year": args.end_year,
        "frequency": "월간",
        "series": series_list,
        "records": all_rows,
    }
    data_path = args.output_dir / "latest-data.json"
    data_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\\n", encoding="utf-8")
    summary = {
        "provider": config.get("provider", "한국부동산원"),
        "generated_at": collected_at,
        "source_api": API_URL,
        "start_year": min(int(item["start_year"]) for item in series_list),
        "end_year": args.end_year,
        "series_count": len(series_list),
        "record_count": len(all_rows),
        "series": series_summary,
        "quality_notes": [
            "지수는 한국부동산원이 제공하는 공동주택 실거래가격지수이며, 매매·전세 계열을 분리해 저장합니다.",
            "지역별 원자료의 발표 범위와 주기가 서로 다를 수 있으므로 시군구 단위 전국 비교로 확대 해석하지 않습니다.",
            "기준시점은 계열별 메타데이터를 따르며, 지수 수준은 원화 가격이나 평균 거래가격이 아닙니다.",
            "API 전체 페이지의 list_total_count와 원본 행 수가 일치하고 중복이 없을 때만 결과를 생성합니다.",
            "한국부동산원이 지수값(DTA_VAL)을 제공하지 않은 행은 임의의 값으로 보정하지 않고 제외하며, 계열별 제외 건수를 blank_value_rows_skipped에 기록합니다.",
        ],
    }
    summary_path = args.output_dir / "summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\\n", encoding="utf-8")
    print(json.dumps({"record_count": len(all_rows), "series": series_summary}, ensure_ascii=False))


if __name__ == "__main__":
    main()
