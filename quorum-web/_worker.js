// Auto-bundled Cloudflare Pages Advanced Mode _worker.js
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



// GET /api/state — 공개 집계만 반환한다. (onsite, updatedAt, byHour, cant, arrived, expiredPending, totalUnique)
async function handleState({ env }) {
  if (!env || !env.DB) return json({ error: '서버 설정이 완료되지 않았어요.' }, 500);
  try {
    return json(await getState(env));
  } catch (_) {
    return json({ error: '집계를 불러오지 못했어요.' }, 500);
  }
}



// POST /api/checkin  body: { sid: "20261226", choice: "13" | "cant" | "arrived" | "" }
// - sid 원문은 여기서만 쓰이고 솔트 섞은 SHA-256 해시(sid_hash)로만 D1에 저장한다.
// - choice "" 는 기존 등록 삭제(같은 선택을 다시 눌러 취소).
// - choice "arrived" 는 도착 예정을 빼고 현장 도착 완료로 바꾼다. onsite 는 건드리지 않는다(공식 출입 집계 기준).
async function handleCheckin({ request, env }) {
  if (!env || !env.DB) return json({ error: '서버 설정이 완료되지 않았어요.' }, 500);

  const body = await readJson(request);
  if (!body) return json({ error: '요청 형식이 올바르지 않아요.' }, 400);

  const sid = normalizeSid(body.sid);
  if (!sid) return json({ error: '학번은 숫자 8~9자리로 입력해 주세요.' }, 400);

  const choice = normalizeChoice(body.choice);
  if (choice === null) return json({ error: '도착 시각이 올바르지 않아요.' }, 400);

  if (typeof env.SID_SALT !== 'string' || env.SID_SALT.length === 0) {
    return json({ error: '서버 설정이 완료되지 않았어요.' }, 500);
  }

  let sidHash;
  try {
    sidHash = await hashSid(sid, env);
  } catch (_) {
    return json({ error: '학번을 안전하게 처리하지 못했어요.' }, 500);
  }

  const now = new Date().toISOString();

  try {
    if (choice === '') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM checkins WHERE sid_hash = ?1').bind(sidHash),
        upsertMeta(env, 'updated_at', now),
      ]);
    } else {
      await env.DB.batch([
        env.DB
          .prepare(
            'INSERT INTO checkins (sid_hash, choice, updated_at) VALUES (?1, ?2, ?3) ' +
              'ON CONFLICT(sid_hash) DO UPDATE SET choice = excluded.choice, updated_at = excluded.updated_at'
          )
          .bind(sidHash, choice, now),
        upsertMeta(env, 'updated_at', now),
      ]);
    }

    const state = await getState(env);
    return json({ ...state, myChoice: choice === '' ? '' : choice });
  } catch (_) {
    return json({ error: '저장하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 500);
  }
}



const MAX_ONSITE = 100000;
const MAX_DELTA = 10000;

// POST /api/admin/onsite  body: { pin, delta } 또는 { pin, value }
// - delta: 현재 onsite 에 더한다(0 미만으로 내려가지 않음, SQL 안에서 원자적으로 계산).
// - value: onsite 를 지정 값으로 설정한다.
async function handleOnsite({ request, env }) {
  if (!env || !env.DB) return json({ error: '서버 설정이 완료되지 않았어요.' }, 500);

  const body = await readJson(request);
  if (!body) return json({ error: '요청 형식이 올바르지 않아요.' }, 400);

  if (!(await verifyPin(body.pin, env))) {
    return json({ error: 'PIN이 올바르지 않아요.' }, 401);
  }

  const now = new Date().toISOString();
  const hasValue = body.value !== undefined && body.value !== null && body.value !== '';
  const hasDelta = body.delta !== undefined && body.delta !== null && body.delta !== '';
  const refTime = typeof body.refTime === 'string' ? body.refTime.trim().slice(0, 40) : '';

  try {
    if (hasValue) {
      const value = Number(body.value);
      if (!Number.isInteger(value) || value < 0 || value > MAX_ONSITE) {
        return json({ error: '현장 인원은 0 이상의 정수로 입력해 주세요.' }, 400);
      }
      const stmts = [
        upsertMeta(env, 'onsite', String(value)),
        upsertMeta(env, 'updated_at', now),
      ];
      if (refTime) stmts.push(upsertMeta(env, 'onsite_ref_time', refTime));
      await env.DB.batch(stmts);
    } else if (hasDelta) {
      const delta = Number(body.delta);
      if (!Number.isInteger(delta) || Math.abs(delta) > MAX_DELTA) {
        return json({ error: '변경 값이 올바르지 않아요.' }, 400);
      }
      await env.DB.batch([
        env.DB
          .prepare(
            "INSERT INTO meta (key, value) VALUES ('onsite', CAST(MAX(0, ?1) AS TEXT)) " +
              'ON CONFLICT(key) DO UPDATE SET value = CAST(MAX(0, CAST(meta.value AS INTEGER) + ?1) AS TEXT)'
          )
          .bind(delta),
        upsertMeta(env, 'updated_at', now),
      ]);
    } else {
      return json({ error: '변경할 값을 보내 주세요.' }, 400);
    }

    return json(await getState(env));
  } catch (_) {
    return json({ error: '현장 인원을 수정하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 500);
  }
}



// POST /api/admin/reset  body: { pin }
// 도착 예정·도착 완료·어려움 등록을 모두 지우고 onsite 를 초기값(249)으로 되돌린다.
async function handleReset({ request, env }) {
  if (!env || !env.DB) return json({ error: '서버 설정이 완료되지 않았어요.' }, 500);

  const body = await readJson(request);
  if (!body) return json({ error: '요청 형식이 올바르지 않아요.' }, 400);

  if (!(await verifyPin(body.pin, env))) {
    return json({ error: 'PIN이 올바르지 않아요.' }, 401);
  }

  const now = new Date().toISOString();

  try {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM checkins'),
      upsertMeta(env, 'onsite', String(DEFAULT_ONSITE)),
      upsertMeta(env, 'updated_at', now),
    ]);
    return json(await getState(env));
  } catch (_) {
    return json({ error: '초기화하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 500);
  }
}


export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (p === '/api/state' && request.method === 'GET') {
      return handleState({ request, env });
    }
    if (p === '/api/checkin' && request.method === 'POST') {
      return handleCheckin({ request, env });
    }
    if (p === '/api/admin/onsite' && request.method === 'POST') {
      return handleOnsite({ request, env });
    }
    if (p === '/api/admin/reset' && request.method === 'POST') {
      return handleReset({ request, env });
    }
    return env.ASSETS.fetch(request);
  },
};
