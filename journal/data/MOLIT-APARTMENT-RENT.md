# 국토교통부 아파트 전월세 데이터

- 공식 출처: https://www.data.go.kr/data/15126474/openapi.do
- 제공기관: 국토교통부
- API: `https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent`
- 요청 필수값: `LAWD_CD`(법정동 앞 5자리), `DEAL_YMD`(계약년월 6자리), 인증키
- 응답 형식: XML
- 수집 범위: 저장소의 공식 전국 법정동 코드 270개
- 스케줄: 매월 10일 03:20 KST, 직전 계약월 수집
- 인증: GitHub Actions secret `MOLIT_SERVICE_KEY` 재사용

## 산출물
- 원본 XML 및 지역별 수집 manifest
- `molit_apt_rent_YYYYMM.csv`: 계약일, 지역, 단지, 면적, 층, 전월세 구분, 보증금, 월세, 계약유형·기간 및 원문 필드 JSON
- `summary.json`: 지역별 수집 상태, 전월세 구분별 건수, 시도별 건수

금액은 원 API의 만원 단위를 숫자로 보존합니다. 원문 XML을 artifact로 함께 보관하며, 정규화 CSV에는 알 수 없는 필드까지 `raw_fields_json`으로 보존합니다. 공란을 0으로 바꾸지 않습니다. 지역별 수집 실패가 있으면 정규화와 공개용 집계를 중단합니다.

## 해석상 주의
전월세 자료는 국토교통부 설명상 부동산 거래신고 자료와 주택임대차보호법에 따른 확정일자 자료를 포함합니다. 따라서 단순히 시장 전체 신규 계약의 완전한 모집단이라고 간주하지 않습니다. 보증금·월세 분석은 계약유형, 갱신 여부, 면적, 계약기간 등 원문 항목을 함께 검토한 후 수행합니다.
