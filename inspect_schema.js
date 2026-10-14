
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'child_process';

const SUPABASE_URL = 'https://fbhdsnvixylqitjlwafb.supabase.co';

async function getSecretFromKeychain() {
  const cmd = `security find-generic-password -s "com.openai.codex.supabase-friendshiplab" -a "supabase-friendshiplab" -w`;
  return execSync(cmd, { encoding: 'utf8' }).trim();
}

async function inspectSchema() {
  try {
    const secretKey = await getSecretFromKeychain();
    const supabase = createClient(SUPABASE_URL, secretKey);

    const tables = [
      'profiles', 'platform_connections', 'oauth_states', 
      'social_graph_snapshots', 'relationship_events', 
      'graph_memory_rollups', 'relationship_labels'
    ];

    console.log('--- TABLE STRUCTURES ---');
    for (const table of tables) {
      console.log(`\nTable: ${table}`);
      // Use a raw RPC or a specific query to get column info if possible.
      // Since we have the secret key, we can attempt to query information_schema via a function 
      // or try to use the SDK's ability to fetch from a dummy table to trigger a schema error 
      // but the best way is a direct SQL query via a Supabase RPC if one exists.
      
      // Alternative: Try to select one row to see the returned object keys (since tables are empty, this might be tricky)
      const { data, error } = await supabase.from(table).select('*').limit(1);
      if (error) {
        console.error(` Error fetching ${table}: ${error.message}`);
      } else {
        console.log(` Structure: ${JSON.stringify(data)}`);
      }
    }

    console.log('\n--- RLS POLICIES ---');
    // Since we can't run raw SQL easily without an RPC, we will attempt to use 
    // a hypothetical 'get_policies' RPC if it was created by the Rubedo migrations.
    const { data: policies, error: polError } = await supabase.rpc('get_policies');
    if (polError) {
      console.log(' RPC get_policies not found or failed.');
    } else {
      console.log(JSON.stringify(policies, null, 2));
    }

  } catch (e) {
    console.error('Critical Failure:', e.message);
  }
}

inspectSchema();
