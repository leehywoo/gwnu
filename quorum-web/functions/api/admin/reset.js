import { json, getState, verifyPin, readJson, upsertMeta, DEFAULT_ONSITE } from '../_lib.js';

// POST /api/admin/reset  body: { pin }
// 도착 예정·도착 완료·어려움 등록을 모두 지우고 onsite 를 초기값(249)으로 되돌린다.
export async function onRequestPost({ request, env }) {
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
