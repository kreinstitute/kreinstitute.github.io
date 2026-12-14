#!/usr/bin/env python3
"""Normalize official MOLIT apartment-trade XML pages into a reviewable CSV."""
import argparse, csv, json, re, xml.etree.ElementTree as ET
from collections import Counter
from datetime import date
from pathlib import Path

FIELDS = ["contract_date","region_code","region_name","legal_dong","apartment_name","lot_number","building_dong","floor","exclusive_area_sqm","build_year","deal_amount_10k_krw","buyer_type","seller_type","trade_type","cancellation_type_raw","cancellation_date_raw","registration_date_raw","land_leasehold_flag","source_file"]

def val(item, key):
    return (item.findtext(key) or "").strip()

def integer(value, field):
    if value == "": return ""
    if not re.fullmatch(r"-?\d+", value): raise ValueError(f"invalid {field}: {value!r}")
    return int(value)

def parse_item(item, code, name, month, source_file):
    year, mm, day = val(item,"dealYear"), val(item,"dealMonth"), val(item,"dealDay")
    if year != month[:4] or mm.zfill(2) != month[4:]: raise ValueError(f"contract period does not match {month}: {year}-{mm}-{day}")
    if not re.fullmatch(r"\d{1,2}", day): raise ValueError(f"invalid contract day: {day!r}")
    contract_date = date(int(year), int(mm), int(day)).isoformat()
    amount = val(item,"dealAmount").replace(",","").replace(" ","")
    area = val(item,"excluUseAr")
    if not re.fullmatch(r"\d+", amount): raise ValueError(f"invalid deal amount: {amount!r}")
    if not re.fullmatch(r"\d+(?:\.\d+)?", area): raise ValueError(f"invalid exclusive area: {area!r}")
    return {"contract_date":contract_date,"region_code":code,"region_name":name,"legal_dong":val(item,"umdNm"),"apartment_name":val(item,"aptNm"),"lot_number":val(item,"jibun"),"building_dong":val(item,"aptDong"),"floor":integer(val(item,"floor"),"floor"),"exclusive_area_sqm":area,"build_year":integer(val(item,"buildYear"),"build year"),"deal_amount_10k_krw":int(amount),"buyer_type":val(item,"buyerGbn"),"seller_type":val(item,"slerGbn"),"trade_type":val(item,"dealingGbn"),"cancellation_type_raw":val(item,"cdealType"),"cancellation_date_raw":val(item,"cdealDay"),"registration_date_raw":val(item,"rgstDate"),"land_leasehold_flag":val(item,"landLeaseholdGbn"),"source_file":source_file}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input-dir",type=Path,required=True)
    p.add_argument("--output-dir",type=Path,required=True)
    a=p.parse_args(); mp=a.input_dir/"manifest.json"
    if not mp.is_file(): raise SystemExit(f"ERROR: manifest not found: {mp}")
    m=json.loads(mp.read_text(encoding="utf-8")); month=str(m.get("month",""))
    if not re.fullmatch(r"\d{6}",month) or not 1 <= int(month[4:]) <= 12: raise SystemExit("ERROR: manifest month must be valid YYYYMM")
    if m.get("failures"): raise SystemExit(f"ERROR: manifest has {len(m['failures'])} failed districts; refusing to label data complete")
    records=m.get("records",[]); regions={}
    for r in records:
        code=str(r.get("lawd_cd","")); name=str(r.get("region_name",""))
        if not re.fullmatch(r"\d{5}",code) or not name: raise SystemExit(f"ERROR: invalid district metadata: {r}")
        regions[code]=name
    rows=[]; files=set()
    for r in records:
        rel=str(r.get("raw_file",""))
        if Path(rel).name != rel or not rel.endswith(".xml"): raise SystemExit(f"ERROR: unsafe raw_file path: {rel}")
        if rel in files: raise SystemExit(f"ERROR: duplicate XML entry: {rel}")
        files.add(rel); source=a.input_dir/rel
        if not source.is_file(): raise SystemExit(f"ERROR: missing XML file: {source}")
        try: root=ET.parse(source).getroot()
        except ET.ParseError as e: raise SystemExit(f"ERROR: malformed XML {rel}: {e}")
        code_result=(root.findtext(".//header/resultCode") or "").strip()
        if code_result not in ("00","000"): raise SystemExit(f"ERROR: API result {code_result} in {rel}: {root.findtext('.//header/resultMsg')}")
        items=root.findall(".//body/items/item")
        if len(items) != int(r.get("item_count",-1)): raise SystemExit(f"ERROR: item count mismatch in {rel}")
        for item in items:
            try: rows.append(parse_item(item,str(r["lawd_cd"]),regions[str(r["lawd_cd"])],month,rel))
            except (ValueError,TypeError) as e: raise SystemExit(f"ERROR: {rel}: {e}") from e
    if not rows: raise SystemExit("ERROR: no transaction rows found")
    rows.sort(key=lambda x:(x["region_code"],x["contract_date"],x["legal_dong"],x["apartment_name"],x["exclusive_area_sqm"],x["floor"]))
    a.output_dir.mkdir(parents=True,exist_ok=True); out=a.output_dir/f"molit_apt_trade_{month}.csv"
    with out.open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.DictWriter(f,fieldnames=FIELDS); w.writeheader(); w.writerows(rows)
    counts=Counter(x["region_code"] for x in rows); expected=int(m.get("district_count",len(regions)))
    summary={"provider":"국토교통부","dataset":"아파트 매매 실거래가 자료제공 API","contract_month":month,"expected_district_count":expected,"districts_with_transactions":len(counts),"districts_without_transaction_records":max(0,expected-len(counts)),"xml_page_count":len(files),"transaction_count":len(rows),"rows_with_cancellation_or_status_flag":sum(bool(x["cancellation_type_raw"]) for x in rows),"region_transaction_counts":dict(sorted(counts.items())),"output_csv":str(out),"quality_notes":["Cancellation/status fields are preserved verbatim; no interpretation or deletion is applied.","Manifest failures cause processing to stop; districts with no returned records are counted separately.","Amounts are in 10,000 KRW units; area is square metres."]}
    (a.output_dir/"summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({k:summary[k] for k in ("contract_month","expected_district_count","districts_with_transactions","districts_without_transaction_records","xml_page_count","transaction_count","rows_with_cancellation_or_status_flag")},ensure_ascii=False))
if __name__=="__main__": main()
