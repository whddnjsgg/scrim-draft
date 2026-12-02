# ScrimLab — 피어리스 스크림 밴픽

리그 오브 레전드 스크림용 반응형 밴픽 보드입니다. 정해진 밴픽 순서에 따라 챔피언을 선택하거나 현재 슬롯에 드래그하고, 세트별 피어리스 픽을 관리합니다.

## 로컬 실행

PowerShell에서 프로젝트 폴더로 이동해 아래 명령을 실행한 뒤 `http://127.0.0.1:8765/`를 엽니다. 실행 정책으로 차단되면 `powershell -NoProfile -ExecutionPolicy Bypass -File .\start-local.ps1`을 사용합니다.

```powershell
.\start-local.ps1
```

서버를 실행한 PowerShell 창은 브라우저를 사용하는 동안 열어 두세요. 종료하려면 `Ctrl+C`를 누릅니다. 이 앱은 정적 파일만 사용하므로 별도의 패키지 설치나 빌드 과정은 필요하지 않습니다.

## 구현된 기능

- 날짜, 패치 버전, 우리 팀 이름, 상대 팀, 블루/레드 팀명, 블루팀 선후픽, 승패. 우리 팀 이름은 직접 입력할 수 있으며 새 스크림은 리그 미지정으로 저장
- 패치는 1~3세트, 4~6세트끼리 각각 공유되며, 두 구간의 패치는 별도로 입력합니다. 상대 팀은 1~3세트와 4~6세트 구간별로 저장되며, 새 스크림의 1세트와 새 구간의 4세트는 미정으로 시작합니다. 새 세트의 블루팀·블루팀 선후픽·결과는 미정이며, 기존 세트로 돌아오면 입력값이 복원됩니다. 미정인 입력칸은 빨간색으로 표시됩니다.
- 탑/정글/미드/원딜/서폿별 추천 챔피언 목록 편집과 한국어 이름·이미지 검색
- 정식 밴픽 순서와 임의 슬롯 지정, 노밴, 클릭/드래그 입력 및 슬롯별 선택 취소, 챔피언 선택 후 검색어 초기화·검색창 재포커스
- 이번 세트에서 이미 밴/픽한 챔피언과 같은 매치의 앞 세트에서 픽한 챔피언 비활성화
- 블루/레드 팀별 밴·픽 슬롯과 중앙 되돌리기/리셋을 한 밴픽 보드에 배치하고, 밴·픽 1~3과 4~5 슬롯을 구분선으로 표시
- Data Dragon 전체 챔피언 목록과 가나다순·초성 검색, 브라우저 자동 저장, 스크림 1~3세트·4~6세트 단위 매치 기록과 날짜·패치·세트별 결과, 세트별 기록 삭제·되돌리기, 날짜별 반응형 밴픽 아카이브(항상 6열, 초과 세트는 다음 줄, 모두 보기·스크림 및 LCK CL 팀별 필터, 날짜별 패치 표시, 1세트·선픽·후픽 조합 필터, 선픽·후픽 열 고정), 전체 및 최근 7일 매치·세트 승패·승률 요약, 필터형 승률·픽/밴 분석, JSON 내보내기
- 전략 분석에서 Oracle's Elixir LCK CL 2026 및 앱에 저장한 리그별 밴픽 기록 조회, 리그·패치·팀·세트·선후픽·진영 필터. 전략 분석과 챔피언 승률의 `1세트만` 필터는 3세트 묶음의 첫 세트인 1·4·7세트 등을 포함합니다.
- Oracle's Elixir 선수 행과 밴픽 보드에 저장한 KRX CL 스크림 기록을 사용한 포지션별 챔피언 승률·픽 수·선픽/후픽 승률·동일 포지션 맞대결 분석. 새 `선수 매치업` 탭에서는 두 선수를 선택해 각각의 챔피언 기록과 서로 맞붙은 챔피언·전적·평균 GD@15를 확인하며, 각 챔피언 목록은 상위 5개부터 표시하고 더보기로 전체를 펼칠 수 있습니다. 맞대결 표는 양 선수의 챔피언 필터·선후픽·경기별 GD@15·필터 적용 평균 GD@15를 제공하고 챔피언 이미지를 표시합니다. 챔피언을 누르면 해당 챔피언의 맞대결 경기 목록이 열립니다. 스크림 기록은 전략 분석과 챔피언 승률의 `KRX CL 스크림` 필터에 반영됩니다. 밴픽 보드에서 픽한 챔피언 카드의 포지션 아이콘을 선택할 수 있습니다. 결과를 승/패로 설정하면 패치 버전·상대 팀·블루팀·선후픽·10개 픽·10개 포지션이 모두 준비된 경우 해당 세트를 자동 저장하며, 누락되면 안내 후 결과를 미정으로 되돌립니다. 결과가 미정인 세트는 자유롭게 이동할 수 있습니다. 제공되지 않는 KDA·라인 지표는 기록 없음으로 표시
- Google OAuth 로그인과 관리자 관리형 허용 이메일 목록 (Cloudflare Pages Functions). `whddnjsgg@gmail.com`은 고정 관리자이며 관리자 탭에서 다른 Google 이메일을 허용하거나 해제합니다.
- 결과와 필수 정보가 준비된 세트의 자동 저장 및 Google Sheets 동기화. 가져온 Grid의 자동 저장 세트도 연결된 시트에 반영

