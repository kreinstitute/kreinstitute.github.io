#!/usr/bin/env python3
"""Compute the monthly market figures used by KREI JOURNAL.

An issue uses the latest month that has both the official price index and sale
contracts past their 30-day reporting deadline. That is three months before the
issue month: the January issue is based on October. The output holds `metrics`
and `charts` in the format that build_journal_site.py reads, so an editor can
copy them into a new issue.
It contains figures only. Text and interpretation stay with the editors.
"""
import argparse, csv, gzip, io, json, re, sys, time, urllib.error, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import median

METRO = ("서울특별시", "인천광역시", "경기도")
BANDS = [(30000, "3억원 미만"), (60000, "3억~6억원 미만"), (90000, "6억~9억원 미만"), (150000, "9억~15억원 미만"), (None, "15억원 이상")]
YOY_REGIONS = ("전국", "서울", "경기", "인천", "지방")
SEOUL_ZONES = ("도심권", "동남권", "동북권", "서남권", "서북권")
PEAK_REGIONS = ("서울", "울산", "경기", "대전", "부산", "광주", "인천", "세종", "대구")
LONG_RUN = ("서울", "수도권", "지방")
MIN_DISTRICT_SAMPLES = 30
SALE, JEONSE = "apt_sale_transaction_index", "apt_jeonse_transaction_index"
KST = timezone(timedelta(hours=9))


def shift(month, step):
    n = int(month[:4]) * 12 + int(month[4:]) - 1 + step
    return f"{n // 12:04d}{n % 12 + 1:02d}"


def base_month(issue):
    return shift(issue.replace("-", ""), -3)


def share(part, whole):
    return round(part / whole * 100, 1) if whole else None


def change(now, before):
    return round((now / before - 1) * 100, 1) + 0.0 if now is not None and before else None  # + 0.0 turns -0.0 into 0.0


def amount(text):
    text = (text or "").replace(",", "").strip()
    return float(text) if text else None


def whole(value):
    return int(value) if value == int(value) else value


def sale_month(rows):
    """Aggregate one contract month. Cancelled contracts are left out."""
    valid = [(r["region_name"], amount(r["deal_amount_10k_krw"]), amount(r["exclusive_area_sqm"])) for r in rows if not (r["cancellation_type_raw"] or "").strip()]
    valid = [v for v in valid if v[1]]
    if not valid:
        raise ValueError("no valid sale contracts")
    prices, seoul = [v[1] for v in valid], [v[1] for v in valid if v[0].startswith("서울특별시")]
    counts, low = [], 0
    for top, _ in BANDS:
        counts.append(sum(1 for p in prices if p >= low and (top is None or p < top)))
        low = top
    out = {"valid": len(valid), "cancelled": len(rows) - len(valid), "median_10k": whole(median(prices)), "bands": [share(c, len(valid)) for c in counts],
           "metro": sum(1 for v in valid if v[0].split(" ")[0] in METRO), "seoul": len(seoul), "seoul_median_10k": whole(median(seoul)) if seoul else None,
           "seoul_le15": share(sum(1 for p in seoul if p <= 150000), len(seoul)), "small": share(sum(1 for v in valid if v[2] and v[2] <= 60), len(valid))}
    out["metro_share_pct"] = share(out["metro"], out["valid"])
    return out, valid


def short_name(name):
    """서울특별시 강남구 -> 서울 강남구, 경기도 성남시분당구 -> 성남시 분당구."""
    if name.startswith("서울특별시 "):
        return "서울" + name[5:]
    tail = " ".join(name.split(" ")[1:]) or name
    return re.sub(r"시(?=[^ ]+구$)", "시 ", tail)


def district_prices(valid, limit=6):
    groups = defaultdict(list)
    for name, price, area in valid:
        if area:
            groups[name].append(price / area)
    rows = [{"region": short_name(name), "v": round(median(v)), "samples": len(v)} for name, v in groups.items() if len(v) >= MIN_DISTRICT_SAMPLES]
    return sorted(rows, key=lambda r: -r["v"])[:limit]


def rent_month(rows):
    kinds = [r["lease_type"] for r in rows]
    jeonse, monthly = kinds.count("전세"), kinds.count("월세")
    metro = sum(1 for r in rows if r["region_name"].split(" ")[0] in METRO)
    if not jeonse + monthly:
        raise ValueError("no classified leases")
    return {"records": len(rows), "jeonse": jeonse, "monthly": monthly, "jeonse_share_pct": share(jeonse, jeonse + monthly), "monthly_share_pct": share(monthly, jeonse + monthly),
            "metro_records": metro, "metro_share_pct": share(metro, len(rows))}


