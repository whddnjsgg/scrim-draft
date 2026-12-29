# ScrimLab — 피어리스 스크림 밴픽

리그 오브 레전드 스크림용 반응형 밴픽 보드입니다. 정해진 밴픽 순서에 따라 챔피언을 선택하거나 현재 슬롯에 드래그하고, 세트별 피어리스 픽을 관리합니다.

## 로컬 실행

PowerShell에서 프로젝트 폴더로 이동해 아래 명령을 실행한 뒤 `http://127.0.0.1:8765/`를 엽니다. 실행 정책으로 차단되면 `powershell -NoProfile -ExecutionPolicy Bypass -File .\start-local.ps1`을 사용합니다.

```powershell
.\start-local.ps1
```

서버를 실행한 PowerShell 창은 브라우저를 사용하는 동안 열어 두세요. 종료하려면 `Ctrl+C`를 누릅니다. 이 앱은 정적 파일만 사용하므로 별도의 패키지 설치나 빌드 과정은 필요하지 않습니다.

## 구현된 기능

- 날짜, 패치 버전, 우리 팀 이름, 상대 팀, 블루/레드 팀명, 블루팀 선후픽, 승패. 상단 전역 리그 선택에 따라 기본 우리 팀과 기록 리그가 LCK 또는 LCK CL로 설정되며, 팀·선수 이름은 필요하면 편집할 수 있습니다.
- 패치는 1~3세트, 4~6세트끼리 각각 공유되며, 두 구간의 패치는 별도로 입력합니다. 상대 팀은 1~3세트와 4~6세트 구간별로 저장되며, 새 스크림의 1세트와 새 구간의 4세트는 미정으로 시작합니다. 새 세트의 블루팀·블루팀 선후픽·결과는 미정이며, 기존 세트로 돌아오면 입력값이 복원됩니다. 미정인 입력칸은 빨간색으로 표시됩니다.
- LCK/LCK CL별 탑/정글/미드/원딜/서폿/OP 챔피언 목록 관리, 그림카드·텍스트 보기 전환, 관리자 임시 챔피언 등록, 한국어 이름·이미지·영타 검색
- 정식 밴픽 순서와 임의 슬롯 지정, 노밴, 클릭/드래그 입력 및 슬롯별 선택 취소, 챔피언 선택 후 검색어 초기화·검색창 재포커스
- 이번 세트에서 이미 밴/픽한 챔피언과 같은 매치의 앞 세트에서 픽한 챔피언 비활성화
- 블루/레드 팀별 밴·픽 슬롯과 중앙 되돌리기/리셋을 한 밴픽 보드에 배치하고, 밴·픽 1~3과 4~5 슬롯을 구분선으로 표시
- Data Dragon 전체 챔피언 목록과 가나다순·초성 검색, 브라우저에 남는 개인 밴픽 초안, 공용 시트에 저장되는 스크림 1~3세트·4~6세트 단위 기록과 날짜·패치·세트별 결과, 세트별 기록 삭제·되돌리기, 날짜별 반응형 밴픽 아카이브(모두 보기·스크림 및 현재 리그의 팀별 필터), 전체 및 최근 7일 매치·세트 승패·승률 요약, 필터형 승률·픽/밴 분석, JSON 내보내기
- 전역 LCK/LCK CL 선택은 밴픽 보드와 스크림·밴픽 기록에 적용됩니다. 전략 분석과 챔피언 승률은 LCK, LCK 스크림, LCK CL, LCK CL 스크림, LPL, 국제대회를 통합해서 선택할 수 있고, 선수 매치업은 LCK와 LCK CL 공식 경기 및 선택 시 양군의 스크림을 함께 조회합니다. 전략 분석과 챔피언 승률의 `1세트만` 필터는 3세트 묶음의 첫 세트인 1·4·7세트 등을 포함합니다.
- Oracle's Elixir 선수 행과 픽별 선수 정보가 저장된 공용 스크림 기록을 사용한 포지션별 챔피언 승률·픽 수·선픽/후픽 승률·동일 포지션 맞대결 분석. `선수 매치업`의 스크림 포함/미포함 선택으로 OE 공식 경기와 스크림을 합산하거나 분리할 수 있습니다. 각 챔피언 목록은 상위 5개부터 표시하고 더보기로 전체를 펼칠 수 있습니다. 맞대결 표는 양 선수의 챔피언 필터·선후픽·경기별 GD@15·필터 적용 평균 GD@15를 제공하고 챔피언 이미지를 표시합니다. 챔피언을 누르면 해당 챔피언의 경기 목록이 열립니다. 밴픽 보드에서 포지션별 선수 로스터를 수정할 수 있으며, 승/패와 필수 밴픽 정보가 준비되면 기록이 공용 시트에 자동 저장됩니다. 스크림 기록에는 OE에서 제공하지 않는 GD@15 값이 표시되지 않습니다.
- 관리자 탭에서 LCK 및 LCK CL 20개 팀의 포지션별 선수 명단을 등록·수정할 수 있습니다. 선수 이름은 쉼표로 구분하며, 공유 목록은 기존 `AUTH_USERS` KV의 `team-rosters` 키에 포지션별 이름 배열과 팀 이름으로 저장됩니다. 팀 이름을 직접 입력해 기본 20개 팀 외의 팀도 등록할 수 있습니다. 밴픽 보드의 선수 입력 자동완성은 등록 명단과 OE 데이터를 함께 제안하며, 목록에 없는 선수도 직접 입력할 수 있습니다. 향후 OE 시즌 데이터 연동은 현재의 팀·포지션별 제안 목록에 최신 OE 선수 데이터를 병합하는 방식으로 확장할 수 있습니다.
- Google OAuth 로그인과 관리자 관리형 허용 이메일 목록 (Cloudflare Pages Functions). `whddnjsgg@gmail.com`은 고정 관리자이며 관리자 탭에서 다른 Google 이메일을 허용/해제하고 계정별 기본 진입 모드를 LCK 또는 LCK CL로 지정합니다. 새로 접속하거나 새로고침하면 LCK CL 기본 진입이 지정된 계정은 LCK CL 스크림 기록으로, 그 외 계정은 LCK 스크림 기록으로 진입합니다.
- 결과와 필수 정보가 준비된 세트의 자동 저장 및 Google Sheets 동기화. 가져온 Grid의 자동 저장 세트도 연결된 시트에 반영
- 스크림 기록 목록은 날짜·패치·상대팀·결과·세트별 결과·불러오기·기록 순으로 표시합니다. 매치의 불러오기는 기존 밴픽과 결과, 메모를 보드에 복원하며 이후 변경은 기존 세트 ID에 자동 갱신됩니다. 메모 필드는 기존 기록에 없는 경우 빈 값으로 처리됩니다.

