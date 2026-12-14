# 공식 통계 API 연결 현황 및 발급 안내

## 기관별 접근 방식

| 기관·자료 | 공식 접근 | 인증 | KREI 활용 |
|---|---|---|---|
| 국토교통부 아파트 매매 실거래 | 공공데이터포털 REST API | 서비스키 필요 | 지역코드·계약월별 거래 원자료 |
| 한국부동산원 R-ONE 통계 | R-ONE Open API | KEY 발급 필요(미인증은 샘플) | 주택가격·전세가격·지가 등 통계표 |
| 한국은행 ECOS | ECOS Open API | 인증키 신청 필요 | 기준금리·금융·거시경제 |
| KOSIS | KOSIS Open API | 인증키 필수 | 인구·가구·소득·주택 관련 통계 |

기관별 인증키와 통계표 코드는 운영진이 공식 사이트에서 확인합니다. 인증키는 채팅이나 저장소 파일에 넣지 말고 GitHub 저장소의 Settings → Secrets and variables → Actions → New repository secret에 등록합니다.

## 국토교통부 아파트 매매 실거래가 API

- 공식 안내: https://www.data.go.kr/data/15126469/openapi.do
- 엔드포인트: `https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade`
- 필수 조회조건: `LAWD_CD`(법정동 앞 5자리), `DEAL_YMD`(계약년월 YYYYMM), 서비스키
- GitHub Secret 이름: `MOLIT_SERVICE_KEY`\n- 전국 270개 시군구는 기본 6개 동시 요청으로 조회하며, `--workers`는 1~12 범위에서 조정합니다.\n- manifest의 `districts`에는 모든 지역이 `collected`, `no_data`, `failed` 중 하나로 기록됩니다. 거래가 없는 지역과 조회 실패 지역을 구분합니다.\n- 실패가 있어도 원본 XML·manifest artifact 업로드 단계는 항상 실행되며, workflow 자체는 실패로 표시됩니다.
- 코드 파일: `journal/data/lawd_codes.csv`
- 실행: Actions → Download MOLIT Apartment Sale Data → Run workflow → 계약년월 입력
- 결과: 원본 XML 페이지와 수집 manifest가 검토용 Artifact로 30일 보관됩니다.

### 전국 법정동 코드 자동 갱신

- 공식 원천: 국토교통부 파일데이터 [국토교통부_전국 법정동](https://www.data.go.kr/data/15063424/fileData.do), 데이터셋 ID `15063424`
- 공식 포털의 파일 다운로드 버튼에 연결된 `fileDataDown` 키를 읽고, 포털의 `selectFileDataDownload.do` 메타데이터 응답에서 실제 첨부파일 ID·상세순번·파일명을 확인한 뒤 다운로드합니다.
- 빌더: `journal/scripts/build_lawd_codes.py`
- 현재 존재하는 10자리 법정동 코드에서 시군구 단위 행의 앞 5자리(시도+시군구)를 추출해 중복 제거합니다.
- 상위 시도 단위 코드(예: 서울특별시 자체 코드)는 실거래가 API 조회 대상이 아니므로 제외합니다. 시군구가 없는 세종특별자치시는 예외로 포함합니다.
- 생성 파일: `journal/data/lawd_codes.csv`; 원천 파일 ID·파일명·수집 시각은 `journal/data/lawd_codes_manifest.json`에 기록합니다.
- 공식 원천 파일 다운로드 또는 코드 파싱이 실패하면 거래 수집을 진행하지 않습니다. 임의 코드나 빈 목록을 정상으로 취급하지 않습니다.

### 최초 1회 운영진 설정

1. 공공데이터포털에서 위 API의 활용 신청 및 서비스키 발급
2. GitHub 저장소 Settings → Secrets and variables → Actions에서 `MOLIT_SERVICE_KEY` 생성
3. Actions에서 월을 지정해 수동 실행 (전국 코드표 자동 갱신 후 실거래가 수집)
4. Artifact의 manifest와 XML 응답을 확인하고, 누락 지역·오류 여부를 검토

## 국토교통부 아파트 전월세 실거래가 API

- 공식 안내: https://www.data.go.kr/data/15126474/openapi.do
- 엔드포인트: `https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent`
- 필수 조회조건: `LAWD_CD`(법정동 앞 5자리), `DEAL_YMD`(계약년월 YYYYMM), 서비스키
- 인증: 매매 수집과 동일한 GitHub Actions Secret `MOLIT_SERVICE_KEY`를 사용합니다. 전월세 API(15126474)의 활용 신청·서비스키 등록이 국토교통부에 완료되어야 하며, 매매 API용 키가 전월세 API에서 자동 허용되는 것은 아닙니다.
- 수집기: `journal/scripts/fetch_molit_apt_rent.py`; 정규화기: `journal/scripts/parse_molit_apt_rent.py`
- 전국 시군구별 API 응답을 수집하고, 거래자료가 없는 지역과 요청 실패 지역을 manifest에서 구분합니다.
- 보증금·월세액은 만원 단위로 정규화하며, 전세·월세 구분은 API의 `rentGbn` 원문을 사용합니다. 원 API 항목 전체는 `raw_fields_json`으로 보존합니다.
- 계약구분·계약기간·종전 보증금·종전 월세 등 부가 필드도 보존합니다. 월세액 0을 별도 계약 유형으로 추정하지 않습니다.
- 월간 집계는 `journal/data/molit-rent/latest-summary.json`에 게시하며, 원본 XML·manifest·정규화 CSV는 Actions Artifact로 30일 보관합니다.
- 매월 10일 03:00 KST에 전월 계약 자료를 수집하고, 수동 실행 시 계약년월을 지정할 수 있습니다.

## 한국부동산원 R-ONE
- 개발가이드: https://www.reb.or.kr/r-one/portal/openapi/openApiDevPage.do
- API 주소 기본형: `https://www.reb.or.kr/r-one/openapi/`
- 인증키는 R-ONE 로그인 후 발급합니다.
- 인증키 없이 호출하면 샘플 데이터만 반환되므로 실제 통계 수집에 사용하면 안 됩니다.
- 서비스별 URL·통계표 ID·지역분류·항목 ID는 Open API 목록과 명세서에서 확정한 뒤 연결합니다.

## 한국은행 ECOS / KOSIS
- ECOS: https://ecos.bok.or.kr/api/
- KOSIS: https://kosis.kr/openapi/
- 두 서비스 모두 인증키 발급 및 통계표/계열 식별자 확인 후 연결합니다.
- API 응답을 저장하기 전 통계표 정의, 단위, 기준시점, 수정 이력을 확인합니다.

## 데이터 취급 원칙
- 원본 응답은 가공 데이터와 분리하고, 수집 시점과 요청조건을 manifest에 남깁니다.
- API 오류·미수집 지역을 0건으로 간주하지 않습니다.
- 원자료의 정정·추가 신고로 거래 건수가 변할 수 있으므로 수집일과 계약월을 구분합니다.
- 원본 XML 수집 성공이 곧 통계 분석 또는 발간 승인이라는 뜻은 아닙니다.
- 원자료의 재배포·인용 조건을 각 기관 약관에서 확인한 뒤 공개합니다.
