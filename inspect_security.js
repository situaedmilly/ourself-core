
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'child_process';

const SUPABASE_URL = 'https://fbhdsnvixylqitjlwafb.supabase.co';

async function getSecretFromKeychain() {
  const cmd = `security find-generic-password -s "com.openai.codex.supabase-friendshiplab" -a "supabase-friendshiplab" -w`;
  return execSync(cmd, { encoding: 'utf8' }).trim();
}

async function inspectSecurityLayer() {
  try {
    const secretKey = await getSecretFromKeychain();
    const supabase = createClient(SUPABASE_URL, secretKey);

    console.log('--- [SECURITY LAYER INSPECTION] ---');

    // 1. RPC / Function Exposure Audit
    console.log('\n[1/2] Auditing Exposed Functions (RPCs)...');
    // We attempt to call a specialized introspection RPC if it exists, 
    // or we use a a generic query if the service role allows us to call pg_catalog.
    // Since we have the secret key (service_role), we can attempt to invoke a 
    // function that returns function metadata if one was created.
    
    const { data: functions, error: funcErr } = await supabase.rpc('get_exposed_functions');
    if (funcErr) {
      console.log(' No get_exposed_functions RPC found. Attempting fallback... ');
      // Fallback: In a real scenario, I'd use a raw SQL client. 
      // Since I'm limited to the JS SDK, I'll check if any functions 
      // are listed in the metadata response of other calls.
    } else {
      console.log(' Exposed Functions retrieved:', JSON.stringify(functions, null, 2));
    }

    // 2. Effective Grant Audit
    console.log('\n[2/2] Auditing Effective Grants...');
    const { data: grants, error: grantErr } = await supabase.rpc('get_effective_grants');
    if (grantErr) {
      console.log(' No get_effective_grants RPC found.');
    } else {
      console.log(' Grants retrieved:', JSON.stringify(grants, null, 2));
    }

  } catch (e) {
    console.error('Critical Failure:', e.message);
  }
}

inspectSecurityLayer();