챔피언 이미지와 전체 챔피언 데이터는 Riot Data Dragon CDN, 포지션 마크는 제공된 Namu Wiki SVG URL에서 불러오므로 이용할 때 인터넷 연결이 필요합니다. **전체** 탭에는 현재 Data Dragon 한국어 챔피언 데이터 전체를 표시하고, 포지션 탭에는 밴픽 보드의 **리스트 편집** 메뉴에서 관리하는 추천 챔피언을 표시합니다. 시작 추천 목록을 바꾸려면 `app.js`의 `POOL`도 편집할 수 있습니다.

Oracle's Elixir 가져오기 스크립트는 LCK·LCK CL·LPL·국제대회 밴픽 경기와 해당 리그의 선수 데이터를 생성합니다. 체크인된 데이터 파일을 최신 CSV로 갱신하려면 PowerShell에서 `.\scripts\import-lckc-csv.ps1 "C:\경로\2026_LoL_esports_match_data_from_OraclesElixir.csv"`를 실행해 `data/lckc-2026.js`와 `data/oe-2026-champions.js`를 다시 생성합니다. 자동 갱신 워크플로우를 사용할 경우 GitHub Actions Secret `OE_CSV_URL`에 CSV 다운로드 URL을 설정합니다. 스크림 기록은 선택된 리그 태그, 승패, 실제 포지션, 픽별 선수 이름을 저장하고 챔피언 승률과 선수 매치업에 반영합니다. OE에 없는 스크림 GD@15/KDA는 임의로 0 처리하지 않습니다.

전략 분석은 `밴픽`, `밴픽지표`, `오브젝트지표` 탭으로 나뉘며 리그·패치·팀·세트·선후픽·진영·기록 필터를 공유합니다. 오브젝트 지표는 OE 팀 행의 `void_grubs`, `heralds`, `dragons`, `firstbaron`, `firstdragon` 필드를 사용합니다. 기존 정적 파일에 이 값이 없다면 위 명령으로 CSV를 다시 가져와야 합니다. 스크림 기록에는 오브젝트 수치가 저장되지 않으며, OE 팀 행에는 첫 용 획득 시각도 없어 해당 평균 시간은 표시할 수 없습니다.

## Cloudflare Pages 배포

이 앱은 정적 HTML/CSS/JavaScript와 Cloudflare Pages Functions로 구성되어 있고 npm 패키지나 빌드 단계가 필요 없습니다.

