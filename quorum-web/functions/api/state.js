import { json, getState } from './_lib.js';

// GET /api/state — 공개 집계만 반환한다. (onsite, updatedAt, byHour, cant, arrived, expiredPending, totalUnique)
export async function onRequestGet({ env }) {
  if (!env || !env.DB) return json({ error: '서버 설정이 완료되지 않았어요.' }, 500);
  try {
    return json(await getState(env));
  } catch (_) {
    return json({ error: '집계를 불러오지 못했어요.' }, 500);
  }
}
