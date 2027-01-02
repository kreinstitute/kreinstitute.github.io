#!/usr/bin/env python3
"""Normalize official MOLIT apartment lease XML while preserving source fields."""
import argparse
import csv
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from statistics import median
from datetime import date, datetime, timezone, timedelta
from pathlib import Path

FIELDS = [
    "contract_date", "region_code", "region_name", "legal_dong", "apartment_name",
    "lot_number", "exclusive_area_sqm", "build_year", "floor", "lease_type",
    "deposit_10k_krw", "monthly_rent_10k_krw", "contract_type", "contract_period",
    "previous_deposit_10k_krw", "previous_monthly_rent_10k_krw",
    "deposit_10k_krw_per_sqm", "jeonse_deposit_10k_krw_per_sqm",
    "monthly_rent_10k_krw_per_sqm",
    "raw_fields_json", "source_file"
]
KST = timezone(timedelta(hours=9))


def value(item, key):
    return (item.findtext(key) or "").strip()


def amount(raw, field, allow_blank=True):
    raw = raw.replace(",", "").replace(" ", "")
    if not raw and allow_blank:
        return ""
    if not re.fullmatch(r"\d+", raw):
        raise ValueError(f"invalid {field}: {raw!r}")
    return int(raw)


def previous_amount(raw, field):
    """Return a previous-contract amount, or blank when the source reports a negative one.

    MOLIT occasionally delivers values such as -5200. They cannot be real amounts and the
    sign's intent is unknown, so the value is left blank instead of being corrected. The
    original text stays in raw_fields_json. Any other malformed value is still rejected.
    """
    if is_negative(raw):
        return ""
    return amount(raw, field)


def is_negative(raw):
    return bool(re.fullmatch(r"-\d+", raw.replace(",", "").replace(" ", "")))