1. 저장소를 GitHub에 올린 뒤 Cloudflare Pages에서 **Connect to Git**으로 저장소를 연결합니다.
2. Framework preset은 **None**, Build command는 비워 두고, Build output directory는 `.`(저장소 루트)로 지정합니다.
3. Google Cloud Console에서 OAuth client를 등록합니다.
   - Homepage URL: 배포된 사이트 URL
   - Authorized redirect URI: `https://<배포 도메인>/api/auth/callback`
   - Web application 유형으로 Client ID와 Client secret을 발급합니다.
4. Cloudflare Pages **Settings → Variables and Secrets**에서 로그인 설정 변수를 설정하고 배포를 다시 수행합니다.
   - `GOOGLE_OAUTH_CLIENT_ID` — Google OAuth Web Client ID
   - `GOOGLE_OAUTH_CLIENT_SECRET` — OAuth client secret (**Secret**으로 저장)
   - `SESSION_SECRET` — 32바이트 이상의 무작위 문자열 (**Secret**으로 저장). PowerShell에서 `-join ((1..48 | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) }) -join '')`처럼 생성할 수 있습니다.
   - `GRID_SYNC_GITHUB_TOKEN` — `whddnjsgg/scrim-draft` 저장소의 GitHub Actions workflow를 조회하고 실행할 수 있는 Fine-grained token (**Secret**으로 저장, `Actions: Read and write`). `밴픽 기록`의 `실시간 업데이트` 버튼은 로그인 세션을 확인하는 Pages Function을 통해 `daily-grid-sync.yml`을 실행합니다.
5. Cloudflare Pages **Settings → Bindings**에서 KV namespace를 만들고 변수 이름 `AUTH_USERS`로 바인딩합니다. 허용 이메일 목록은 KV의 `allowed-users` 키에, LCK CL 기본 진입 계정은 `lck-cl-users` 키에 관리됩니다. 팀별 선수 목록은 같은 namespace의 `team-rosters` 키에 `{ version: 1, teams: { "LCK|팀키": { team, TOP, JUNGLE, MID, ADC, SUPPORT } } }` 형식으로 저장되며, 포지션 값은 선수 이름 배열입니다. 기존 KV 바인딩을 그대로 사용하므로 별도 DB나 추가 설정은 필요하지 않습니다.
6. `/api/auth/me`가 로그인 계정을 표시하는지 확인합니다. `whddnjsgg@gmail.com`으로 로그인하면 관리자 탭에서 다른 Google 이메일을 등록할 수 있습니다. 앱 화면과 정적 리소스는 유효한 세션을 가진 허용 사용자에게만 제공됩니다. 로그인 세션은 `HttpOnly`, `Secure`, `SameSite=Lax` 쿠키에 1년간 보관되며, 로그인 상태에서 앱 요청이 있으면 만료 전에 기간이 갱신됩니다. 브라우저 저장소에는 UI 복원용 계정 프로필만 저장하고 세션 토큰은 저장하지 않습니다.

`GOOGLE_OAUTH_CLIENT_SECRET` 또는 `SESSION_SECRET`을 브라우저 JavaScript, GitHub 저장소, Pages 일반 변수에 넣지 마세요. Cloudflare의 **Secret** 항목에 저장합니다.

`GRID_API_KEY`는 GRID 수집을 위한 GitHub Actions Secret 및 기존 `/api/download-replay`용 Cloudflare Pages Function Secret으로만 사용합니다. 프런트엔드나 API 응답에 넣지 마세요. `밴픽 기록`은 매일 22:00 KST(UTC 13:00)에 최신 JSON을 확인하며, `실시간 업데이트`는 GitHub Actions 수집 완료 후 `matches.json`을 캐시 없이 다시 읽습니다. 버튼 사용에는 위 `GRID_SYNC_GITHUB_TOKEN` 설정과 Cloudflare Pages Functions 배포가 필요합니다. 정적 로컬 미리보기에는 워크플로우 실행 API가 없으므로 버튼 업데이트를 사용할 수 없습니다.

## 공용 Google Sheets 설정

스크림 기록은 로그인한 모든 사용자가 공유하는 단일 `Drafts` 시트를 기준으로 읽고 씁니다. 브라우저에는 Sheets 자격 증명이 전달되지 않습니다. Cloudflare Pages Function이 로그인 세션을 확인하고 서비스 계정으로 Sheets API를 호출합니다.

