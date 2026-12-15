# KREI 청약 인사이트 (MVP)

한국부동산투자연구회 공식 디지털 서비스. 민영주택 입주자모집공고 분석을 우선 지원하는 모바일 우선 웹앱입니다.

## 현재 구현
- 반응형 네이비·골드 UI
- PDF 선택 및 드래그앤드롭
- PDF.js 기반 브라우저 내 텍스트 추출
- 공고문 주요 항목 후보 추출
- 추출 결과 JSON 다운로드
- 업로드 원본을 서버로 전송하지 않는 로컬 처리

## 아직 구현되지 않은 기능
- OpenAI 기반 문맥 분석 및 구조화
- 스캔 PDF OCR
- 공식 공고 자동 수집 커넥터
- 정정공고 이력 및 버전 비교
- 개인별 청약 자격진단
- DB 저장, 알림 및 유료 구독

현재 추출 로직은 정규식 기반 프로토타입입니다. 공고문 양식에 따라 값이 누락되거나 잘못 추출될 수 있으므로 반드시 공식 원문과 대조해야 합니다. 청약 자격 판정 기능으로 사용할 수 없습니다.

## 독립 배포
Vercel에서 이 GitHub 저장소를 연결한 뒤 Root Directory를 apps/subscription-insight로 지정합니다.
- Framework Preset: Other
- Build Command: 비워 둠
- Output Directory: .
- Install Command: 비워 둠

기존 연구회 GitHub Pages 홈페이지와 별도 Vercel 프로젝트로 배포합니다. 필요하면 추후 이 디렉터리를 독립 GitHub 저장소로 이전할 수 있습니다.

## 자동 수집 원칙
공식 API 또는 기관별 허용된 공개자료 제공 방식만 사용합니다. API 키, 이용약관, 호출 한도와 재배포 조건을 확인한 후 서버 측 수집기를 연결합니다. API 키는 공개 Git 저장소나 브라우저 코드에 저장하지 않습니다.

## 개인정보
현재 버전은 회원가입과 개인정보 입력을 요구하지 않으며 PDF는 브라우저 안에서 처리됩니다. 향후 서버 분석을 추가할 경우 업로드 동의, 보유기간, 삭제 정책 및 외부 AI 처리 고지를 마련합니다.

## 청약홈 API 서버 연동 설정

Vercel 프로젝트의 Settings → Environment Variables에 아래 변수를 등록한다.

- Name: `DATA_GO_KR_SERVICE_KEY`
- Value: 공공데이터포털에서 발급한 일반 인증키(Decoding 권장)
- Environments: Production, Preview (필요한 환경만 선택)

인증키는 프런트엔드 코드, GitHub 저장소, 공개 이슈에 넣지 않는다. API 요청은 `/api/notices` 서버리스 함수가 중계한다.

### 로컬/배포 확인
- 앱은 Vercel 프로젝트의 Root Directory를 `apps/subscription-insight`로 설정해야 한다.
- 환경변수 등록 후 재배포한다.
- 배포된 앱에서 공고 탐색의 '공고 불러오기'를 눌러 응답을 확인한다.
- 이 연결은 APT 공고 메타데이터를 조회한다. PDF 원문 자동 확보, 민영주택 분류 고도화, AI 분석은 별도 작업이다.
