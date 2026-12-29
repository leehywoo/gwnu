# 강릉캠 학생총회 집결 카운터 (Cloudflare Pages + D1)

강원대학교 강릉캠퍼스 학생총회 **정족수 477명** 집결 현황과 미참석자 도착 예정을 함께 보는 무료 웹앱입니다.
정적 UI(`public/index.html`) + Cloudflare Pages Functions API(`functions/api/*`) + D1 데이터베이스로 동작합니다.

- 정족수 `477` · 예고 `350` · 발동 `450` · 초기 현장 인원 `249` (12/29 02:45 krassemble.org 기준)
- 시간대 `09:00`~`21:00` (13개 슬롯). 도착 시각 `h`를 고르면 `h` 이후 시각 전체에 누적 합산
- 15초마다 `GET /api/state` 자동 갱신 (탭이 보일 때만)

## 파일 구조

```
quorum-web/
├─ public/index.html              # 전체 UI (다크 히어로 + 라이트/다크 자동)
├─ functions/api/_lib.js          # 상수 · JSON 응답 · getState · verifyPin · hashSid
├─ functions/api/state.js         # GET  /api/state
├─ functions/api/checkin.js       # POST /api/checkin   { sid, choice }
├─ functions/api/admin/onsite.js  # POST /api/admin/onsite { pin, delta | value }
├─ functions/api/admin/reset.js   # POST /api/admin/reset  { pin }
├─ schema.sql                     # D1 테이블(meta, checkins) + 초기값
├─ wrangler.toml                  # Pages 설정 + D1 바인딩 DB
└─ README.md
```

## 중복 집계 방지

- **현장 도착 완료(`arrived`)**: 학생이 `현장 도착 완료 (예약 빼기)`를 누르면 도착 예정이 `arrived`로 바뀌어 누적 합산에서 즉시 빠집니다. `onsite`는 공식 출입 집계로만 관리자가 올리므로 자동으로 올리지 않습니다.
- **지난 시각 자동 제외(`expiredPending`)**: 서버가 매 조회마다 KST 현재 시각(`kstHour`)을 계산해 `h < 현재 시` 예약을 누적에서 빼고 `expiredPending`으로 셉니다. 히어로의 정족 예상 시각·최종 누적 예상·가장 유력한 집결 시각은 **지금 시각 이후(`h >= 현재 시`)의 유효 예약만** 합산하며, `arrived`·`cant`·`expiredPending`은 절대 포함하지 않습니다.

## API 요약

| 메서드 | 경로 | 요청 | 응답 |
| --- | --- | --- | --- |
| GET | `/api/state` | — | `{ onsite, updatedAt, byHour, cant, arrived, expiredPending, totalUnique }` |
| POST | `/api/checkin` | `{ sid, choice }` — choice: `"9"`~`"21"`, `"cant"`, `"arrived"`, `""`(취소/삭제) | 상태 + `myChoice` |
| POST | `/api/admin/onsite` | `{ pin, delta }` 또는 `{ pin, value }` | 상태 |
| POST | `/api/admin/reset` | `{ pin }` | 상태 (`onsite=249`, `checkins` 전체 삭제) |

- `/api/state`는 학번·해시를 절대 반환하지 않습니다. 공개 집계 숫자만 나갑니다.
- `byHour`는 시각별 원본 예약 수(지난 시각 예약 포함)이고, 그중 `h < 현재 KST 시`의 합계가 `expiredPending`입니다. 화면은 `byHour`에서 `h >= 현재 시`만 골라 누적을 계산합니다.
- 같은 학번으로 다른 시각을 누르면 덮어쓰고, 같은 선택을 다시 누르면 `choice: ""`로 삭제됩니다.
- 잘못된 PIN은 `401`을 돌려주며, 서버는 `env.ADMIN_PIN`과 상수 시간 비교(둘 다 SHA-256 후 XOR 누적)합니다. `ADMIN_PIN`이 비어 있으면 관리자 요청을 전부 거부합니다.

## 보안 · 개인정보

- 학번 8자리 원문은 서버 메모리에서만 쓰고, `sid:v1:${SID_SALT}:${학번}`을 Web Crypto SHA-256으로 해시한 64자리 hex(`sid_hash`)만 D1에 저장합니다. 솔트가 비밀값이라 8자리 학번을 역산하기 어렵습니다.
- 클라이언트는 자기 학번(`assembly_my_sid`)과 자기 선택(`assembly_my_choice`)만 `sessionStorage`에 둡니다. 다른 사람 학번은 저장하지 않습니다.
- `SID_SALT`를 운영 중에 바꾸면 기존 `sid_hash`와 더 이상 일치하지 않아 같은 학번이 중복 집계될 수 있습니다. 한 번 정한 값은 유지하세요.
- `ADMIN_PIN`은 8자리 이상의 추측하기 어려운 값으로 정하세요. PIN 입력값은 브라우저 저장소에 저장하지 않습니다.

