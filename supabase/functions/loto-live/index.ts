import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};

function json(status: number, data: Record<string, unknown>) {
  return Response.json(data, { status, headers });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return json(401, { error: 'sign_in_required' });
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json(500, { error: 'function_configuration_missing' });

  const authClient = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json(401, { error: 'invalid_session' });

  let body;
  try { body = await request.json(); }
  catch { return json(400, { error: 'invalid_json' }); }
  if (!body || !Number.isSafeInteger(body.roundId) || body.roundId <= 0) {
    return json(400, { error: 'invalid_round' });
  }

  const id = crypto.randomUUID();
  let event;
  let payload;
  let remaining;
  if (body.action === 'reaction') {
    if (!Number.isInteger(body.index) || body.index < 0 || body.index >= 20) {
      return json(400, { error: 'invalid_reaction' });
    }
    const { data, error } = await authClient.rpc('loto_consume_reaction', {
      p_session_id: body.roundId, p_user_id: auth.user.id,
    });
    if (error) {
      const knownErrors = { reaction_limit: 429, reaction_not_allowed: 403, round_not_playing: 409 };
      const status = knownErrors[error.message as keyof typeof knownErrors];
      if (status) return json(status, { error: error.message });
      console.error('Loto reaction slot failed', error.code);
      return json(502, { error: 'reaction_service_failed' });
    }
    remaining = data;
    event = 'reaction';
    payload = { id, index: body.index };
  } else if (body.action === 'announcement') {
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 300) return json(400, { error: 'invalid_announcement' });
    const { data: profile, error: profileError } = await authClient.from('profiles').select('role,is_active')
      .eq('id', auth.user.id).maybeSingle();
    if (profileError) return json(502, { error: 'announcement_service_failed' });
    if (profile?.role !== 'admin' || !profile.is_active) return json(403, { error: 'administrator_required' });
    const { data: round, error: roundError } = await authClient.from('loto_sessions').select('status')
      .eq('id', body.roundId).maybeSingle();
    if (roundError) return json(502, { error: 'announcement_service_failed' });
    if (!round || !['waiting', 'playing', 'paused'].includes(round.status)) {
      return json(409, { error: 'round_closed' });
    }
    event = 'announcement';
    payload = { id, message };
  } else {
    return json(400, { error: 'invalid_action' });
  }

  const topic = encodeURIComponent(`tet-loto:${body.roundId}`);
  try {
    const response = await fetch(`${url}/realtime/v1/api/broadcast/${topic}/events/${event}?private=true`, {
      method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.error('Loto broadcast rejected', response.status);
      return json(502, { error: 'broadcast_failed', remaining });
    }
  } catch {
    console.error('Loto broadcast request failed');
    return json(502, { error: 'broadcast_failed', remaining });
  }
  return json(200, { ...payload, remaining });
});
