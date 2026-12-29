import {
  json,
  getState,
  hashSid,
  normalizeSid,
  normalizeChoice,
  readJson,
  upsertMeta,
} from './_lib.js';

// POST /api/checkin  body: { sid: "20261226", choice: "13" | "cant" | "arrived" | "" }
// - sid 원문은 여기서만 쓰이고 솔트 섞은 SHA-256 해시(sid_hash)로만 D1에 저장한다.
// - choice "" 는 기존 등록 삭제(같은 선택을 다시 눌러 취소).
// - choice "arrived" 는 도착 예정을 빼고 현장 도착 완료로 바꾼다. onsite 는 건드리지 않는다(공식 출입 집계 기준).
export async function onRequestPost({ request, env }) {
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
