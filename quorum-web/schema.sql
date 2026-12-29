-- 강릉캠 학생총회 집결 카운터 · Cloudflare D1 스키마
-- 적용: npx wrangler d1 execute student-assembly-quorum --remote --file=schema.sql
-- (로컬 테스트는 --remote 대신 --local)

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- sid_hash: 학번 8자리 + 비밀 솔트(SID_SALT)의 SHA-256 16진수. 학번 원문은 저장하지 않는다.
-- choice: 도착 예정 시각('9'..'21'), 'cant'(오늘은 어려움), 'arrived'(현장 도착 완료 · 예약 빼기)
CREATE TABLE IF NOT EXISTS checkins (
  sid_hash TEXT PRIMARY KEY,
  choice TEXT NOT NULL CHECK (choice IN ('9','10','11','12','13','14','15','16','17','18','19','20','21','cant','arrived')),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkins_choice ON checkins (choice);

-- 초기값: 12/29 02:45 krassemble.org 기준 실시간 현장 249명
INSERT INTO meta (key, value) VALUES ('onsite', '249') ON CONFLICT(key) DO NOTHING;
INSERT INTO meta (key, value) VALUES ('updated_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO NOTHING;
