// AGENT BRIDGE probe — canonical OURMODELSELFGENESIS binding via tunnel 127.0.0.1:11435.
import { ollamaChat, OURLLAMMASELF_VERSION } from '/Users/millysituated/Projects/ourself-core/ourself-agent-bridge-kernel/adapters/ollama-self.js';

const started = Date.now();
try {
  const result = await ollamaChat({
    messages: [
      { role: 'system', content: 'You are OURSELFTELLIGENCE, the local cognition instrument for OURMODELSELFGENESIS. Be terse. No chain-of-thought; answer directly.' },
      { role: 'user', content: 'Reply with exactly: BRIDGE-COGNITION-LINK-OK' },
    ],
    model: 'ourmodelselfgenesis:latest',
    baseUrl: 'http://127.0.0.1:11435',
    signal: AbortSignal.timeout(1500000),
  });
  console.log(JSON.stringify({
    adapter: OURLLAMMASELF_VERSION,
    substrate: result.substrate,
    jurisdiction: result.jurisdiction,
    model: result.model,
    content: result.message?.content,
    done: result.done,
    done_reason: result.done_reason,
    execution_authority: result.execution_authority,
    requires_agentbridge_admission: result.requires_agentbridge_admission,
    elapsed_s: Math.round((Date.now() - started) / 100) / 10,
  }, null, 2));
} catch (e) {
  console.error(JSON.stringify({ adapter: OURLLAMMASELF_VERSION, error: String(e), cause: String(e?.cause || ''), elapsed_s: Math.round((Date.now() - started) / 100) / 10 }));
  process.exit(1);
}
