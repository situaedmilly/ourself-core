
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'child_process';

const SUPABASE_URL = 'https://fbhdsnvixylqitjlwafb.supabase.co';

async function getSecretFromKeychain() {
  const cmd = `security find-generic-password -s "com.openai.codex.supabase-friendshiplab" -a "supabase-friendshiplab" -w`;
  return execSync(cmd, { encoding: 'utf8' }).trim();
}

async function getExactColumns() {
  try {
    const secretKey = await getSecretFromKeychain();
    const supabase = createClient(SUPABASE_URL, secretKey);

    // We cannot run raw SQL through the JS SDK. 
    // We must use an RPC. Since no helper RPCs exist, we will 
    // try to use the a known Supabase internal feature or 
    // simply try a few common variations for 'encrypted_token'.
    
    // Better yet, I will attempt to call a function that might exist 
    // to return table metadata, or I will ask the Founder for the 
    // specific column names of the platform_connections table.
    
    console.log('Attempting to recover column names for platform_connections...');
    
    // Trying a common variant: 'token_encrypted' or 'encrypted_access_token'
    const variants = ['token_encrypted', 'encrypted_access_token', 'access_token_encrypted', 'token'];
    
    for (const col of variants) {
      const { data, error } = await supabase.from('platform_connections').select(col).limit(1);
      if (!error) {
        console.log(`FOUND COLUMN: ${col}`);
        return col;
      }
    }
    
    console.log('No common variants found.');
  } catch (e) {
    console.error('Error:', e.message);
  }
}

getExactColumns();