1. Google Cloud Console에서 프로젝트를 만들고 **Google Sheets API**를 활성화합니다.
2. 서비스 계정을 만들고 JSON 키를 발급합니다. `client_email`과 `private_key` 값은 Cloudflare에만 설정하며 저장소나 프런트엔드 파일에 넣지 않습니다.
3. 대상 스프레드시트의 탭 이름을 `Drafts`로 지정합니다. 서비스 계정 이메일을 시트의 **편집자**로 공유합니다.
4. 기존 A:U 컬럼과 데이터는 그대로 유지합니다. API가 헤더 행에 `league_tier`, `pick_players`, `record_json` 세 컬럼을 추가하며, 기존 행은 `league_tier`가 비어 있으면 LCK CL로 취급합니다. 새 시트라면 API가 필요한 헤더 전체를 자동 생성합니다.

   `record_id | saved_at | date | patch_version | game | record_type | our_team | opponent_team | blue_team | red_team | blue_first_pick | red_first_pick | result | bans | picks | series_pierless_picks | side_assignments | draft_progress | series_id | league | pick_positions | league_tier | pick_players | record_json`

5. Cloudflare Pages **Settings → Variables and Secrets**에서 다음을 설정한 뒤 재배포합니다.
   - `GOOGLE_SPREADSHEET_ID` — 스프레드시트 URL의 `/spreadsheets/d/`와 `/edit` 사이 값
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL` — 서비스 계정 JSON의 `client_email`
   - `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` — JSON의 `private_key` (**Secret**으로 저장). 여러 줄 키를 그대로 붙여넣거나 줄바꿈을 `\n`으로 입력할 수 있습니다.
6. 로그인한 상태에서 설정 메뉴의 공용 Sheets 새로고침으로 연결을 확인합니다. 기록 생성은 시트 행 추가/갱신, 기록 삭제는 해당 ID 행의 실제 삭제로 반영됩니다. 다른 브라우저의 기록은 탭 전환·창 포커스·최대 1분 간격으로 다시 읽습니다.

`GOOGLE_OAUTH_CLIENT_SECRET`, `SESSION_SECRET`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`는 Cloudflare **Secret**으로만 관리하세요. 서비스 계정 키나 OAuth 비밀값을 코드, GitHub 저장소, 브라우저 저장소에 넣지 마세요. 로그인/허용 이메일 설정은 위 Cloudflare 배포 안내의 기존 Google OAuth 및 `AUTH_USERS` KV 설정을 그대로 사용합니다.

## 밴픽과 데이터 동작

