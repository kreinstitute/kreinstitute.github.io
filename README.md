# 한국부동산투자연구회 홈페이지 v1

정적 홈페이지 초안입니다. GitHub Pages에 배포할 수 있도록 HTML/CSS/JavaScript만 사용했습니다.

## 파일 구성
- `index.html` : 홈페이지 본문
- `style.css` : 디자인 및 반응형 레이아웃
- `script.js` : 모바일 메뉴와 연도 표시
- `README.md` : 이 안내문

## GitHub에 업로드하기
1. GitHub에서 `kreinstitute.github.io` 저장소를 엽니다.
2. `Add file` → `Upload files`를 선택합니다.
3. 압축을 푼 폴더 안의 `index.html`, `style.css`, `script.js`를 업로드합니다.
4. `Commit changes`를 누릅니다.
5. 저장소의 `Settings` → `Pages`로 이동합니다.
6. `Build and deployment`에서 `Deploy from a branch`를 선택합니다.
7. Branch는 `main`, Folder는 `/ (root)`로 지정하고 저장합니다.
8. 배포가 끝나면 `https://kreinstitute.github.io/`에서 확인합니다.

## 공개 전 반드시 확인할 사항
- 회장 인사말, 임원 명단, 실제 주소, 이메일, 연락처는 확인된 정보로 직접 보완하세요.
- 현재 페이지에는 확정되지 않은 연락처나 행사 일정을 임의로 넣지 않았습니다.
- 회원 가입 기능은 아직 연결되어 있지 않습니다. 실제 회원정보를 수집하기 전 개인정보 처리방침, 수집·이용 동의, 안전한 저장 방식을 마련하세요.
- 실제 활동·연구실적·회원 수·인증 내역만 게시하세요.
- 하단에 이 단체가 정부기관 또는 국가공인 자격인증기관이 아닌 민간 임의단체임을 명시했습니다.
- Google Fonts를 불러오므로 폰트 표시에는 인터넷 연결이 필요합니다.

## 수정 방법
- 메뉴와 문구: `index.html`
- 색상·크기·배치: `style.css` 상단의 CSS 변수
- 메뉴 동작: `script.js`

## 참고
이 버전은 연구회 홈페이지의 첫 화면과 소개 페이지를 갖춘 정적 사이트입니다. 관리자 게시판, 로그인, 결제, 회원 DB, 파일 업로드 시스템은 포함하지 않습니다.
