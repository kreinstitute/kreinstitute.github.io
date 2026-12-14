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