- 스크림 기준일은 한국 시간 오전 5시입니다. 기준일이 바뀌면 현재 밴픽 세션과 리그별 임시 세션 초안만 새 스크림으로 초기화하며, 저장된 기록과 챔피언 목록·임시 챔피언·팀 로스터 등 영구 설정은 유지합니다.
- 밴픽 기록은 날짜 순서를 유지하면서 같은 날짜의 양 팀 이름(진영 무관) 기준으로 매치업을 처음 나타난 순서대로 묶고, 매치업 안의 세트 번호를 오름차순으로 표시합니다. 이 정렬은 화면 표시 단계에서만 적용되어 저장된 기록 순서는 바뀌지 않습니다.
- 밴픽 순서는 선픽 1밴 → 후픽 1밴을 세 번 반복하고, 선픽 1픽 → 후픽 1·2픽 → 선픽 2·3픽 → 후픽 3픽 → 후픽 4밴 → 선픽 4밴 → 후픽 5밴 → 선픽 5밴 → 후픽 4픽 → 선픽 4·5픽 → 후픽 5픽입니다. 비어 있는 슬롯을 먼저 눌러 임의 순서로 입력할 수 있습니다.
- 블루팀 목록에서 팀을 고르면 레드팀은 반대 팀으로 자동 표시됩니다. 선후픽 선택은 블루팀 기준이며, 반대편 팀의 선후픽은 기록에 반대로 함께 저장됩니다. 스크림 로스터는 현재 리그의 관리자 등록 명단을 제안하며, 미등록 팀이나 빈 포지션은 직접 입력으로 보완할 수 있습니다. 관리자 변경은 보드에 즉시 반영됩니다.
- 상대 팀은 제안 목록을 참고해 직접 입력할 수 있습니다. 각 픽 카드의 아이콘을 눌러 포지션을 지정하며, 같은 팀의 다른 픽에 이미 지정된 포지션은 비활성화됩니다. 선택된 아이콘을 다시 누르면 해제됩니다. 결과를 승/패로 입력한 뒤 필수 설정이 끝나기 전에는 저장과 다음 세트 이동이 막히며, 이전 세트 이동은 가능합니다. 결과가 미정인 세트는 데이터 유무와 관계없이 이동할 수 있습니다. 새 스크림은 확인 팝업 없이 현재 초안을 초기화하며, 저장된 기록은 보존됩니다.
- 밴/픽 목록의 챔피언은 현재 세트 동안 다시 사용할 수 없습니다. 앞 세트에서 **픽**한 챔피언은 같은 매치(스크림 1~3세트 또는 4~6세트) 안에서만 피어리스 제한됩니다. 다음 매치가 시작되면 제한이 초기화되고, 이전 세트의 밴은 이월되지 않습니다.
- 회색으로 표시된 피어리스 제한 챔피언도 챔피언 목록에서 클릭해 선택할 수 있습니다.
- 챔피언 검색은 Caps Lock 대문자 영타도 지원하며, 검색 결과가 하나일 때 Enter로 선택할 수 있습니다. OP 필터의 기본 목록은 비어 있으며 `app.js`의 `OP_CHAMPIONS`에 챔피언 ID를 추가해 관리합니다.
- 챔피언 풀 편집 데이터는 브라우저에 LCK와 LCK CL별로 저장됩니다. 기존 통합 풀은 양 리그에 복사해 이전 설정을 보존합니다. 텍스트버전은 탑/정글/미드/원딜/서폿/OP 행과 전체 챔피언 행을 함께 표시합니다. 현재 세트에서 밴/픽된 챔피언과 앞 세트에서 피어리스 제한된 픽은 취소선과 비활성 상태로 표시되며, 해당 선택을 취소하면 다시 활성화됩니다. 각 포지션 목록의 `+ 추가` 팝업에서 현재 리그의 목록에 챔피언을 더할 수 있습니다. 관리자 임시 챔피언은 두 리그에서 공통으로 검색·추가·선택할 수 있으며, 이 데이터는 현재 브라우저에 저장됩니다.
- `+` 버튼은 다음 세트로 이동하며, 이동 시 기록을 저장하지 않고 초안과 메타데이터만 보존합니다. 결과가 미정이면 밴픽 데이터 유무와 관계없이 자유롭게 이동할 수 있습니다. 결과를 승/패로 입력하면 필수 항목을 검증한 뒤 해당 세트를 자동 저장하며, 입력이 부족하면 안내 팝업을 표시하고 보완 전까지 다음 세트 이동을 막습니다. 이전 세트 이동은 가능합니다. 같은 스크림·세트를 다시 자동 저장하면 기존 기록을 갱신합니다. Google Sheets가 연결된 경우 미동기화 기록은 시트에 추가하고, 이미 동기화된 세트는 기존 행을 갱신합니다.
- 전략 분석은 LCK·LCK CL 스크림, LCK·LCK CL 공식 경기, LPL, 국제대회 밴픽 기록을 통합해 리그, 패치, 팀, 세트, 선후픽, 블루/레드 진영, 스크림/대회를 필터링합니다. 챔피언 승률도 같은 리그 묶음의 OE 선수 데이터와 양군 스크림 기록을 사용합니다. 선수 매치업은 LCK와 LCK CL 공식 선수 기록을 합쳐 보여 주며, 선택 시 양군의 공용 시트 스크림 픽도 합산합니다. 두 분석 탭의 `1세트만`은 1·4·7세트처럼 3세트 묶음마다 첫 세트에 해당하는 데이터를 가져옵니다. 스크림 기록의 KDA·GD@15는 원본에 없으면 표시하지 않습니다.
- 앱은 허용된 Google 계정만 접근할 수 있습니다. 관리자는 `whddnjsgg@gmail.com`이며, 허용 목록은 관리자 탭에서 관리합니다. 밴픽 초안은 브라우저 localStorage에, 저장된 스크림 데이터는 공용 `Drafts` 시트에 보관됩니다. 민감한 경쟁 전략을 기록할 때는 저장소, Cloudflare 배포, Google 시트 모두 비공개로 유지하세요.

## 로컬 확인

`index.html`을 브라우저로 열면 밴픽과 localStorage 저장 기능을 미리 확인할 수 있습니다. Google 로그인과 관리자 API를 시험하거나 Google Sheets에 연결하려면 HTTPS에서 Cloudflare Pages Functions를 배포하고 OAuth 도메인 및 `AUTH_USERS` KV binding을 설정해야 합니다. 브라우저 보안 정책으로 `file://`에서 이미지/API를 불러오지 못하는 경우 배포 사이트에서 테스트하세요.
#   s c r i m - d r a f t  
 #   s c r i m - d r a f t  
 