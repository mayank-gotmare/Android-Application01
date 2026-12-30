import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    '';
const statelessAuthOptions = {
    auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
    },
};
if (!process.env.SUPABASE_SECRET_KEY &&
    !process.env.SUPABASE_SERVICE_ROLE_KEY &&
    !process.env.SUPABASE_SERVICE_KEY &&
    process.env.NODE_ENV !== 'test') {
    console.warn('[Supabase] Missing secret/service_role key; falling back to publishable key which may fail Storage RLS.');
}
// Shared admin client (auth.admin & storage). Never call signInWithPassword on this singleton,
// otherwise the signed-in user JWT overrides the secret key in Storage requests and trips RLS.
export const supabase = createClient(supabaseUrl, supabaseKey, statelessAuthOptions);
// Dedicated ephemeral client factory for password logins so user sessions never leak into `supabase`.
export function createSupabaseAuthClient() {
    return createClient(supabaseUrl, supabaseKey, statelessAuthOptions);
}
//# sourceMappingURL=supabase.js.map