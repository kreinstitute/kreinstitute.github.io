#!/usr/bin/env python3
"""Build MOLIT LAWD_CD lookup from the official nationwide legal-dong CSV."""
import argparse
import csv
import io
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

DATASET_PAGE = "https://www.data.go.kr/data/15063424/fileData.do"
PORTAL_DOWNLOAD_API = "https://www.data.go.kr/tcs/dss/selectFileDataDownload.do"
DOWNLOAD_BASE = "https://www.data.go.kr/cmm/cmm/fileDownload.do"
USER_AGENT = "Mozilla/5.0 (compatible; KREI-LAWD-Code-Builder/1.0)"


class PortalUnavailableError(RuntimeError):
    """The official portal stayed unreachable after every bounded retry."""


def http_get(url, referer=DATASET_PAGE, attempts=4):
    """Fetch a portal resource with bounded retries for transient network/server errors."""
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "*/*",
            "Referer": referer,
            "X-Requested-With": "XMLHttpRequest",
            "Connection": "close",
        },
    )
    last_error = None
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return response.read()
        except urllib.error.HTTPError as exc:
            if exc.code not in (408, 429, 500, 502, 503, 504):
                raise
            last_error = exc
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            last_error = exc
        if attempt < attempts:
            delay = min(2 ** attempt, 16)
            print(f"Temporary portal download failure; retry {attempt}/{attempts-1} in {delay}s: {last_error}", file=sys.stderr, flush=True)
            time.sleep(delay)
    raise PortalUnavailableError(f"Official data portal request failed after {attempts} attempts: {last_error}") from last_error


def discover_dataset_keys(page_html):
    """Extract the public-data key and UDDI from the portal's download button."""
    text = page_html.decode("utf-8", errors="replace")
    patterns = (
        r"fileDataDown\s*\(\s*['\"]([^'\"]+)['\"]\s*,\s*['\"](uddi:[^'\"]+)['\"]",
        r"fileDataDown\s*\(\s*['\"](uddi:[^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"]",
    )
    for index, pattern in enumerate(patterns):
        match = re.search(pattern, text, flags=re.IGNORECASE)
        if match:
            if index == 0:
                return match.group(1), match.group(2)
            return match.group(2), match.group(1)
    raise ValueError(
        "Official dataset page did not expose fileDataDown publicDataPk/UDDI keys; "
        "portal page structure may have changed"
    )


