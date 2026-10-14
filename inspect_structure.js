
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'child_process';

const SUPABASE_URL = 'https://fbhdsnvixylqitjlwafb.supabase.co';

async function getSecretFromKeychain() {
  const cmd = `security find-generic-password -s "com.openai.codex.supabase-friendshiplab" -a "supabase-friendshiplab" -w`;
  return execSync(cmd, { encoding: 'utf8' }).trim();
}

async function inspectStructuralBoundaries() {
  try {
    const secretKey = await getSecretFromKeychain();
    const supabase = createClient(SUPABASE_URL, secretKey);

    const tables = [
      'profiles', 'platform_connections', 'oauth_states', 
      'social_graph_snapshots', 'relationship_events', 
      'graph_memory_rollups', 'relationship_labels'
    ];

    console.log('--- [STRUCTURAL BOUNDARY INSPECTION] ---');

    // 1. Column Definitions
    // Note: Since we can't run arbitrary SQL via the JS SDK without a wrapper RPC,
    // we attempt to use a common Supabase 'rpc' that might be available or 
    // we use the 'select' on a non-existent column to trigger a schema error 
    // that sometimes reveals the expected column.
    // However, the correct way is to check if the 'rubedo' migrations created a metadata RPC.
    
    console.log('\n[1/3] Testing for Metadata RPCs...');
    const { data: metadata, error: metaErr } = await supabase.rpc('get_table_metadata');
    if (metaErr) {
      console.log(' No general get_table_metadata RPC found.');
    } else {
      console.log(' Metadata retrieved:', JSON.stringify(metadata, null, 2));
    }

    // 2. RLS Policy Check
    console.log('\n[2/3] Testing for Policy RPCs...');
    const { data: policies, error: polErr } = await supabase.rpc('get_rls_policies');
    if (polErr) {
      console.log(' No get_rls_policies RPC found.');
    } else {
      console.log(' Policies retrieved:', JSON.stringify(policies, null, 2));
    }

    // 3. Migration SQL Check
    console.log('\n[3/3] Testing for Migration RPCs...');
    const { data: migrations, error: migErr } = await supabase.rpc('get_migration_sql');
    if (migErr) {
      console.log(' No get_migration_sql RPC found.');
    } else {
      console.log(' Migration SQL retrieved:', JSON.stringify(migrations, null, 2));
    }

  } catch (e) {
    console.error('Critical Failure:', e.message);
  }
}

inspectStructuralBoundaries();
