
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'child_process';

const SUPABASE_URL = 'https://fbhdsnvixylqitjlwafb.supabase.co';

async function getSecretFromKeychain() {
  try {
    // Use the exact service and account identified in the PEEP
    const cmd = `security find-generic-password -s "com.openai.codex.supabase-friendshiplab" -a "supabase-friendshiplab" -w`;
    const secret = execSync(cmd, { encoding: 'utf8' }).trim();
    
    if (!secret) {
      throw new Error('Keychain retrieved an empty string.');
    }
    return secret;
  } catch (e) {
    throw new Error('Failed to bind keychain secret: ' + e.message);
  }
}

async function verifyConnection() {
  try {
    console.log('Attempting Keychain-to-Runtime binding...');
    const secretKey = await getSecretFromKeychain();
    
    console.log('Binding successful. Initiating Supabase Auth Probe...');
    const supabase = createClient(SUPABASE_URL, secretKey);
    
    // Probe: Attempt a simple query. 
    // PGRST116 means authenticated but no data, which is a success for connectivity.
    const { data, error } = await supabase.from('_any_table_').select('count').single();
    
    if (error && error.code === 'PGRST116') {
      console.log('STATUS: AUTHENTICATED (Reached database, table empty/missing)');
    } else if (error) {
      console.error('STATUS: CONNECTION_FAILED', error.message);
      process.exit(1);
    } else {
      console.log('STATUS: AUTHENTICATED (Data retrieved)');
    }
  } catch (e) {
    console.error('STATUS: BINDING_FAILURE', e.message);
    process.exit(1);
  }
}

verifyConnection();
