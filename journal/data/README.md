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

월별 요약은 GitHub Pages에서 최신 현황과 시군구 집계를 표시하기 위한 경량 파일입니다. 상세 거래 CSV는 Git 저장소에 누적하지 않고 Cloudflare R2의 비공개 버킷에 gzip 압축으로 장기 보관합니다. R2 환경변수가 설정되지 않은 동안에는 GitHub Actions artifact만 30일 보관되므로 장기 아카이브가 생성되지 않습니다.

R2 객체 경로:
- 매매 CSV: `molit/sale/YYYY/YYYYMM.csv.gz`
- 매매 요약·검증 manifest: `molit/sale/YYYY/YYYYMM-summary.json`, `YYYYMM-manifest.json`
- 전월세 CSV/요약/manifest: `molit/rent/YYYY/` 아래 동일 규칙

월별 자동수집은 검증이 끝난 CSV를 R2로 업로드하도록 구성합니다. 과거자료 backfill은 `.github/workflows/backfill-molit-apartment-history.yml`에서 매매 또는 전월세 및 전체 기간을 선택해 3개월씩 자동 연속 실행합니다. 최대 252개월(21년) 범위까지 요청할 수 있고, 매 3개월 구간의 수집·검증·R2 업로드가 성공해야 다음 구간을 예약합니다. 실패 지역이 있는 월은 정규화 스크립트가 완전 자료로 표시하지 않으며, R2 업로더는 실패 지역이 0인 요약만 저장합니다.

보관 자료의 공개 조회는 Vercel API `/api/archive-list`와 `/api/archive-data`를 거치며, R2 자격증명은 서버/GitHub Actions secrets에만 저장합니다. 브라우저에서 R2 비밀키를 사용하지 않습니다. 매매·전월세 페이지에서 보관월을 선택해 월별 CSV.gz를 받을 수 있습니다.

주의: 과거 backfill은 현재 공식 시군구 코드 목록을 기준으로 실행합니다. 과거 행정구역 통폐합·법정동/시군구 코드 변경으로 오래된 자료가 누락될 가능성이 있으므로, 연도별 수집 완료 후 지역 코드 이력과 월별 expected district coverage를 추가 검증해야 합니다. 따라서 2006년 이후 전 기간이 이미 완전 수집됐다고 간주해서는 안 됩니다.

초기 공개 요약 기준월: 202611. R2가 설정된 이후 매월 자동 수집분과 수동 backfill 자료가 별도 월별 객체로 누적됩니다.

## 월별 가격 통계 필드

2026년 12월 이후 수집되는 월별 매매·전월세 요약에는 시군구별 가격 중위값과 표본 수를 함께 저장합니다.

- 매매: `median_price_per_sqm_10k_krw` (만원/㎡), `price_sample_count`
- 전월세: `median_deposit_10k_krw` (만원), `median_monthly_rent_10k_krw` (만원/월), 각 표본 수
- 시도별 가격 요약은 `province_price_summary`에 저장합니다.
- 매매 가격 중위값은 해제 거래(`cdealType=O`)를 제외하고 계산하며, 원본 CSV와 전체 신고 건수에는 원자료를 보존합니다.
- 전월세 보증금은 보증금이 확인되는 전체 계약, 월세 중위값은 월세로 분류된 계약만 사용합니다. 전세·월세 혼합 표본의 평균 가격으로 해석하지 않습니다.
- 이 값은 계약 표본의 구성에 영향을 받는 실거래 표본 통계이며, 한국부동산원 공식 가격지수와 다릅니다.

기존 월별 아카이브(202611)는 가격 통계 필드가 없으므로 과거 가격 시계열은 새 수집 월부터 축적합니다. 과거 원본 XML/CSV는 Actions artifact 보관기간이 끝나면 복구가 제한될 수 있습니다.