def index_metrics(records, month):
    """Year-on-year change, distance from the peak and the long-run quarterly series."""
    period, year_ago = f"{month[:4]}-{month[4:]}", f"{int(month[:4]) - 1}-{month[4:]}"
    table = defaultdict(dict)
    for r in records:
        if r["value"] not in ("", None) and r["period"] <= period:
            table[r["series_id"], r["region_name"]][r["period"]] = float(r["value"])
    if period not in table[SALE, "전국"]:
        raise ValueError(f"the price index has no value for {period}")

    def yoy(series, regions):
        rows = [(name, change(table[series, name].get(period), table[series, name].get(year_ago))) for name in regions]
        return [{"region": name, "pct": pct} for name, pct in rows if pct is not None]

    peak = []
    for name in PEAK_REGIONS:
        values = table[SALE, name]
        if period in values:
            peak.append({"region": name, "pct": change(values[period], max(values.values()))})
    peak.sort(key=lambda r: -r["pct"])
    quarters = [p for p in sorted(table[SALE, "전국"]) if p[5:] in ("01", "04", "07", "10")]
    if quarters[-1] != period:
        quarters.append(period)
    previous = shift(month, -1)
    previous = f"{previous[:4]}-{previous[4:]}"
    national = {name: change(table[SALE, name].get(period), table[SALE, name].get(previous)) for name in YOY_REGIONS}
    return ({"sale_yoy": yoy(SALE, YOY_REGIONS), "jeonse_yoy": yoy(JEONSE, YOY_REGIONS), "seoul_zones_yoy": yoy(SALE, SEOUL_ZONES), "from_peak": peak,
             "sale_mom": [{"region": k, "pct": v} for k, v in national.items() if v is not None]},
            {"periods": quarters, "series": {name: [round(table[SALE, name][p], 1) for p in quarters] for name in LONG_RUN}})


def charts(month, base_period):
    label, when = f"{month[:4]}년 {int(month[4:])}월", {"unit": "%", "decimals": 1, "signed": True, "label_key": "region", "value_key": "pct", "source": "한국부동산원 공동주택 실거래가격지수(아파트), KREI 계산"}
    trade = "국토교통부 아파트 매매 실거래 신고 자료, KREI 집계"
    return {
        "YOY": {"title": "아파트 매매 실거래가격지수 변동률", "basis": f"{label}, 전년 동월 대비", **when, "rows_from": "reb_transaction_index.sale_yoy"},
        "JEONSE": {"title": "아파트 전세 실거래가격지수 변동률", "basis": f"{label}, 전년 동월 대비", **when, "rows_from": "reb_transaction_index.jeonse_yoy"},
        "ZONES": {"title": "서울 권역별 매매 실거래가격지수 변동률", "basis": f"{label}, 전년 동월 대비", **when, "rows_from": "reb_transaction_index.seoul_zones_yoy", "sort": True},
        "FROMPEAK": {"title": "역대 고점 대비 매매 실거래가격지수", "basis": label, **when, "rows_from": "reb_transaction_index.from_peak"},
        "BANDS": {"title": "아파트 매매 가격대별 비중", "basis": f"{label} 계약, 해제 제외", "source": trade, "unit": "%", "decimals": 1, "rows_from": "price_bands", "label_key": "band", "value_key": "share"},
        "DISTRICT": {"title": "㎡당 중위 거래가격 상위 시군구", "basis": f"{label} 계약, 표본 {MIN_DISTRICT_SAMPLES}건 이상", "source": trade, "unit": "만원", "rows_from": "district_price", "label_key": "region", "value_key": "v"},
        "LONGRUN": {"title": "아파트 매매 실거래가격지수의 장기 추이", "basis": f"2006년 1월~{label}, 분기별 표시. {base_period}", "source": "한국부동산원 공동주택 실거래가격지수(아파트)", "unit": "", "decimals": 1, "line_from": "long_run_index"},
        "RENT": {"title": "아파트 전월세 계약 분류", "basis": f"{label} 계약월", "unit": "건", "max": "rental.records", "source": "국토교통부 아파트 전월세 실거래가 API, KREI 집계", "groups": [{"name": "", "rows": [["월세", "rental.monthly"], ["전세", "rental.jeonse"]]}]},
    }


