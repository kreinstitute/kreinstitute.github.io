#!/usr/bin/env python3
"""Normalize official MOLIT apartment rent XML pages into a reviewable CSV."""
import argparse
import csv
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import date
from pathlib import Path

FIELDS = [
    "contract_date", "region_code", "region_name", "legal_dong", "apartment_name",
    "lot_number", "exclusive_area_sqm", "build_year", "floor",
    "deposit_10k_krw", "monthly_rent_10k_krw", "contract_term",
    "contract_type", "renewal_right_used", "previous_deposit_10k_krw",
    "previous_monthly_rent_10k_krw", "source_file",
]


def value(item, key):
    return (item.findtext(key) or "").strip()


def integer(value_text, field, required=False):
    if value_text == "":
        if required:
            raise ValueError(f"missing {field}")
        return ""
    cleaned = value_text.replace(",", "").replace(" ", "")
    if not re.fullmatch(r"-?\d+", cleaned):
        raise ValueError(f"invalid {field}: {value_text!r}")
    return int(cleaned)


def parse_item(item, code, name, month, source_file):
    year = value(item, "dealYear")
    month_value = value(item, "dealMonth")
    day = value(item, "dealDay")
    if year != month[:4] or month_value.zfill(2) != month[4:]:
        raise ValueError(f"contract period does not match {month}: {year}-{month_value}-{day}")
    if not re.fullmatch(r"\d{1,2}", day):
        raise ValueError(f"invalid contract day: {day!r}")
    contract_date = date(int(year), int(month_value), int(day)).isoformat()

    area = value(item, "excluUseAr")
    if not re.fullmatch(r"\d+(?:\.\d+)?", area):
        raise ValueError(f"invalid exclusive area: {area!r}")

    return {
        "contract_date": contract_date,
        "region_code": code,
        "region_name": name,
        "legal_dong": value(item, "umdNm"),
        "apartment_name": value(item, "aptNm"),
        "lot_number": value(item, "jibun"),
        "exclusive_area_sqm": area,
        "build_year": integer(value(item, "buildYear"), "build year"),
        "floor": integer(value(item, "floor"), "floor"),
        "deposit_10k_krw": integer(value(item, "deposit"), "deposit", required=True),
        "monthly_rent_10k_krw": integer(value(item, "monthlyRent"), "monthly rent"),
        "contract_term": value(item, "contractTerm"),
        "contract_type": value(item, "contractType"),
        "renewal_right_used": value(item, "useRRRight"),
        "previous_deposit_10k_krw": integer(value(item, "preDeposit"), "previous deposit"),
        "previous_monthly_rent_10k_krw": integer(value(item, "preMonthlyRent"), "previous monthly rent"),
        "source_file": source_file,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()

    manifest_path = args.input_dir / "manifest.json"
    if not manifest_path.is_file():
        raise SystemExit(f"ERROR: manifest not found: {manifest_path}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    month = str(manifest.get("month", ""))
    if not re.fullmatch(r"\d{6}", month) or not 1 <= int(month[4:]) <= 12:
        raise SystemExit("ERROR: manifest month must be valid YYYYMM")
    if manifest.get("failures"):
        raise SystemExit(
            f"ERROR: manifest has {len(manifest['failures'])} failed districts; refusing to label data complete"
        )

    regions = {}
    district_meta = {}
    for district in manifest.get("districts", []):
        code = str(district.get("lawd_cd", ""))
        name = str(district.get("region_name", ""))
        status = str(district.get("status", ""))
        if not re.fullmatch(r"\d{5}", code) or not name or status not in ("collected", "no_data", "failed"):
            raise SystemExit(f"ERROR: invalid district status metadata: {district}")
        district_meta[code] = {"lawd_cd": code, "region_name": name, "status": status}
        regions[code] = name

    records = manifest.get("records", [])
    rows = []
    files = set()
    for record in records:
        code = str(record.get("lawd_cd", ""))
        name = str(record.get("region_name", ""))
        if not re.fullmatch(r"\d{5}", code) or not name:
            raise SystemExit(f"ERROR: invalid district metadata: {record}")
        regions[code] = name
        relative = str(record.get("raw_file", ""))
        if Path(relative).name != relative or not relative.endswith(".xml"):
            raise SystemExit(f"ERROR: unsafe raw_file path: {relative}")
        if relative in files:
            raise SystemExit(f"ERROR: duplicate XML entry: {relative}")
        files.add(relative)
        source = args.input_dir / relative
        if not source.is_file():
            raise SystemExit(f"ERROR: missing XML file: {source}")
        try:
            root = ET.parse(source).getroot()
        except ET.ParseError as exc:
            raise SystemExit(f"ERROR: malformed XML {relative}: {exc}") from exc
        result_code = (root.findtext(".//header/resultCode") or "").strip()
        if result_code not in ("00", "000"):
            result_message = root.findtext(".//header/resultMsg") or ""
            raise SystemExit(f"ERROR: API result {result_code} in {relative}: {result_message}")
        items = root.findall(".//body/items/item")
        if len(items) != int(record.get("item_count", -1)):
            raise SystemExit(f"ERROR: item count mismatch in {relative}")
        for item in items:
            try:
                rows.append(parse_item(item, code, name, month, relative))
            except (ValueError, TypeError) as exc:
                raise SystemExit(f"ERROR: {relative}: {exc}") from exc

    if not rows:
        raise SystemExit("ERROR: no transaction rows found")
    rows.sort(key=lambda row: (
        row["region_code"], row["contract_date"], row["legal_dong"],
        row["apartment_name"], row["exclusive_area_sqm"], row["floor"],
    ))

    args.output_dir.mkdir(parents=True, exist_ok=True)
    output_csv = args.output_dir / f"molit_apt_rent_{month}.csv"
    with output_csv.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)

    district_counts = Counter(row["region_code"] for row in rows)
    expected = int(manifest.get("district_count", len(regions)))
    if manifest.get("districts") and len(district_meta) != expected:
        raise SystemExit(
            f"ERROR: district manifest has {len(district_meta)} unique districts; expected {expected}"
        )
    if not district_meta:
        district_meta = {
            code: {
                "lawd_cd": code, "region_name": name,
                "status": "collected" if code in district_counts else "no_data",
            }
            for code, name in regions.items()
        }

    district_rows = [
        {**meta, "transaction_rows": district_counts.get(code, 0)}
        for code, meta in sorted(district_meta.items())
    ]
    province_counts = Counter()
    for code, name in regions.items():
        if code in district_counts:
            province_counts[name.split()[0]] += district_counts[code]

    monthly_values = [row["monthly_rent_10k_krw"] for row in rows]
    positive_monthly = sum(value != "" and value > 0 for value in monthly_values)
    zero_monthly = sum(value == 0 for value in monthly_values)
    blank_monthly = sum(value == "" for value in monthly_values)
    contract_types = Counter(row["contract_type"] or "(공란)" for row in rows)
    renewal_rights = Counter(row["renewal_right_used"] or "(공란)" for row in rows)
    status_counts = Counter(row["status"] for row in district_rows)

    summary = {
        "provider": "국토교통부",
        "dataset": "아파트 전월세 실거래가 자료",
        "dataset_kind": "rent",
        "source_url": "https://www.data.go.kr/data/15126474/openapi.do",
        "contract_month": month,
        "expected_district_count": expected,
        "districts_with_transactions": len(district_counts),
        "districts_without_transaction_records": status_counts.get("no_data", 0),
        "districts_failed": status_counts.get("failed", 0),
        "district_status_counts": dict(status_counts),
        "xml_page_count": len(files),
        "transaction_count": len(rows),
        "rows_with_positive_monthly_rent": positive_monthly,
        "rows_with_zero_monthly_rent": zero_monthly,
        "rows_with_blank_monthly_rent": blank_monthly,
        "contract_type_counts": dict(sorted(contract_types.items())),
        "renewal_right_counts": dict(sorted(renewal_rights.items())),
        "province_transaction_counts": dict(sorted(province_counts.items())),
        "district_transaction_counts": district_rows,
        "region_transaction_counts": dict(sorted(district_counts.items())),
        "amount_unit": "10,000 KRW",
        "area_unit": "m²",
        "output_csv": str(output_csv),
        "quality_notes": [
            "Deposit, monthly rent, contract type, contract term and renewal-right fields are preserved from the API.",
            "A monthly rent of zero is counted separately; this pipeline does not relabel contracts as jeonse or wolse.",
            "No-data districts are distinguished from collection failures using the per-district manifest.",
            "Amounts are in 10,000 KRW units; area is square metres.",
        ],
    }
    (args.output_dir / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps({
        key: summary[key] for key in (
            "contract_month", "expected_district_count", "districts_with_transactions",
            "districts_without_transaction_records", "xml_page_count", "transaction_count",
            "rows_with_positive_monthly_rent", "rows_with_zero_monthly_rent",
        )
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
