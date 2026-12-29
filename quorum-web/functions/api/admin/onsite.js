import { json, getState, verifyPin, readJson, upsertMeta } from '../_lib.js';

const MAX_ONSITE = 100000;
const MAX_DELTA = 10000;

// POST /api/admin/onsite  body: { pin, delta } 또는 { pin, value }
// - delta: 현재 onsite 에 더한다(0 미만으로 내려가지 않음, SQL 안에서 원자적으로 계산).
// - value: onsite 를 지정 값으로 설정한다.
export async function onRequestPost({ request, env }) {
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
