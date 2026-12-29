// 강릉캠 학생총회 집결 카운터 · Cloudflare Pages Functions 공통 헬퍼
// D1 바인딩(env.DB), 시크릿 env.ADMIN_PIN / env.SID_SALT 를 사용한다.

export const QUORUM = 477;
export const WARN_AT = 350;
export const GO_AT = 450;
export const DEFAULT_ONSITE = 249;
export const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];

const KST_OFFSET_HOURS = 9;

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch (_) {
    return null;
  }
}

// 학번 원문은 8~9자리 숫자만 허용한다. (저장하지 않음, 26학번 9자리 포함)
export function normalizeSid(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return '';
  const sid = String(input).trim();
  return /^\d{8,9}$/.test(sid) ? sid : '';
}

// choice: '9'..'21' | 'cant' | 'arrived' | ''(삭제/취소) | null(잘못된 값)
export function normalizeChoice(input) {
  if (input === null || input === undefined) return null;
  const raw = typeof input === 'number' ? String(input) : String(input).trim();
  if (raw === '' || raw === 'cant' || raw === 'arrived') return raw;
  if (!/^\d{1,2}$/.test(raw)) return null;
  const hour = Number(raw);
  return HOURS.includes(hour) ? String(hour) : null;
}

// 한국 표준시(KST, UTC+9)의 현재 시(0~23). 한국은 서머타임이 없다.
export function kstHour(date = new Date()) {
  return (date.getUTCHours() + KST_OFFSET_HOURS) % 24;
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

// 학번 + 비밀 솔트를 SHA-256 해시해서만 저장한다. (원문/솔트 없이는 8~9자리 학번을 되돌릴 수 없음)
export async function hashSid(sid, env) {
  const salt = env && typeof env.SID_SALT === 'string' ? env.SID_SALT : '';
  if (!salt) throw new Error('SID_SALT is not configured');
  const bytes = new TextEncoder().encode(`sid:v1:${salt}:${sid}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(digest);
}

async function sha256Bytes(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return new Uint8Array(digest);
}

// 관리자 PIN 비교: 두 값을 SHA-256으로 고정 길이화한 뒤 XOR 누적으로 비교해 조기 종료가 없다.
export async function verifyPin(input, env) {
  const expected = env && typeof env.ADMIN_PIN === 'string' ? env.ADMIN_PIN : '';
  if (!expected) return false; // ADMIN_PIN 미설정 시 관리자 기능 전부 거부
  if (typeof input !== 'string' || input.length === 0) return false;
  const [a, b] = await Promise.all([sha256Bytes(input), sha256Bytes(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function upsertMeta(env, key, value) {
  return env.DB
    .prepare(
      'INSERT INTO meta (key, value) VALUES (?1, ?2) ' +
        'ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .bind(key, String(value));
}

// 공개 집계 상태. 학번/해시는 절대 포함하지 않는다.
export async function getState(env) {
  const [metaResult, countResult] = await env.DB.batch([
    env.DB.prepare("SELECT key, value FROM meta WHERE key IN ('onsite', 'updated_at', 'onsite_ref_time')"),
    env.DB.prepare('SELECT choice, COUNT(*) AS n FROM checkins GROUP BY choice'),
  ]);

  const meta = {};
  for (const row of (metaResult && metaResult.results) || []) {
    meta[row.key] = row.value;
  }

  let onsite = Number.parseInt(meta.onsite, 10);
  if (!Number.isFinite(onsite) || onsite < 0) onsite = DEFAULT_ONSITE;

  const byHour = {};
  for (const h of HOURS) byHour[h] = 0;

  let cant = 0;
  let arrived = 0;
  let totalUnique = 0;
  const currentHour = kstHour();

  for (const row of (countResult && countResult.results) || []) {
    const choice = String(row.choice);
    const n = Number(row.n) || 0;
    if (n <= 0) continue;

    if (choice === 'cant') {
      cant += n;
      totalUnique += n;
    } else if (choice === 'arrived') {
      arrived += n;
      totalUnique += n;
    } else {
      const hour = Number(choice);
      if (HOURS.includes(hour)) {
        byHour[hour] += n;
        totalUnique += n;
      }
    }
  }

  // 현재 KST 시각보다 이전 시각(h < currentHour)의 도착 예정은 지난 시각으로 보고 누적에서 제외한다.
  let expiredPending = 0;
  for (const h of HOURS) {
    if (h < currentHour) expiredPending += byHour[h];
  }

  return {
    onsite,
    onsiteRefTime: typeof meta.onsite_ref_time === 'string' ? meta.onsite_ref_time : '',
    updatedAt: typeof meta.updated_at === 'string' ? meta.updated_at : '',
    byHour,
    cant,
    arrived,
    expiredPending,
    totalUnique,
  };
}