챔피언 이미지와 전체 챔피언 데이터는 Riot Data Dragon CDN, 포지션 마크는 제공된 Namu Wiki SVG URL에서 불러오므로 이용할 때 인터넷 연결이 필요합니다. **전체** 탭에는 현재 Data Dragon 한국어 챔피언 데이터 전체를 표시하고, 포지션 탭에는 밴픽 보드의 **리스트 편집** 메뉴에서 관리하는 추천 챔피언을 표시합니다. 시작 추천 목록을 바꾸려면 `app.js`의 `POOL`도 편집할 수 있습니다.

밴픽 기록에는 제공된 Oracle's Elixir 2026 CSV에서 추출한 LCK CL (`LCKC`) 데이터가 포함됩니다. 이 내장 데이터는 2026-11-10에 받은 파일 기준이며, 원본의 최신 LCK CL 경기는 2026-09-15입니다. 최신 날짜의 경기가 위쪽에 표시됩니다. 새 CSV를 반영하려면 PowerShell에서 `.\scripts\import-lckc-csv.ps1 "C:\경로\2026_LoL_esports_match_data_from_OraclesElixir.csv"`를 실행해 `data/lckc-2026.js`와 `data/oe-2026-champions.js`를 함께 다시 생성할 수 있습니다. 선수 매치업에 필요한 선수 이름도 이 가져오기 단계에서 저장하므로, 기존 선수 데이터 파일을 사용 중이라면 원본 CSV로 한 번 다시 생성해야 합니다. 챔피언 승률은 원본 선수 행을 기반으로 하며, KRX CL 스크림은 리그 태그가 지정된 저장 기록의 승패와 픽별 실제 포지션을 추가해 집계합니다. KRX 기록의 KDA·라인 지표는 제공되지 않으므로 임의로 0 처리하지 않습니다.

## Cloudflare Pages 배포

이 앱은 정적 HTML/CSS/JavaScript와 Cloudflare Pages Functions로 구성되어 있고 npm 패키지나 빌드 단계가 필요 없습니다.

1. 저장소를 GitHub에 올린 뒤 Cloudflare Pages에서 **Connect to Git**으로 저장소를 연결합니다.
2. Framework preset은 **None**, Build command는 비워 두고, Build output directory는 `.`(저장소 루트)로 지정합니다.
3. Google Cloud Console에서 OAuth client를 등록합니다.
   - Homepage URL: 배포된 사이트 URL
   - Authorized redirect URI: `https://<배포 도메인>/api/auth/callback`
   - Web application 유형으로 Client ID와 Client secret을 발급합니다.
4. Cloudflare Pages **Settings → Variables and Secrets**에서 다음 변수를 설정하고 배포를 다시 수행합니다.
   - `GOOGLE_OAUTH_CLIENT_ID` — Google OAuth Web Client ID
   - `GOOGLE_OAUTH_CLIENT_SECRET` — OAuth client secret (**Secret**으로 저장)
   - `SESSION_SECRET` — 32바이트 이상의 무작위 문자열 (**Secret**으로 저장). PowerShell에서 `-join ((1..48 | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) }) -join '')`처럼 생성할 수 있습니다.
