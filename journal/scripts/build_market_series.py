#!/usr/bin/env python3
"""Build the per-province monthly series behind the regional market trend chart.

Combines MOLIT sale/rent summaries, resident registration population and
Applyhome move-in schedules. Existing files are the base, so each run only has
to supply the months or sources that changed.
"""
import argparse, csv, gzip, io, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import median

FIRST_MONTH = "200601"
MIN_PRICE_SAMPLES = 5
RECENT_MONTHS = 4
MOVEIN_FIRST_MONTH = "202301"  # Applyhome notices start in 2020-02; earlier move-ins would be incomplete.
RELEASE_URL = "https://github.com/kreinstitute/kreinstitute.github.io/releases/download/krei-molit-{dataset}-archive/{month}-summary.json"
NOTICES_URL = "https://krei-subscription-insight.vercel.app/api/notices"
POPULATION_URL = "https://jumin.mois.go.kr/downloadCsv.do?searchYearMonth=month&xlsStats=2"
# The nationwide median needs every transaction, not the provincial medians.
NATIONAL = "00000"
NATIONAL_NAME = "전국"
NATIONAL_BATCH = 12  # Released months read per run for the nationwide figures.
SEJONG_FIRST_MONTH = "201207"
FIELDS = ("sale", "price", "jeonseCount", "jeonse", "wolseCount", "wolse", "pop")
# Regions renamed or recoded without a boundary change: current code -> former codes.
RENAMED_PROVINCES = {"51": "42", "52": "45"}
FORMER_CODES = {
    "12210": ["29110"], "12240": ["29140"], "12270": ["29155"], "12300": ["29170"], "12330": ["29200"],
    "12110": ["46110"], "12130": ["46130"], "12150": ["46150"], "12170": ["46170"], "12190": ["46230"],
    "12710": ["46710"], "12720": ["46720"], "12730": ["46730"], "12740": ["46770"], "12750": ["46780"],
    "12760": ["46790"], "12770": ["46800"], "12780": ["46810"], "12790": ["46820"], "12800": ["46830"],
    "12810": ["46840"], "12820": ["46860"], "12830": ["46870"], "12840": ["46880"], "12850": ["46890"],
    "12860": ["46900"], "12870": ["46910"],
    "27720": ["47720"], "28177": ["28170"], "41192": ["41195"], "41194": ["41197"], "41196": ["41199"],
    "41670": ["41730"], "44270": ["44830"],
}
PROVINCE_ALIASES = {
    "서울": "서울특별시", "부산": "부산광역시", "대구": "대구광역시", "인천": "인천광역시", "대전": "대전광역시",
    "울산": "울산광역시", "세종": "세종특별자치시", "경기": "경기도", "충북": "충청북도", "충남": "충청남도",
    "경북": "경상북도", "경남": "경상남도", "제주": "제주특별자치도", "제주도": "제주특별자치도",
    "강원": "강원특별자치도", "강원도": "강원특별자치도", "전북": "전북특별자치도", "전라북도": "전북특별자치도",
    "전남": "전남광주통합특별시", "전라남도": "전남광주통합특별시", "광주": "전남광주통합특별시", "광주광역시": "전남광주통합특별시",
}


def month_range(first, last):
    year, month = int(first[:4]), int(first[4:])
    months = []
    while f"{year:04d}{month:02d}" <= last:
        months.append(f"{year:04d}{month:02d}")
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return months


