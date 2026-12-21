# KREI JOURNAL 데이터 관리 규칙

이 폴더에는 월호별 원자료와 정리 데이터를 보관합니다. 원본 통계 파일은 출처의 이용조건을 확인하고, 재배포가 허용되지 않는 자료는 원본 대신 출처 URL과 필요한 분석 결과만 저장합니다.

## 권장 구조
```
journal/issues/YYYY-MM/
  sources.json       # 사용한 원문 자료, 발표일, 기준일, 수집일
  data/
    housing_prices.csv
    transactions.csv
    supply.csv
    macro.csv
```

## CSV 공통 필드
- `series_id`: 시계열을 식별하는 고유 ID
- `period`: 통계 기준 시점(예: 2026-11 또는 2026-Q3)
- `region`: 지역명 또는 지역 코드
- `value`: 수치
- `unit`: 단위(%, 호, 건, 천원 등)
- `source_id`: 출처 기관 ID
- `source_url`: 개별 통계표·보도자료 원문 URL
- `published_at`: 발표일(YYYY-MM-DD)
- `collected_at`: 수집일(YYYY-MM-DD)
- `status`: preliminary 또는 final
- `notes`: 계절조정, 정의 변경 등 주의사항

## 품질관리
1. 원본을 덮어쓰지 않고 수집본과 가공본을 분리합니다.
2. 숫자에는 단위와 기준 시점을 반드시 붙입니다.
3. 전월비·전년동월비 계산 시 비교 대상 기간이 일치하는지 확인합니다.
4. 지표 정의나 산출방법이 바뀌면 시계열 단절 가능성을 표시합니다.
5. 누락값을 0으로 대체하지 않습니다.
6. 모든 공개 차트에는 출처와 기준 시점을 표기합니다.

## 국토교통부 아파트 실거래가 월별 요약 아카이브

- 매매 최신 요약: `molit/latest-summary.json`
- 매매 월별 스냅샷: `molit/monthly/YYYYMM-summary.json`
- 전월세 최신 요약: `molit-rent/latest-summary.json`
- 전월세 월별 스냅샷: `molit-rent/monthly/YYYYMM-summary.json`

월별 스냅샷은 전국 시군구별 수집 상태·거래 건수와 시도별 집계 등 경량 요약 통계를 보존합니다. 원본 XML 및 정규화 CSV는 Git 저장소에 무제한 누적하지 않고 GitHub Actions artifact(30일 보관)에 별도 보관합니다. 월별 스냅샷은 동일 월 재수집 시 최신 원자료 기준으로 갱신됩니다.

초기 아카이브 기준월: 202611. 이후 매월 자동 수집 workflow가 새 월의 스냅샷을 추가합니다.

## 월별 가격 통계 필드

2026년 12월 이후 수집되는 월별 매매·전월세 요약에는 시군구별 가격 중위값과 표본 수를 함께 저장합니다.

- 매매: `median_price_per_sqm_10k_krw` (만원/㎡), `price_sample_count`
- 전월세: `median_deposit_10k_krw` (만원), `median_monthly_rent_10k_krw` (만원/월), 각 표본 수
- 시도별 가격 요약은 `province_price_summary`에 저장합니다.
- 매매 가격 중위값은 해제 거래(`cdealType=O`)를 제외하고 계산하며, 원본 CSV와 전체 신고 건수에는 원자료를 보존합니다.
- 전월세 보증금은 보증금이 확인되는 전체 계약, 월세 중위값은 월세로 분류된 계약만 사용합니다. 전세·월세 혼합 표본의 평균 가격으로 해석하지 않습니다.
- 이 값은 계약 표본의 구성에 영향을 받는 실거래 표본 통계이며, 한국부동산원 공식 가격지수와 다릅니다.

기존 월별 아카이브(202611)는 가격 통계 필드가 없으므로 과거 가격 시계열은 새 수집 월부터 축적합니다. 과거 원본 XML/CSV는 Actions artifact 보관기간이 끝나면 복구가 제한될 수 있습니다.