5. Cloudflare Pages **Settings → Bindings**에서 KV namespace를 만들고 변수 이름 `AUTH_USERS`로 바인딩합니다. 허용 이메일 목록은 KV의 `allowed-users` 키에 관리됩니다.
6. `/api/auth/me`가 로그인 계정을 표시하는지 확인합니다. `whddnjsgg@gmail.com`으로 로그인하면 관리자 탭에서 다른 Google 이메일을 등록할 수 있습니다. 앱 화면과 정적 리소스는 유효한 세션을 가진 허용 사용자에게만 제공되며, 세션은 `HttpOnly`, `Secure`, `SameSite=Lax` 쿠키에 8시간 동안 유지됩니다.

`GOOGLE_OAUTH_CLIENT_SECRET` 또는 `SESSION_SECRET`을 브라우저 JavaScript, GitHub 저장소, Pages 일반 변수에 넣지 마세요. Cloudflare의 **Secret** 항목에 저장합니다. Google 로그인 OAuth client와 아래 Google Sheets 브라우저 client는 서로 다른 용도이므로 각각 설정해야 합니다.

## Google Sheets 연동 설정

1. Google Cloud Console에서 프로젝트를 만들고 **Google Sheets API**를 활성화합니다.
2. Google Auth Platform의 OAuth 동의 화면을 설정하고 사용할 Google 계정을 테스트 사용자(또는 승인 사용자)로 추가합니다.
3. **Web application** 유형의 OAuth Client ID를 만듭니다.
   - Authorized JavaScript origins: 배포된 사이트의 origin만 등록합니다. 예: `https://scrimlab.pages.dev`
   - Client secret은 만들거나 입력하지 않습니다. 이 앱은 브라우저 OAuth 토큰을 쓰며 client ID만 필요합니다.
4. Google Drive에서 공유 스프레드시트를 만들고 팀원 Google 계정에 **편집자** 권한을 부여합니다. 앱 접근 허용 목록과 별도로 Google Sheets 권한도 계정별로 적용됩니다.
5. 시트의 첫 번째 행을 아래처럼 만들고 탭 이름을 `Drafts`로 지정합니다. 새 세트는 행으로 추가하고, 같은 스크림의 같은 세트를 다시 저장하면 기존 행을 갱신합니다.

   `record_id | saved_at | date | patch_version | game | record_type | our_team | opponent_team | blue_team | red_team | blue_first_pick | red_first_pick | result | bans | picks | series_pierless_picks | side_assignments | draft_progress | series_id | league | pick_positions`

   기존 시트를 사용 중이라면 기존 열 순서는 유지하고 `series_id` 뒤에 `league`, `pick_positions` 두 열을 추가해 주세요.

6. 웹사이트의 톱니바퀴 메뉴에 OAuth Client ID와 Spreadsheet ID를 입력합니다. Spreadsheet ID는 `/spreadsheets/d/`와 `/edit` 사이의 문자열입니다.
7. 기록 결과와 필수 정보가 준비되면 세트가 자동 저장됩니다. 설정 저장 시 Google 계정으로 시트 권한을 승인하면 미동기화 기록이 전송되고, 이후 자동 저장 기록도 시트에 반영됩니다. 연결한 Google 계정은 해당 시트에 편집 권한이 있어야 합니다.

Google access token은 브라우저 메모리에만 유지하고 별도로 저장하지 않습니다. 스프레드시트 API가 오류를 반환하면 세트는 브라우저에 남고, 기록 탭에서 다시 동기화할 수 있습니다. 대상 스프레드시트나 탭을 바꾸면 저장된 기록은 새 대상으로 다시 동기화됩니다. 공개 스프레드시트나 신뢰하지 않는 OAuth Client ID는 사용하지 마세요.

## 밴픽과 데이터 동작

