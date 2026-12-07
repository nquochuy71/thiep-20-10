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
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json(500, { error: 'function_configuration_missing' });

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: auth, error: authError } = await supabase.auth.getUser(token);
  if (authError || !auth.user) return json(401, { error: 'invalid_session' });

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role, is_active')
    .eq('id', auth.user.id)
    .maybeSingle();
  if (profileError) return json(502, { error: 'profile_lookup_failed' });
  if (profile?.role !== 'admin' || !profile.is_active) return json(403, { error: 'administrator_required' });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json(400, { error: 'invalid_account' });
  }
  const input = body as Record<string, unknown>;
  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
  const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : username;
  const password = typeof input.password === 'string' ? input.password : '';
  const validUsername = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/.test(username)
    && username.length >= 3 && username.length <= 32;
  if (!validUsername || !displayName || displayName.length > 80) {
    return json(400, { error: 'invalid_account' });
  }
  if (password.length < 12 || password.length > 128) {
    return json(400, { error: 'invalid_password_length' });
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email: `${username}@tet.local`,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName },
    app_metadata: { username, role: 'player', tet_provisioned: true, created_by: auth.user.id },
  });
  if (error || !data.user) {
    if (error?.code === 'user_already_exists' || error?.code === 'email_exists') {
      return json(409, { error: 'username_taken' });
    }
    if (error?.code === 'weak_password' || error?.code === 'email_address_invalid') {
      return json(400, { error: error.code });
    }
    console.error('Tet account creation failed', error?.code ?? 'missing_user');
    return json(502, { error: 'account_creation_failed' });
  }

  return json(201, { id: data.user.id, username, displayName });
});