def build(issue, load_sale, load_rent, index, now=None):
    now = now or datetime.now(KST)
    month = base_month(issue)
    missing, sales, base_rows = [], {}, None
    for m in (shift(month, -2), shift(month, -1), month, shift(month, -12)):
        rows = load_sale(m)
        if rows is None:
            if m == month:
                raise ValueError(f"no sale archive for {m}")
            missing.append(f"매매 {m}")
            continue
        sales[m], valid = sale_month(rows)
        if m == month:
            base_rows = valid
    leases = {}
    for m in (month, shift(month, -12)):
        rows = load_rent(m)
        if rows is None:
            missing.append(f"전월세 {m}")
        else:
            leases[m] = rent_month(rows)
    before, year = sales.get(shift(month, -1), {}).get("valid"), sales.get(shift(month, -12), {}).get("valid")
    indexes, long_run = index_metrics(index["records"], month)
    base_period = next((s["base_period"] for s in index["series"] if s["series_id"] == SALE), "")
    base_period = re.sub(r"(\d{4})-0?(\d+)=100", r"\1년 \2월=100", base_period)
    indexes["basis"] = f"공동주택 실거래가격지수(아파트), {base_period}, {index['generated_at']} 수집"
    metrics = {
        "molit_sale_trades": sales,
        "sale_change": {"mom_pct": change(sales[month]["valid"], before), "yoy_pct": change(sales[month]["valid"], year)},
        "price_bands": [{"band": name, "share": value} for (_, name), value in zip(BANDS, sales[month]["bands"])],
        "district_price": district_prices(base_rows),
        "reb_transaction_index": indexes, "long_run_index": long_run,
    }
    chart = charts(month, base_period)
    if month in leases:
        metrics["rental"] = leases[month]
        metrics["rental_change"] = {"yoy_pct": change(leases[month]["records"], leases.get(shift(month, -12), {}).get("records"))}
    else:
        del chart["RENT"]
    if not metrics["district_price"]:
        del chart["DISTRICT"]  # A chart without rows cannot be drawn.
    return {"schema": "krei.monthly-review.v1", "issue": issue, "base_month": month, "generated_at": now.strftime("%Y-%m-%d"), "status": "REVIEW", "missing": missing,
            "notes": ["매매는 계약월 기준이며 해제 신고된 계약을 제외했다. 수집 이후 신고되거나 해제된 계약은 반영되지 않는다.",
                      "중위가격은 그달에 거래된 주택의 구성에 따라 달라지므로 가격 상승률로 해석하지 않는다.",
                      "전월세는 신고된 계약만 집계한 값이다.", "실거래가격지수의 최근 값은 이후 수정될 수 있다."],
            "sources": [{"organization": "국토교통부", "title": "아파트 매매 실거래가 자료", "url": "https://www.data.go.kr/data/15126469/openapi.do"},
                        {"organization": "국토교통부", "title": "아파트 전월세 실거래가 자료", "url": "https://www.data.go.kr/data/15126474/openapi.do"},
                        {"organization": "한국부동산원", "title": "공동주택 매매 실거래가격지수", "url": "https://www.reb.or.kr/r-one/portal/stat/easyStatPage/A_2024_00178.do"},
                        {"organization": "한국부동산원", "title": "공동주택 전세 실거래가격지수", "url": "https://www.reb.or.kr/r-one/portal/stat/easyStatPage/A_2024_00182.do"}],
            "metrics": metrics, "charts": chart}


def read_archive(raw):
    return list(csv.DictReader(io.StringIO(gzip.decompress(raw).decode("utf-8-sig"))))


def archive_loader(path, attempts=4):
    urls = {m["month"]: m["downloadUrl"] for m in json.loads(path.read_text(encoding="utf-8"))["months"]}

    def load(month):
        if month not in urls:
            return None
        for attempt in range(attempts):
            try:
                with urllib.request.urlopen(urls[month], timeout=90) as response:
                    return read_archive(response.read())
            except (urllib.error.URLError, TimeoutError, ConnectionError, EOFError, OSError) as error:
                if attempt == attempts - 1:
                    raise RuntimeError(f"could not download {month}: {error}")
                time.sleep(2 ** attempt)
    return load


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--issue", help="issue month, YYYY-MM (default: next month)")
    parser.add_argument("--data", type=Path, default=Path("journal/data"))
    parser.add_argument("--output-dir", type=Path, default=Path("journal/data/monthly-review"))
    args = parser.parse_args()
    today = datetime.now(KST)
    following = shift(today.strftime("%Y%m"), 1)
    issue = args.issue or f"{following[:4]}-{following[4:]}"
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", issue):
        sys.exit("ERROR: --issue must be YYYY-MM")
    try:
        result = build(issue, archive_loader(args.data / "molit/archive-index.json"), archive_loader(args.data / "molit-rent/archive-index.json"),
                       json.loads((args.data / "reb/latest-data.json").read_text(encoding="utf-8")), today)
    except (ValueError, RuntimeError) as error:
        sys.exit(f"ERROR: {error}")
    target = args.output_dir / f"{issue}.json"
    if target.exists():
        old = json.loads(target.read_text(encoding="utf-8"))
        if {**old, "generated_at": ""} == {**result, "generated_at": ""}:
            print(f"{target} is already current")
            return
    args.output_dir.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{target}: base month {result['base_month']}, missing {result['missing'] or 'none'}")


if __name__ == "__main__":
    main()