- 밴픽 순서는 선픽 1밴 → 후픽 1밴을 세 번 반복하고, 선픽 1픽 → 후픽 1·2픽 → 선픽 2·3픽 → 후픽 3픽 → 후픽 4밴 → 선픽 4밴 → 후픽 5밴 → 선픽 5밴 → 후픽 4픽 → 선픽 4·5픽 → 후픽 5픽입니다. 비어 있는 슬롯을 먼저 눌러 임의 순서로 입력할 수 있습니다.
- 블루팀 목록에서 팀을 고르면 레드팀은 반대 팀으로 자동 표시됩니다. 선후픽 선택은 블루팀 기준이며, 반대편 팀의 선후픽은 기록에 반대로 함께 저장됩니다.
- 팀 선택 목록에는 기록에 사용한 팀이 쌓이며, `기타 (직접 입력)`으로 새 팀을 추가할 수 있습니다. 각 픽 카드의 아이콘을 눌러 포지션을 지정하며, 같은 팀의 다른 픽에 이미 지정된 포지션은 비활성화됩니다. 선택된 아이콘을 다시 누르면 해제됩니다. 결과를 승/패로 입력한 뒤 필수 설정이 끝나기 전에는 저장과 다음 세트 이동이 막히며, 이전 세트 이동은 가능합니다. 결과가 미정인 세트는 데이터 유무와 관계없이 이동할 수 있습니다. 새 스크림은 확인 팝업 없이 현재 초안을 초기화하며, 저장된 기록은 보존됩니다.
- 밴/픽 목록의 챔피언은 현재 세트 동안 다시 사용할 수 없습니다. 앞 세트에서 **픽**한 챔피언은 같은 매치(스크림 1~3세트 또는 4~6세트) 안에서만 피어리스 제한됩니다. 다음 매치가 시작되면 제한이 초기화되고, 이전 세트의 밴은 이월되지 않습니다.
- 회색으로 표시된 피어리스 제한 챔피언도 챔피언 목록에서 클릭해 선택할 수 있습니다.
- `+` 버튼은 다음 세트로 이동하며, 이동 시 기록을 저장하지 않고 초안과 메타데이터만 보존합니다. 결과가 미정이면 밴픽 데이터 유무와 관계없이 자유롭게 이동할 수 있습니다. 결과를 승/패로 입력하면 필수 항목을 검증한 뒤 해당 세트를 자동 저장하며, 입력이 부족하면 안내 팝업을 표시하고 보완 전까지 다음 세트 이동을 막습니다. 이전 세트 이동은 가능합니다. 같은 스크림·세트를 다시 자동 저장하면 기존 기록을 갱신합니다. Google Sheets가 연결된 경우 미동기화 기록은 시트에 추가하고, 이미 동기화된 세트는 기존 행을 갱신합니다.
- 전략 분석은 리그, 패치, 팀, 세트, 선후픽, 블루/레드 진영, 스크림/대회를 필터링해 승패·최근 7일 전적·밴픽 및 포지션 선호도를 보여줍니다. 두 분석 탭의 `1세트만`은 1·4·7세트처럼 3세트 묶음마다 첫 세트에 해당하는 데이터를 가져옵니다. 챔피언 승률 탭은 KRX CL 스크림의 승패·포지션별 픽을 반영하며, KDA·라인 지표는 기록에 포함되지 않습니다. 이 분석은 현재 브라우저의 기록을 사용합니다. 공유 시트의 다른 구성원 기록을 가져오는 기능은 제공하지 않습니다.
- 앱은 허용된 Google 계정만 접근할 수 있습니다. 관리자는 `whddnjsgg@gmail.com`이며, 허용 목록은 관리자 탭에서 관리합니다. 개인 초안은 브라우저의 localStorage에 저장되므로, 같은 허용 사용자라도 다른 브라우저의 미저장 초안을 볼 수 없습니다. 민감한 경쟁 전략을 기록할 때는 저장소, Cloudflare 배포, Google 시트 모두 비공개로 유지하세요.

## 로컬 확인

`index.html`을 브라우저로 열면 밴픽과 localStorage 저장 기능을 미리 확인할 수 있습니다. Google 로그인과 관리자 API를 시험하거나 Google Sheets에 연결하려면 HTTPS에서 Cloudflare Pages Functions를 배포하고 OAuth 도메인 및 `AUTH_USERS` KV binding을 설정해야 합니다. 브라우저 보안 정책으로 `file://`에서 이미지/API를 불러오지 못하는 경우 배포 사이트에서 테스트하세요.
#   s c r i m - d r a f t  
 #   s c r i m - d r a f t  
 