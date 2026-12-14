# KREI 월간 부동산 통계 데이터 파이프라인

## 목적
공식 기관에서 내려받은 월간 CSV를 공통 형식으로 검증하고, 동일 지표·지역·단위의 전월비와 전년동월비를 계산합니다. 외부 사이트를 무단 크롤링하거나 값을 추정하지 않습니다.

## 현재 범위와 한계
- 입력은 운영진이 공식 원문에서 내려받아 저장한 CSV입니다.
- API 자동 호출·인증키 사용·웹 크롤링은 아직 연결하지 않았습니다.
- 월간 지표(YYYY-MM)만 처리합니다. 분기·연간 자료는 별도 방법론을 확정하기 전까지 거부합니다.
- 전월비/전년동월비는 동일한 series_id, region, unit 조합의 정확한 비교 기간이 있을 때만 계산합니다.
- 비교 기간 자료가 없거나 이전 값이 0이면 변화율을 비워 둡니다. 누락값은 0으로 채우지 않습니다.
- 잠정치와 확정치는 status로 구분하고, 수정·대체 여부는 notes에 기록합니다.

## 입력 파일
월호 폴더의 `data/market_data.csv`에 아래 열을 포함합니다.

```csv
series_id,period,region,value,unit,source_id,source_url,published_at,collected_at,status,notes
```

예시 행은 실제 통계가 아닌 가짜 값으로 혼동될 수 있으므로 저장소에 넣지 않습니다. 첫 행은 헤더만 있는 빈 템플릿입니다.

### 필드 작성 원칙
- `series_id`: 같은 정의의 지표에 월별로 동일한 ID 사용 (예: reb_apartment_sale_index)
- `period`: 통계 기준 월 YYYY-MM
- `region`: 원문 표기와 일치하는 지역명 또는 코드
- `value`: 원문 숫자. 쉼표·단위 기호 없이 숫자만 입력
- `unit`: 지수, %, 건, 호 등 원문 단위
- `source_id`: `journal/data-sources.json`에 정의된 기관 ID
- `source_url`: 개별 통계표/보도자료의 직접 URL(HTTPS)
- `published_at`: 실제 발표일, `collected_at`: 실제 수집일
- `status`: preliminary 또는 final
- `notes`: 계절조정, 표본·기준 변경 등 주의사항

## 국토교통부 아파트 매매 원자료 정규화\n\n수집 workflow는 원본 XML과 manifest를 저장한 뒤 `journal/scripts/parse_molit_apt_trade.py`를 실행해 월별 통합 CSV와 `summary.json`을 생성합니다. CSV는 계약일, 법정동, 단지, 전용면적, 층, 준공연도, 거래금액(만원), 거래유형 및 API의 해제·상태 원문 필드를 포함합니다. 해제 관련 필드는 의미를 추정하지 않고 원문 그대로 보존합니다. 수집 실패 지역이 manifest에 있으면 정규화를 중단하며, 거래가 반환되지 않은 지역은 실패와 별도로 집계합니다.\n\n```bash\npython journal/scripts/parse_molit_apt_trade.py --input-dir build/molit/202611 --output-dir build/molit/processed\n```\n\n## 로컬 실행
Python 3 표준 라이브러리만 사용합니다.

```bash
python journal/scripts/process_market_data.py journal/issues/2027-01/data/market_data.csv --output-dir build/market-data
```

생성물:
- `market_metrics.csv`: 원자료와 계산된 전월비·전년동월비
- `summary.json`: 처리 건수, 지역·기간 범위, 비교값 누락 건수

## 공개 전 검수
1. 원문 표와 입력 CSV의 숫자·단위·지역·기준월을 대조합니다.
2. 동일 series_id가 기간별로 정의·산식이 동일한지 확인합니다.
3. 잠정/확정 여부와 수정 공표 이력을 확인합니다.
4. 생성된 변화율을 원자료로 재계산해 표본 검증합니다.
5. 원문 URL과 발표일을 확인하고 운영진 승인 전에는 공개하지 않습니다.
