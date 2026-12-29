# gwnu — 강릉캠 학생총회 집결 카운터 아카이브

2026-12-29 강원대학교 강릉캠퍼스 학생총회 집결 인원 카운터 미니앱과 자동 동기화 스크립트를 종료하며 남긴 소스·집계 기록 아카이브입니다.
서비스는 2026-12-29 저녁(약 20:15 KST)에 내려갔고, Cloudflare Pages 프로젝트(`student-assembly-quorum`)와 D1 데이터베이스도 함께 삭제했습니다.
아래 기존 주소는 더 이상 접속되지 않습니다.

- 기존 사이트: https://student-assembly-quorum.pages.dev (종료)
- 집계 원천: https://krassemble.org/kangwon-gangneung (강원대 강릉캠퍼스 학생총회 현장 인원)

## 구성

| 경로 | 내용 |
| --- | --- |
| `quorum-web/` | Cloudflare Pages Functions + D1로 만든 카운터 웹앱 (프론트 `public/index.html`, API `functions/`, 단일 파일 버전 `_worker.js`, `schema.sql`, `wrangler.toml`, `README.md`) |
| `quorum-tracker/` | 배포 전 단일 HTML 프로토타입/트래커 (`index.html`) |
| `sync.py` | krassemble.org에서 현장 참석 인원을 읽어 `/api/admin/onsite`로 반영하던 Playwright 스크립트 (`QUORUM_ADMIN_PIN`, `TARGET_URL` 환경변수 사용) |
| `.github/workflows/sync.yml` | 위 스크립트를 5분마다 돌리려던 GitHub Actions 워크플로 (수동 비활성 상태) |
| `accuracy-log.jsonl` | 시간대별 예측 누적과 실제 현장 인원 비교 기록 (2026-12-29, 개인정보 없음) |
| `final-state-snapshot.json` | 종료 시점 `GET /api/state` 집계 스냅샷 (2026-12-29 19:31 KST 업데이트, 현장 192명·19:20 기준) |

## 종료 시점 최종 집계 (`final-state-snapshot.json`)

- `onsite`: 192 (`19:20 기준`)
- `totalUnique`: 37
- `arrived`: 11
- `cant`: 3
- `expiredPending`: 15
- `byHour`: 12시 3, 13시 1, 14시 2, 15시 1, 16시 5, 18시 3, 20시 7, 21시 1 (나머지 시간 0)

## 보안 메모

- `ADMIN_PIN`, `SID_SALT`, Cloudflare API 토큰, 실제 학번·전화번호·이메일은 이 저장소에 포함하지 않았습니다.
- `wrangler.toml`의 `database_id`는 삭제된 D1 데이터베이스의 식별자입니다.
- `quorum-web/README.md`에 나오는 `ADMIN_PIN=1234`, `SID_SALT=local-test-salt` 등은 로컬 테스트용 예시 값입니다.
- 이 저장소는 공개 저장소입니다. 다시 배포하려면 새 Cloudflare 프로젝트와 별도의 `ADMIN_PIN`·`SID_SALT` 시크릿을 설정해야 합니다.
