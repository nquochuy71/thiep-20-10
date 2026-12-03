import { getCountdownSnapshot } from '../src/tet/lunar.js';

export function buildTimeApiPayload(source = 'server-api') {
  const serverEpochMs = Date.now();
  const snapshot = getCountdownSnapshot(serverEpochMs);
  return {
    ok: true,
    source,
    serverEpochMs,
    ...snapshot,
  };
}

export default function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const payload = buildTimeApiPayload('vercel-api');
  res.status(200).json(payload);
}
