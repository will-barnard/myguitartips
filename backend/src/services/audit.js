import { query } from '../db/pool.js';

// Who did what to which thing. Written for grants, revokes, publishes and
// role changes — the actions someone will later ask "who did that?" about.
export async function audit(actorId, action, targetType, targetId, detail = {}, client = null) {
  const q = client ? client.query.bind(client) : query;
  await q(
    'INSERT INTO audit_log (actor_id, action, target_type, target_id, detail) VALUES ($1, $2, $3, $4, $5)',
    [actorId || null, action, targetType || null, targetId != null ? String(targetId) : null, detail],
  );
}
