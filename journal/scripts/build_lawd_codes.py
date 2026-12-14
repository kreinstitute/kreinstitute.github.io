#!/usr/bin/env python3
"""Build MOLIT LAWD_CD lookup from the official nationwide legal-dong CSV.

The source is the Ministry of Land, Infrastructure and Transport's public
file dataset 15063424. Only currently existing rows in that dataset are used.
The MOLIT apartment-trade API expects the first five digits (sido + sgg).
"""
import argparse
import csv
import io
import re
import sys
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

DATASET_PAGE = "https://www.data.go.kr/data/15063424/fileData.do"
DOWNLOAD_BASE = "https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId={}&fileDetailSn=1"
USER_AGENT = "Mozilla/5.0 (compatible; KREI-LAWD-Code-Builder/1.0)"


def http_get(url):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def discover_download_url(page_html):
    ids = re.findall(rb"FILE_[0-9]{6,}", page_html)
    if not ids:
        raise ValueError("Official dataset page did not expose a downloadable FILE_ attachment ID")
    # Prefer the first distinct attachment ID; the official page can repeat it in scripts.
    file_id = ids[0].decode("ascii")
    return DOWNLOAD_BASE.format(file_id), file_id


def decode_csv_bytes(payload):
    if payload[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            names = [n for n in archive.namelist() if n.lower().endswith(".csv")]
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
        # The apartment-trade API is queried by 시군구-level LAWD_CD.
        # Exclude parent 시도 rows (e.g. 11000 for Seoul); Sejong is the
        # exception because it is a self-governing city without a 시군구.
        if not sgg and sido != "세종특별자치시":
            continue
        labels[lawd_cd].add(" ".join(part for part in (sido, sgg) if part))
    rows = []
    for code in sorted(labels):
        names = sorted(name for name in labels[code] if name)
        if not names:
            continue
        # Multiple legal-dong rows under one 5-digit code should resolve to
        # the same sido/sgg label. Reject conflicting names rather than guess.
        if len(names) != 1:
            raise ValueError(f"Conflicting region labels for {code}: {names}")
        rows.append((code, names[0]))
    if not rows:
        raise ValueError("No valid 5-digit LAWD codes were derived from the official file")
    if len({code for code, _ in rows}) != len(rows):
        raise ValueError("Duplicate LAWD codes generated")
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    args = parser.parse_args()

    page = http_get(DATASET_PAGE)
    download_url, file_id = discover_download_url(page)
    payload = http_get(download_url)
    rows = make_lawd_rows(decode_csv_bytes(payload))

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["lawd_cd", "region_name"])
        writer.writerows(rows)

    import json
    metadata = {
        "provider": "국토교통부",
        "dataset_id": "15063424",
        "dataset_title": "국토교통부_전국 법정동",
        "source_page": DATASET_PAGE,
        "attachment_id": file_id,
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