## 배포 (Wrangler CLI — 권장)

준비물: Cloudflare 계정(무료), Node.js 18+.

```bash
cd student-assembly/quorum-web

# 1) Wrangler 설치 + Cloudflare 로그인 (브라우저 창이 열림)
npm install -g wrangler
wrangler login

# 2) D1 데이터베이스 생성 → 출력되는 database_id를 wrangler.toml의 REPLACE_WITH_YOUR_D1_DATABASE_ID에 붙여넣기
wrangler d1 create student-assembly-quorum

# 3) 스키마 적용 (meta: onsite=249, updated_at / checkins 테이블)
wrangler d1 execute student-assembly-quorum --remote --file=schema.sql

# 4) Pages 프로젝트 생성 + 배포 (반드시 functions/ 가 있는 이 폴더에서 실행)
wrangler pages project create student-assembly-quorum --production-branch main
wrangler pages deploy
#   wrangler 구버전이면: wrangler pages deploy public

# 5) 시크릿 2개 등록 (프로젝트 생성·첫 배포 후에 실행)
wrangler pages secret put ADMIN_PIN --project-name student-assembly-quorum
wrangler pages secret put SID_SALT  --project-name student-assembly-quorum
#   SID_SALT 예: openssl rand -hex 32  (길고 무작위한 값)
```

배포가 끝나면 `https://student-assembly-quorum.pages.dev` (또는 `wrangler.toml`의 `name`으로 정한 주소)에서 열립니다.
`wrangler.toml`의 `name` / `database_name`을 먼저 바꿔도 됩니다. `database_id`를 바꾼 경우에는 다시 `wrangler pages deploy` 해야 반영됩니다.

### 확인

- 브라우저에서 `https://<프로젝트>.pages.dev/api/state` → `{"onsite":249,...,"arrived":0,"expiredPending":0,...}` 형태 JSON 확인
- 페이지에서 학번 8자리 입력 → 도착 시각 선택 → 새로고침 후 내 선택 표시·집계 변화 확인
- 관리자 카드에서 `🔒 관리자 PIN 입력` 펼침 → PIN 입력 → `+1` 로 현장 인원 변경 확인

## Cloudflare 대시보드로 설정하는 경우

1. **Workers & Pages → Create → Pages**에서 Git 저장소를 연결합니다. 빌드 명령은 비우고, 출력 디렉터리는 `public`로 지정합니다 (`functions/` 폴더는 같은 저장소 루트에 있어야 합니다).
2. 프로젝트 → **Settings → Bindings → Add → D1 database**: 변수 이름 `DB`, 대상은 만든 D1 데이터베이스(`student-assembly-quorum`)를 고릅니다.
3. 프로젝트 → **Settings → Variables and Secrets → Add**: `ADMIN_PIN`(Secret), `SID_SALT`(Secret)를 등록합니다.
4. `schema.sql`은 대시보드 D1 콘솔 또는 `wrangler d1 execute ... --remote --file=schema.sql`로 한 번 실행합니다.

## 로컬 테스트 (선택)

```bash
cd student-assembly/quorum-web
wrangler d1 execute student-assembly-quorum --local --file=schema.sql
# .dev.vars 파일을 만들고 (저장소에 올리지 말 것)
#   ADMIN_PIN=1234
#   SID_SALT=local-test-salt
wrangler pages dev
```

## 운영 메모

- 무료 플랜 한도(대략): Pages Functions 100,000 요청/일, D1 5백만 rows read/일 · 100,000 rows written/일. 15초 폴링은 화면 하나당 시간당 약 240회를 사용합니다. 동시 접속이 수백 명 규모면 한도에 걸릴 수 있으니 `index.html`의 `POLL_MS`(기본 15000ms)를 조정하거나 Cloudflare 유료 플랜을 고려하세요.
- 지난 시각 판정은 시(時) 단위입니다. 예: KST 13:05이면 `09:00`~`12:00` 예약은 자동 제외되고, `13:00`은 유효합니다. KST 22:00~23:59에는 모든 슬롯(09~21)이 지난 시각으로 처리됩니다.
- 상수를 바꾸려면 `functions/api/_lib.js`의 `QUORUM`/`WARN_AT`/`GO_AT`/`DEFAULT_ONSITE`/`HOURS`와 `public/index.html` 상단의 같은 값, `schema.sql` 초기 `onsite`를 함께 맞추세요.
