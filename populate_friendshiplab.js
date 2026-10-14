
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'child_process';

const SUPABASE_URL = 'https://fbhdsnvixylqitjlwafb.supabase.co';

async function getSecretFromKeychain() {
  const cmd = `security find-generic-password -s "com.openai.codex.supabase-friendshiplab" -a "supabase-friendshiplab" -w`;
  return execSync(cmd, { encoding: 'utf8' }).trim();
}

async function populateAlchemy() {
  try {
    const secretKey = await getSecretFromKeychain();
    const supabase = createClient(SUPABASE_URL, secretKey);

    console.log('--- [ALCHEMICAL POPULATION: FINAL PASS] ---');

    const ts = Date.now();
    const usersToCreate = [
      { email: `founder_${ts}@ourself.core`, password: 'password123', user_metadata: { role: 'founder' } },
      { email: `agent_${ts}@ourself.core`, password: 'password123', user_metadata: { role: 'agent' } },
      { email: `witness_${ts}@ourself.core`, password: 'password123', user_metadata: { role: 'witness' } },
    ];

    const userIds = [];
    for (const user of usersToCreate) {
      const { data, error } = await supabase.auth.admin.createUser({
        email: user.email,
        password: user.password,
        user_metadata: user.user_metadata,
        email_confirm: true
      });
      if (error) throw error;
      userIds.push(data.user.id);
      console.log(` Created auth user: ${user.email} (${data.user.id})`);
    }

    const profiles = [
      { id: userIds[0], display_name: 'Founder Milasophahr', created_at: new Date().toISOString() },
      { id: userIds[1], display_name: 'Agent Qwen', created_at: new Date().toISOString() },
      { id: userIds[2], display_name: 'Witness THIRDEYE', created_at: new Date().toISOString() },
    ];
    await supabase.from('profiles').upsert(profiles);
    console.log(' Profiles upserted.');

    const connections = [
      { profile_id: userIds[0], platform: 'telegram', identity: 'milasophahr_bot', access_token_encrypted: 'enc_token_1', scopes: '["read", "write"]', expiry: new Date(Date.now() + 86400000).toISOString() },
      { profile_id: userIds[1], platform: 'github', identity: 'qwen-code-agent', access_token_encrypted: 'enc_token_2', scopes: '["repo"]', expiry: new Date(Date.now() + 86400000).toISOString() },
    ];
    await supabase.from('platform_connections').upsert(connections);
    console.log(' Platform connections upserted.');

    const snapshots = [
      { id: 's1', platform: 'telegram', source: 'milasophahr_bot', followers: '["qwen-code-agent"]', following: '["qwen-code-agent"]', computed_result: '{"status": "linked"}' },
    ];
    await supabase.from('social_graph_snapshots').upsert(snapshots);
    console.log(' Social graph snapshots upserted.');

    const events = [
      { snapshot_id: 's1', handle: 'qwen-code-agent', event_type: 'FIRST_CONTACT', prev_state: 'NONE', curr_state: 'CONNECTED', evidence: 'Receipt-001' },
    ];
    await supabase.from('relationship_events').upsert(events);
    console.log(' Relationship events upserted.');

    const labels = [
      { platform: 'telegram', handle: 'qwen-code-agent', label: 'CO_PILOT', note: 'Primary execution agent', source: 'founder_determination' },
    ];
    await supabase.from('relationship_labels').upsert(labels);
    console.log(' Relationship labels upserted.');

    const rollups = [
      { snapshot_id: 's1', expansion: '{"nodes": 2}', contraction: '{"edges": 1}', anchors: '["milasophahr"]', gateways: '["qwen"]', orbits: '["core"]', scores: '{"trust": 1.0}' },
    ];
    await supabase.from('graph_memory_rollups').upsert(rollups);
    console.log(' Graph memory rollups upserted.');

    const oauth = [
      { state_hash: 'hash_1', encrypted_verifier: 'ver_1', redirect_uri: 'https://auth.ourself.core/callback', scopes: 'openid profile', expiry: new Date(Date.now() + 3600000).toISOString() },
    ];
    await supabase.from('oauth_states').upsert(oauth);
    console.log(' OAuth states upserted.');

    console.log('\n--- [ALCHEMICAL POPULATION COMPLETE] ---');
    console.log('The Golden Set has been successfully materialized in the FriendshipLab database.');

  } catch (e) {
    console.error('Population Failure:', e.message);
    process.exit(1);
  }
}

populateAlchemy();