def read_regions(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        rows = [(r["lawd_cd"].strip(), r["region_name"].strip()) for r in csv.DictReader(handle)]
    # A city code whose districts have their own codes never carries transactions.
    parents = {code for code, name in rows if any(other != code and other_name.startswith(name) and other[:4] == code[:4]
               and code.endswith("0") for other, other_name in rows)}
    parents.add("36000")
    regions = {code: name for code, name in rows if code not in parents}
    provinces = {}
    for code, name in rows:
        provinces.setdefault(code[:2], name.split(" ")[0])
    return regions, provinces


def fetch(url, data=None, attempts=4, timeout=90):
    last = None
    for attempt in range(attempts):
        try:
            request = urllib.request.Request(url, data=data, headers={"User-Agent": "Mozilla/5.0 (compatible; KREI-JOURNAL/1.0)"})
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.read()
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return None
            last = exc
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            last = exc
        time.sleep(2 ** attempt)
    raise RuntimeError(f"request failed: {url.split('?')[0]}: {last}")


def national_statistics(dataset, rows):
    """Nationwide counts and medians from normalized transactions, with the same rules as the provincial figures."""
    def middle(values):
        return round(median(values), 2) if values else None
    if dataset == "sale":
        prices = [float(r["deal_amount_10k_krw"]) / float(r["exclusive_area_sqm"]) for r in rows
                  if r["cancellation_type_raw"] != "O" and float(r["exclusive_area_sqm"] or 0) > 0]
        return {"price_sample_count": len(prices), "median_price_per_sqm_10k_krw": middle(prices)}
    jeonse, rents = [], []
    for r in rows:
        if r["jeonse_deposit_10k_krw_per_sqm"] not in ("", None):
            jeonse.append(float(r["jeonse_deposit_10k_krw_per_sqm"]))
        if r["lease_type"] == "월세" and r["monthly_rent_10k_krw"] not in ("", None):
            rents.append(float(r["monthly_rent_10k_krw"]))
    return {"jeonse_deposit_per_sqm_sample_count": len(jeonse), "median_jeonse_deposit_per_sqm_10k_krw": middle(jeonse),
            "monthly_rent_sample_count": len(rents), "median_monthly_rent_10k_krw": middle(rents)}


def released_national(dataset, url):
    raw = fetch(url, timeout=180)
    if raw is None:
        raise RuntimeError(f"released transactions are missing: {url}")
    return national_statistics(dataset, csv.DictReader(io.StringIO(gzip.decompress(raw).decode("utf-8-sig"))))


class Series:
    def __init__(self, directory, regions, provinces):
        self.directory, self.regions, self.provinces = directory, regions, provinces
        self.values, self.movein, self.meta = {}, {}, {}
        index = directory / "index.json"
        if index.exists():
            self.meta = json.loads(index.read_text(encoding="utf-8"))
        for prefix in [NATIONAL[:2], *provinces]:
            path = directory / f"{prefix}.json"
            if not path.exists():
                continue
            old = json.loads(path.read_text(encoding="utf-8"))
            self.movein.update(old.get("movein", {}))
            for code, region in old["regions"].items():
                for field in FIELDS:
                    for month, value in zip(old["months"], region.get(field, [])):
                        if value is not None:
                            self.set(code, field, month, value)

    def set(self, code, field, month, value):
        cell = self.values.setdefault(code, {}).setdefault(field, {})
        if value is None:
            cell.pop(month, None)
        else:
            cell[month] = value

    def rows(self, summary):
        """Yield (code, statistics) for every district and province in a summary."""
        for row in summary["district_transaction_counts"]:
            if row["lawd_cd"] in self.regions:
                yield row["lawd_cd"], row
        by_name = {name: prefix for prefix, name in self.provinces.items()}
        for name, row in summary.get("province_price_summary", {}).items():
            if name in by_name:
                yield by_name[name] + "000", row
        if summary.get("national_price_summary"):
            yield NATIONAL, summary["national_price_summary"]

    def expected_provinces(self, month):
        return [p for p in self.provinces if p != "36" or month >= SEJONG_FIRST_MONTH]

    def covers_every_province(self, field, month):
        return all(self.values.get(p + "000", {}).get(field, {}).get(month) for p in self.expected_provinces(month))

    def national_is_current(self, field, month):
        """False until the nationwide count equals the provinces, for example after a month is collected again."""
        total = sum(self.values.get(p + "000", {}).get(field, {}).get(month) or 0 for p in self.provinces)
        return self.values.get(NATIONAL, {}).get(field, {}).get(month) == total

    def add_national_totals(self):
        """Population and move-ins are sums. A month missing any province is left out."""
        self.values.get(NATIONAL, {}).pop("pop", None)
        for month in self.months_with("pop"):
            if self.covers_every_province("pop", month):
                self.set(NATIONAL, "pop", month, sum(self.values[p + "000"]["pop"][month] for p in self.expected_provinces(month)))
        total = {}
        for prefix in self.provinces:
            for month, units in self.movein.get(prefix + "000", {}).items():
                total[month] = total.get(month, 0) + units
        self.movein[NATIONAL] = dict(sorted(total.items()))

    def national_body(self, months):
        values = self.values.get(NATIONAL, {})
        region = {"name": NATIONAL_NAME}
        for field in FIELDS:
            if not values.get(field):
                continue
            base = {"price": "sale", "jeonse": "jeonseCount", "wolse": "wolseCount"}.get(field, field)
            region[field] = [values[field].get(m) if self.covers_every_province(base, m) else None for m in months]
        return {"province": NATIONAL[:2], "name": NATIONAL_NAME, "months": months, "regions": {NATIONAL: region},
                "movein": {NATIONAL: self.movein[NATIONAL]}}

    def add_sale(self, summary):
        month = str(summary["contract_month"])
        for code, row in self.rows(summary):
            count = int(row.get("price_sample_count") or 0)
            self.set(code, "sale", month, count)
            self.set(code, "price", month, round(row["median_price_per_sqm_10k_krw"], 1)
                     if count >= MIN_PRICE_SAMPLES and row.get("median_price_per_sqm_10k_krw") is not None else None)

    def add_rent(self, summary):
        month = str(summary["contract_month"])
        for code, row in self.rows(summary):
            jeonse, wolse = int(row.get("jeonse_deposit_per_sqm_sample_count") or 0), int(row.get("monthly_rent_sample_count") or 0)
            self.set(code, "jeonseCount", month, jeonse)
            self.set(code, "wolseCount", month, wolse)
            self.set(code, "jeonse", month, round(row["median_jeonse_deposit_per_sqm_10k_krw"], 1)
                     if jeonse >= MIN_PRICE_SAMPLES and row.get("median_jeonse_deposit_per_sqm_10k_krw") is not None else None)
            self.set(code, "wolse", month, round(row["median_monthly_rent_10k_krw"], 1)
                     if wolse >= MIN_PRICE_SAMPLES and row.get("median_monthly_rent_10k_krw") is not None else None)

    def months_with(self, field):
        return sorted({m for code, v in self.values.items() if code.endswith("000") and code != NATIONAL for m in v.get(field, {})})

    def recent(self):
        """Latest four months of every district, for the month-on-month comparison tables."""
        result = {"regions": {code: {"name": name} for code, name in sorted(self.regions.items())}}
        for kind, base, fields in (("sale", "sale", ("sale", "price")),
                                   ("rent", "jeonseCount", ("jeonseCount", "jeonse", "wolseCount", "wolse"))):
            available = self.months_with(base)
            months = month_range(FIRST_MONTH, available[-1])[-RECENT_MONTHS:] if available else []
            result[kind + "Months"] = months
            result[kind + "Complete"] = len(months) == RECENT_MONTHS and set(months) <= set(available)
            for code, row in result["regions"].items():
                for field in fields:
                    values = self.values.get(code, {}).get(field, {})
                    row[field] = [values.get(month) for month in months]
        return result

    def write(self, updated=None):
        self.directory.mkdir(parents=True, exist_ok=True)
        last = max((m for v in self.values.values() for f in v.values() for m in f), default=FIRST_MONTH)
        months = month_range(FIRST_MONTH, last)
        for prefix, province in self.provinces.items():
            codes = [prefix + "000"] + sorted(c for c in self.regions if c[:2] == prefix)
            regions = {}
            for code in codes:
                values = self.values.get(code, {})
                name = province if code.endswith("000") else self.regions[code]
                regions[code] = {"name": name, **{f: [values.get(f, {}).get(m) for m in months] for f in FIELDS if values.get(f)}}
            body = {"province": prefix, "name": province, "months": months, "regions": regions,
                    "movein": {c: self.movein[c] for c in codes if self.movein.get(c)}}
            write_json(self.directory / f"{prefix}.json", body)
        self.add_national_totals()
        write_json(self.directory / f"{NATIONAL[:2]}.json", self.national_body(months))
        write_json(self.directory / "recent.json", self.recent())
        meta = dict(self.meta)
        meta.update({
            "minPriceSamples": MIN_PRICE_SAMPLES, "moveinFirstMonth": MOVEIN_FIRST_MONTH,
            "saleMonths": self.months_with("sale"), "rentMonths": self.months_with("jeonseCount"),
            "populationMonths": self.months_with("pop")[:1] + self.months_with("pop")[-1:],
            "provinces": [{"code": p, "name": n} for p, n in self.provinces.items()],
            "regions": [{"code": c, "name": n} for c, n in sorted(self.regions.items())],
        })
        meta.update(updated or {})
        write_json(self.directory / "index.json", meta)


def write_json(path, body):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(path)


def parse_population(text):
    """Return {10-digit code: {YYYYMM: residents}} from the ministry's CSV."""
    rows = list(csv.reader(io.StringIO(text)))
    columns = [(i, "".join(m.groups())) for i, h in enumerate(rows[0]) for m in [re.match(r"(\d{4})년(\d{2})월_총인구수", h)] if m]
    if not columns:
        raise RuntimeError("population CSV has no monthly total columns")
    result = {}
    for row in rows[1:]:
        match = re.search(r"\((\d{10})\)", row[0]) if row else None
        if match:
            for i, month in columns:
                value = row[i].replace(",", "").strip() if i < len(row) else ""
                if value.isdigit() and int(value) > 0:
                    result.setdefault(match.group(1), {})[month] = int(value)
    return result


def fetch_population(first, last):
    form = {"sltOrgType": "2", "sltOrgLvl1": "A", "sltOrgLvl2": "", "gender": "gender", "genderPer": "genderPer",
            "generation": "generation", "sltUndefType": "", "searchYearStart": first[:4], "searchMonthStart": first[4:],
            "searchYearEnd": last[:4], "searchMonthEnd": last[4:], "sltOrderType": "1", "sltOrderValue": "ASC",
            "category": "month", "state": "2"}
    return parse_population(fetch(POPULATION_URL, urllib.parse.urlencode(form).encode()).decode("cp949"))


def add_population(series, population):
    def former(code):
        if code in FORMER_CODES:
            return FORMER_CODES[code]
        return [RENAMED_PROVINCES[code[:2]] + code[2:]] if code[:2] in RENAMED_PROVINCES else []
    for code in series.regions:
        for source in former(code) + [code]:
            for month, value in population.get(source + "00000", {}).items():
                series.set(code, "pop", month, value)
    for prefix in series.provinces:
        old = RENAMED_PROVINCES.get(prefix)
        if prefix == "12":
            south, gwangju = population.get("4600000000", {}), population.get("2900000000", {})
            for month in south.keys() & gwangju.keys():
                series.set("12000", "pop", month, south[month] + gwangju[month])
        for source in ([old] if old else []) + [prefix]:
            for month, value in population.get(source + "00000000", {}).items():
                series.set(prefix + "000", "pop", month, value)


def fetch_notices():
    rows, page = [], 1
    while True:
        body = json.loads(fetch(f"{NOTICES_URL}?page={page}&perPage=30"))
        batch = body.get("data") or []
        rows += batch
        if not batch or len(rows) >= int(body.get("matchCount") or 0):
            break
        page += 1
        if page > 400:
            raise RuntimeError("too many notice pages")
    if len(rows) < int(body.get("matchCount") or 0):
        raise RuntimeError("notice list is incomplete")
    return rows


def locate(address, regions, provinces, dongs=None):
    """Return (district code or None, province prefix or None) for a supply address."""
    parts = str(address or "").replace("특례시", "시").split()
    if not parts:
        return None, None
    province = PROVINCE_ALIASES.get(parts[0]) or PROVINCE_ALIASES.get(re.sub("시$", "", parts[0]), parts[0])
    prefix = next((p for p, name in provinces.items() if name == province), None)
    if prefix is None and parts[0].startswith("광주연구개발특구"):
        prefix = "12"
    if parts[0] == "광주시" and not (len(parts) > 1 and re.fullmatch("[동서남북]구|광산구", parts[1])):
        prefix = None  # Gwangju-si in Gyeonggi, not the metropolitan city.
    if prefix == "36":
        return "36110", prefix
    text = "".join(parts if prefix is None else parts[1:])
    matches = []
    for code, name in regions.items():
        tail = "".join(name.split()[1:])
        if not tail or prefix not in (None, code[:2]) or (prefix is None and len(tail) < 3):
            continue
        # Notices sometimes drop "시" ("성남수정구", "김포 풍무지구").
        for form in {tail, tail.replace("시", "", 1)} if tail.find("시") > 0 else {tail}:
            if len(form) >= 2 and text.startswith(form):
                matches.append((len(form), code))
    if matches:
        longest = max(matches)[0]
        found = {code for size, code in matches if size == longest}
        if len(found) == 1:
            code = found.pop()
            return code, code[:2]
    # Districts created by a recent split are recognised by the neighbourhood name.
    for area, names in (dongs or {}).items():
        area_prefix, city = area.split(":")
        if prefix in (None, area_prefix) and (text.startswith(city) or (prefix is None and text.startswith(city[:-1]))):
            hits = [(len(word), code) for word, code in names.items() if word in text]
            return (max(hits)[1] if hits else None), area_prefix
    return None, prefix


def build_movein(notices, regions, provinces, dongs=None):
    latest = {}
    for row in sorted(notices, key=lambda r: str(r.get("RCRIT_PBLANC_DE") or "")):
        # A project announced again (for example after a cancellation) counts once.
        latest[(re.sub(r"\s", "", str(row.get("HOUSE_NM"))), re.sub(r"\s", "", str(row.get("HSSPLY_ADRES"))))] = row
    result, unplaced = {}, 0
    for row in latest.values():
        month, units = str(row.get("MVN_PREARNGE_YM") or ""), int(row.get("TOT_SUPLY_HSHLDCO") or 0)
        if not re.fullmatch(r"\d{6}", month) or month < MOVEIN_FIRST_MONTH or units <= 0:
            continue
        code, prefix = locate(row.get("HSSPLY_ADRES"), regions, provinces, dongs)
        if prefix is None:
            unplaced += 1
            continue
        for key in [prefix + "000"] + ([code] if code else []):
            result.setdefault(key, {})
            result[key][month] = result[key].get(month, 0) + units
    return {k: dict(sorted(v.items())) for k, v in result.items()}, unplaced


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--codes", type=Path, required=True)
    p.add_argument("--output-dir", type=Path, required=True)
    p.add_argument("--sale-summary", type=Path, nargs="*", default=[])
    p.add_argument("--rent-summary", type=Path, nargs="*", default=[])
    p.add_argument("--archive-index", type=Path, nargs="*", default=[], help="Load released summaries missing from the series")
    p.add_argument("--population-csv", type=Path, nargs="*", default=[])
    p.add_argument("--population-months", type=int, default=0, help="Download the latest N months of population")
    p.add_argument("--movein", action="store_true", help="Download the Applyhome move-in schedule")
    p.add_argument("--dongs", type=Path, help="Neighbourhood names of recently split districts")
    a = p.parse_args()
    series = Series(a.output_dir, *read_regions(a.codes))
    now = datetime.now(timezone(timedelta(hours=9)))
    updated = {}
    for paths, add in ((a.sale_summary, series.add_sale), (a.rent_summary, series.add_rent)):
        for path in paths:
            add(json.loads(path.read_text(encoding="utf-8")))
    for path in a.archive_index:
        archive = json.loads(path.read_text(encoding="utf-8"))
        dataset = archive["dataset"]
        have = set(series.months_with("sale" if dataset == "sale" else "jeonseCount"))
        for item in archive["months"]:
            if item["month"] in have:
                continue
            raw = fetch(RELEASE_URL.format(dataset=dataset, month=item["month"]))
            if raw is None:
                raise RuntimeError(f"released summary is missing: {dataset} {item['month']}")
            (series.add_sale if dataset == "sale" else series.add_rent)(json.loads(raw))
        # Summaries have no nationwide median, so new and corrected months are worked out from the released transactions.
        count = "sale" if dataset == "sale" else "jeonseCount"
        waiting = sorted((i for i in archive["months"] if series.covers_every_province(count, i["month"])
                          and not series.national_is_current(count, i["month"])), key=lambda i: i["month"], reverse=True)
        for item in waiting[:NATIONAL_BATCH]:
            try:
                national = released_national(dataset, item["downloadUrl"])
            except (RuntimeError, OSError, ValueError, KeyError) as exc:
                print(f"::warning::Nationwide {dataset} {item['month']} was not added: {exc}")
                break
            add = series.add_sale if dataset == "sale" else series.add_rent
            add({"contract_month": item["month"], "district_transaction_counts": [], "national_price_summary": national})
    for path in a.population_csv:
        add_population(series, parse_population(path.read_text(encoding="cp949")))
    if a.population_months:
        last = now.replace(day=1) - timedelta(days=1)
        first = last
        for _ in range(a.population_months - 1):
            first = first.replace(day=1) - timedelta(days=1)
        add_population(series, fetch_population(first.strftime("%Y%m"), last.strftime("%Y%m")))
    if a.movein:
        dongs = json.loads(a.dongs.read_text(encoding="utf-8")) if a.dongs else None
        series.movein, unplaced = build_movein(fetch_notices(), series.regions, series.provinces, dongs)
        updated["moveinUpdated"] = now.strftime("%Y-%m-%d")
        print(f"Move-in schedule: {len(series.movein)} regions; {unplaced} notices without a recognised province.")
    series.write(updated)
    print(f"Sale months {len(series.months_with('sale'))}; rent months {len(series.months_with('jeonseCount'))}; population months {len(series.months_with('pop'))}.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