def parse_item(item, code, name, month, source_file):
    year, mm, day = value(item, "dealYear"), value(item, "dealMonth"), value(item, "dealDay")
    if year != month[:4] or mm.zfill(2) != month[4:]:
        raise ValueError(f"contract period does not match {month}: {year}-{mm}-{day}")
    if not re.fullmatch(r"\d{1,2}", day):
        raise ValueError(f"invalid contract day: {day!r}")
    contract_date = date(int(year), int(mm), int(day)).isoformat()
    raw = {child.tag: (child.text or "").strip() for child in item}
    # Some older records were delivered without an area. The transaction itself is kept
    # and only the per-area values are left blank; a malformed area is still rejected.
    area = value(item, "excluUseAr")
    if area and not re.fullmatch(r"\d+(?:\.\d+)?", area):
        raise ValueError(f"invalid exclusive area: {area!r}")
    floor_raw = value(item, "floor")
    if floor_raw and not re.fullmatch(r"-?\d+", floor_raw):
        raise ValueError(f"invalid floor: {floor_raw!r}")

    # The delivered XML schema does not expose a rentGbn element. Derive the
    # lease category from monthlyRent instead: 0 = jeonse, positive = monthly,
    # blank = unclassified. This is a KREI-derived classification.
    monthly_rent = amount(value(item, "monthlyRent"), "monthlyRent")
    lease_type = "미분류" if monthly_rent == "" else ("전세" if monthly_rent == 0 else "월세")
    deposit = amount(value(item, "deposit"), "deposit")
    area_sqm = float(area) if area else 0.0
    deposit_per_sqm = round(deposit / area_sqm, 4) if deposit != "" and area_sqm > 0 else ""
    jeonse_deposit_per_sqm = (
        round(deposit / area_sqm, 4)
        if lease_type == "전세" and deposit != "" and area_sqm > 0
        else ""
    )
    monthly_rent_per_sqm = (
        round(monthly_rent / area_sqm, 4)
        if lease_type == "월세" and monthly_rent != "" and monthly_rent > 0 and area_sqm > 0
        else ""
    )

    return {
        "contract_date": contract_date,
        "region_code": code,
        "region_name": name,
        "legal_dong": value(item, "umdNm"),
        "apartment_name": value(item, "aptNm"),
        "lot_number": value(item, "jibun"),
        "exclusive_area_sqm": area,
        "build_year": value(item, "buildYear"),
        "floor": int(floor_raw) if floor_raw else "",
        "lease_type": lease_type,
        "deposit_10k_krw": deposit,
        "monthly_rent_10k_krw": monthly_rent,
        "deposit_10k_krw_per_sqm": deposit_per_sqm,
        "jeonse_deposit_10k_krw_per_sqm": jeonse_deposit_per_sqm,
        "monthly_rent_10k_krw_per_sqm": monthly_rent_per_sqm,
        "contract_type": value(item, "contractType"),
        "contract_period": value(item, "contractTerm"),
        "previous_deposit_10k_krw": previous_amount(value(item, "preDeposit"), "preDeposit"),
        "previous_monthly_rent_10k_krw": previous_amount(value(item, "preMonthlyRent"), "preMonthlyRent"),
        "raw_fields_json": json.dumps(raw, ensure_ascii=False, sort_keys=True),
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
        raise SystemExit(f"ERROR: manifest has {len(manifest['failures'])} failed districts; refusing to label data complete")
    districts = {str(row["lawd_cd"]): row for row in manifest.get("districts", [])}
    if len(districts) != int(manifest.get("district_count", len(districts))):
        raise SystemExit("ERROR: district manifest count mismatch")
    rows, seen = [], set()
    negative_previous = Counter()
    blank_area = 0
    for record in manifest.get("records", []):
        filename = str(record.get("raw_file", ""))
        if Path(filename).name != filename or not filename.endswith(".xml") or filename in seen:
            raise SystemExit(f"ERROR: invalid or duplicate XML filename: {filename}")
        seen.add(filename)
        path = args.input_dir / filename
        if not path.is_file():
            raise SystemExit(f"ERROR: missing XML file: {path}")
        try:
            root = ET.parse(path).getroot()
        except ET.ParseError as exc:
            raise SystemExit(f"ERROR: malformed XML {filename}: {exc}")
        result = (root.findtext(".//header/resultCode") or "").strip()
        if result not in ("00", "000"):
            raise SystemExit(f"ERROR: API result {result} in {filename}")
        items = root.findall(".//body/items/item")
        if len(items) != int(record.get("item_count", -1)):
            raise SystemExit(f"ERROR: item count mismatch in {filename}")
        code = str(record["lawd_cd"])
        district = districts.get(code)
        if not district or district.get("status") != "collected":
            raise SystemExit(f"ERROR: XML record references unknown/non-collected district {code}")
        for item in items:
            try:
                rows.append(parse_item(item, code, str(district["region_name"]), month, filename))
            except (ValueError, TypeError) as exc:
                raise SystemExit(f"ERROR: {filename}: {exc}") from exc
            if not value(item, "excluUseAr"):
                blank_area += 1
                print(f"Notice: {filename}: a record without an exclusive area was kept with the area left blank")
            for field in ("preDeposit", "preMonthlyRent"):
                if is_negative(value(item, field)):
                    negative_previous[field] += 1
                    print(f"Notice: {filename}: negative {field} {value(item, field)!r} left blank")
    if not rows:
        raise SystemExit("ERROR: no lease transaction rows found")
    rows.sort(key=lambda row: (row["region_code"], row["contract_date"], row["legal_dong"], row["apartment_name"]))
    args.output_dir.mkdir(parents=True, exist_ok=True)
    output = args.output_dir / f"molit_apt_rent_{month}.csv"
    with output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    counts = Counter(row["region_code"] for row in rows)
    status = Counter(row.get("status") for row in districts.values())
    province = Counter()
    district_deposits, district_monthly = defaultdict(list), defaultdict(list)
    district_deposit_per_sqm, district_monthly_per_sqm = defaultdict(list), defaultdict(list)
    district_jeonse_deposit_per_sqm = defaultdict(list)
    province_deposits, province_monthly = defaultdict(list), defaultdict(list)
    province_deposit_per_sqm, province_monthly_per_sqm = defaultdict(list), defaultdict(list)
    province_jeonse_deposit_per_sqm = defaultdict(list)
    for row in rows:
        code=row["region_code"]
        province_name=str(districts[code]["region_name"]).split()[0]
        province[province_name] += 1
        deposit=row["deposit_10k_krw"]
        monthly=row["monthly_rent_10k_krw"]
        deposit_per_sqm = row["deposit_10k_krw_per_sqm"]
        jeonse_deposit_per_sqm = row["jeonse_deposit_10k_krw_per_sqm"]
        monthly_per_sqm = row["monthly_rent_10k_krw_per_sqm"]
        if deposit != "":
            district_deposits[code].append(deposit)
            province_deposits[province_name].append(deposit)
        if deposit_per_sqm != "":
            district_deposit_per_sqm[code].append(deposit_per_sqm)
            province_deposit_per_sqm[province_name].append(deposit_per_sqm)
        if jeonse_deposit_per_sqm != "":
            district_jeonse_deposit_per_sqm[code].append(jeonse_deposit_per_sqm)
            province_jeonse_deposit_per_sqm[province_name].append(jeonse_deposit_per_sqm)
        if row["lease_type"]=="월세" and monthly != "":
            district_monthly[code].append(monthly)
            province_monthly[province_name].append(monthly)
        if monthly_per_sqm != "":
            district_monthly_per_sqm[code].append(monthly_per_sqm)
            province_monthly_per_sqm[province_name].append(monthly_per_sqm)
    province_price_summary={
        name:{
            "deposit_sample_count":len(deposits),
            "median_deposit_10k_krw":round(median(deposits),2) if deposits else None,
            "monthly_rent_sample_count":len(province_monthly.get(name,[])),
            "median_monthly_rent_10k_krw":round(median(province_monthly[name]),2) if province_monthly.get(name) else None,
            "deposit_per_sqm_sample_count":len(province_deposit_per_sqm.get(name,[])),
            "median_deposit_per_sqm_10k_krw":round(median(province_deposit_per_sqm[name]),2) if province_deposit_per_sqm.get(name) else None,
            "jeonse_deposit_per_sqm_sample_count":len(province_jeonse_deposit_per_sqm.get(name,[])),
            "median_jeonse_deposit_per_sqm_10k_krw":round(median(province_jeonse_deposit_per_sqm[name]),2) if province_jeonse_deposit_per_sqm.get(name) else None,
            "monthly_rent_per_sqm_sample_count":len(province_monthly_per_sqm.get(name,[])),
            "median_monthly_rent_per_sqm_10k_krw":round(median(province_monthly_per_sqm[name]),2) if province_monthly_per_sqm.get(name) else None
        } for name,deposits in sorted(province_deposits.items())
    }
    district_rows=[]
    for code in sorted(districts):
        district=districts[code]
        deposits=district_deposits.get(code,[])
        monthly=district_monthly.get(code,[])
        deposit_per_sqm=district_deposit_per_sqm.get(code,[])
        jeonse_deposit_per_sqm=district_jeonse_deposit_per_sqm.get(code,[])
        monthly_per_sqm=district_monthly_per_sqm.get(code,[])
        district_rows.append({
            "lawd_cd":code,"region_name":district["region_name"],"status":district["status"],
            "transaction_rows":counts.get(code,0),
            "deposit_sample_count":len(deposits),
            "median_deposit_10k_krw":round(median(deposits),2) if deposits else None,
            "monthly_rent_sample_count":len(monthly),
            "median_monthly_rent_10k_krw":round(median(monthly),2) if monthly else None,
            "deposit_per_sqm_sample_count":len(deposit_per_sqm),
            "median_deposit_per_sqm_10k_krw":round(median(deposit_per_sqm),2) if deposit_per_sqm else None,
            "jeonse_deposit_per_sqm_sample_count":len(jeonse_deposit_per_sqm),
            "median_jeonse_deposit_per_sqm_10k_krw":round(median(jeonse_deposit_per_sqm),2) if jeonse_deposit_per_sqm else None,
            "monthly_rent_per_sqm_sample_count":len(monthly_per_sqm),
            "median_monthly_rent_per_sqm_10k_krw":round(median(monthly_per_sqm),2) if monthly_per_sqm else None
        })
    now = datetime.now(timezone.utc)
    summary = {
        "provider": "국토교통부",
        "dataset": "아파트 전월세 실거래가 자료",
        "source_url": "https://www.data.go.kr/data/15126474/openapi.do",
        "contract_month": month,
        "generated_at_utc": now.isoformat(timespec="seconds"),
        "generated_at_kst": now.astimezone(KST).isoformat(timespec="seconds"),
        "expected_district_count": len(districts),
        "districts_with_transactions": len(counts),
        "districts_without_transaction_records": status.get("no_data", 0),
        "districts_failed": status.get("failed", 0),
        "district_status_counts": dict(status),
        "xml_page_count": len(seen),
        "transaction_count": len(rows),
        "lease_type_counts": dict(Counter(row["lease_type"] for row in rows)),
        "lease_type_basis": "월세금액(monthlyRent) 원문 기준: 0=전세, 1 이상=월세, 공란=미분류",
        "negative_previous_amount_counts": dict(negative_previous),
        "blank_area_count": blank_area,
        "province_transaction_counts": dict(sorted(province.items())),
        "district_transaction_counts": district_rows,
        "province_price_summary": province_price_summary,
        "amount_unit": "10,000 KRW",
        "area_unit": "m²",
        "output_csv": str(output),
        "quality_notes": [
            "보증금·월세 금액은 만원 단위 원문을 숫자로 정규화했습니다.",
            "거래별 보증금·월세 금액을 전용면적으로 나눈 단위가격을 산출하고, 지역별 중위값과 표본 수를 집계했습니다.",
            "일반 ㎡당 보증금은 전세·월세 계약의 보증금을 포함하고, 별도 전세 ㎡당 보증금은 월세금액이 0인 전세 분류 계약만 포함합니다.",
            "전세가율 참고치는 동일 지역·동일 계약월의 매매 중위 단위가격과 전세보증금 중위 단위가격을 나눈 값이며, 서로 다른 거래 표본을 사용합니다.",
            "㎡당 월세는 월세로 분류된 양수 월세금액만 포함합니다.",
            "㎡당 금액 단위는 만원/m²이며, 면적 또는 금액이 비어 있거나 면적이 0인 행은 해당 단위가격 산출에서 제외합니다.",
            "API 응답 XML에는 rentGbn 항목이 없어 월세금액(monthlyRent)으로 전세·월세를 파생 분류했습니다.",
            "월세금액 0은 전세, 0 초과는 월세, 공란은 미분류로 표시합니다.",
            "API가 반환한 전체 항목은 raw_fields_json에 보존해 미확인 필드의 손실을 방지합니다.",
            "종전 보증금·종전 월세가 음수로 신고된 경우 해당 칸만 비우고 원문은 raw_fields_json에 보존합니다.",
            "무자료 지역과 수집 실패 지역은 manifest 상태로 구분합니다."
        ],
    }
    (args.output_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: summary[key] for key in ("contract_month", "expected_district_count", "districts_with_transactions", "districts_without_transaction_records", "districts_failed", "xml_page_count", "transaction_count", "lease_type_counts")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