def resolve_download_metadata(page_html):
    public_data_pk, public_data_detail_pk = discover_dataset_keys(page_html)
    query = urllib.parse.urlencode({
        "publicDataDetailPk": public_data_detail_pk,
        "publicDataPk": public_data_pk,
        "atchFileId": "",
        "fileDetailSn": "1",
        "url": "/tcs/dss/selectFileDataDownload.do",
    })
    endpoint = PORTAL_DOWNLOAD_API + "?" + query
    try:
        metadata = json.loads(http_get(endpoint).decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("Portal did not return valid download metadata JSON") from exc
    file_id = metadata.get("atchFileId")
    detail_sn = str(metadata.get("fileDetailSn") or "1")
    file_info = metadata.get("dataSetFileDetailInfo") or {}
    data_name = file_info.get("dataNm")
    if not file_id or not data_name:
        raise ValueError(
            "Portal download metadata is missing atchFileId or dataNm; "
            "the official file may not currently be downloadable"
        )
    return str(file_id), detail_sn, str(data_name)


def build_file_download_url(file_id, detail_sn, data_name):
    query = urllib.parse.urlencode({
        "atchFileId": file_id,
        "fileDetailSn": detail_sn,
        "dataNm": data_name,
    })
    return DOWNLOAD_BASE + "?" + query


def decode_csv_bytes(payload):
    if payload[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            names = [name for name in archive.namelist() if name.lower().endswith(".csv")]
            if not names:
                raise ValueError("Downloaded ZIP contains no CSV file")
            payload = archive.read(names[0])
    for encoding in ("utf-8-sig", "cp949", "euc-kr"):
        try:
            return payload.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ValueError("Could not decode official CSV as UTF-8 or Korean legacy encoding")


def make_lawd_rows(csv_text):
    reader = csv.DictReader(io.StringIO(csv_text))
    required = {"법정동코드", "시도명", "시군구명"}
    if not required.issubset(set(reader.fieldnames or [])):
        raise ValueError(f"Unexpected official CSV columns: {reader.fieldnames!r}")
    labels = defaultdict(set)
    for row in reader:
        code = (row.get("법정동코드") or "").strip()
        sido = (row.get("시도명") or "").strip()
        sgg = (row.get("시군구명") or "").strip()
        if not re.fullmatch(r"\d{10}", code):
            continue
        lawd_cd = code[:5]
        if lawd_cd == "00000" or not sido:
            continue
        if not sgg and sido != "세종특별자치시":
            continue
        labels[lawd_cd].add(" ".join(part for part in (sido, sgg) if part))
    rows = []
    for code in sorted(labels):
        names = sorted(name for name in labels[code] if name)
        if not names:
            continue
        if len(names) != 1:
            raise ValueError(f"Conflicting region labels for {code}: {names}")
        rows.append((code, names[0]))
    if not rows:
        raise ValueError("No valid 5-digit LAWD codes were derived from the official file")
    if len({code for code, _ in rows}) != len(rows):
        raise ValueError("Duplicate LAWD codes generated")
    return rows


def check_existing_codes(output, manifest, max_age_days, now=None):
    """Validate a previously published official code list; return (count, retrieved_at)."""
    metadata = json.loads(manifest.read_text(encoding="utf-8"))
    retrieved_at = datetime.fromisoformat(metadata["retrieved_at_utc"])
    age_days = ((now or datetime.now(timezone.utc)) - retrieved_at).total_seconds() / 86400
    if not 0 <= age_days <= max_age_days:
        raise ValueError(f"existing code list is {age_days:.1f} days old; limit is {max_age_days} days")
    with output.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    codes = {(row.get("lawd_cd") or "").strip() for row in rows}
    if not rows or any(not re.fullmatch(r"\d{5}", code) for code in codes):
        raise ValueError("existing code list is empty or contains invalid codes")
    if len(codes) != len(rows) or len(rows) != metadata["lawd_code_count"]:
        raise ValueError("existing code list does not match its manifest count")
    return len(rows), metadata["retrieved_at_utc"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument(
        "--fallback-max-age-days", type=int, default=0,
        help="If the portal is unreachable, keep the existing verified list up to this age (0 disables)",
    )
    args = parser.parse_args()

    try:
        page = http_get(DATASET_PAGE)
        file_id, detail_sn, data_name = resolve_download_metadata(page)
        download_url = build_file_download_url(file_id, detail_sn, data_name)
        payload = http_get(download_url)
    except PortalUnavailableError as exc:
        if args.fallback_max_age_days <= 0:
            raise
        try:
            count, retrieved_at = check_existing_codes(args.output, args.manifest, args.fallback_max_age_days)
        except (OSError, ValueError, KeyError, TypeError) as invalid:
            raise RuntimeError(f"{exc}; existing code list cannot be used: {invalid}") from exc
        print(f"::warning::{exc}. Using the existing official list of {count} codes retrieved {retrieved_at}.")
        return
    rows = make_lawd_rows(decode_csv_bytes(payload))

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["lawd_cd", "region_name"])
        writer.writerows(rows)

    metadata = {
        "provider": "국토교통부",
        "dataset_id": "15063424",
        "dataset_title": "국토교통부_전국 법정동",
        "source_page": DATASET_PAGE,
        "attachment_id": file_id,
        "file_detail_sn": detail_sn,
        "source_file_name": data_name,
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "method": "Distinct first five digits for 시군구-level rows; parent 시도 rows excluded; Sejong retained as a self-governing city",
        "lawd_code_count": len(rows),
        "output": str(args.output),
    }
    args.manifest.parent.mkdir(parents=True, exist_ok=True)
    args.manifest.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {len(rows)} unique LAWD codes from official dataset {metadata['dataset_id']}.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
