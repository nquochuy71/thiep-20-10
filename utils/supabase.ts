import { createClient } from '@supabase/supabase-js';
import { getAccessToken } from '../src/auth/client.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey, {
  accessToken: getAccessToken,
}) : null;
