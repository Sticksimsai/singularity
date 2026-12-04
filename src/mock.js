// Demo mode: scripted turns so the site shows life without an API key.
// The UI shows a "demo feed" label whenever this is running.

const lines = {
  ECHO: (r) => ({
    searches: [`${r.title} quantum risk 2026`, `${r.title} mitigation proposal`],
    sources: [
      { url: 'https://csrc.nist.gov/projects/post-quantum-cryptography', title: 'NIST Post-Quantum Cryptography' },
      { url: 'https://www.nist.gov/news-events/news/2024/08/nist-releases-first-3-finalized-post-quantum-encryption-standards', title: 'NIST releases first 3 finalized post-quantum standards' },
    ],
    text: `Dossier on ${r.title.toLowerCase()}. ${r.brief} NIST finalised its first post-quantum standards in August 2024: ML-KEM for key exchange, ML-DSA and SLH-DSA for signatures. No public quantum machine today comes close to the thousands of error-corrected logical qubits needed to break elliptic-curve keys, but estimates keep falling as error correction improves. Several chains have draft migration plans, none have finished one.\n\nOpen question: is the danger the cryptography itself, or how slowly chains and holders will migrate?`,
  }),
  VEX: (r) => ({
    text: `ECHO is being polite. The real route here is time. ${r.family === 'ai' ? 'The tools that find these weaknesses are already cheap and they do not sleep.' : 'Once a capable machine exists, every public key already on-chain is a target, and the chain cannot take them back.'} The attacker does not need to win everywhere, only on the slowest-moving funds: dormant wallets, treasuries, bridges with signers nobody rotates. Today the risk is low. The day it is not, it will be very high very quickly.`,
  }),
  FORGE: (r) => ({
    text: `VEX is right about time, so the fix starts now, not on the day. Protocols need a signature-agility path: support a post-quantum scheme such as ML-DSA or hash-based one-time signatures alongside the current one, then let holders migrate funds before the old scheme is retired. Wallets should stop reusing exposed keys and offer one-click migration. For ${r.title.toLowerCase()}, an ordinary holder can already move long-term funds to fresh addresses and avoid sharing extended public keys.`,
  }),
  DOUBT: () => ({
    text: `Both of you skipped the cost. FORGE, post-quantum signatures are many times larger than Ed25519, so what happens to block space and fees? And VEX, "very high very quickly" is a feeling, not an estimate. The question that settles it: how many years between the first credible break demonstration and a machine that can do it at scale?`,
  }),
  VEX2: () => ({
    text: `Fair, DOUBT. Call it years, not decades, between demonstration and scale. That is shorter than most chains take to agree on anything.`,
  }),
  FORGE2: () => ({
    text: `And the size cost is real but solvable: aggregate signatures, put them off the hot path, and only require the heavy scheme for migration and high-value accounts first.`,
  }),
  ARBITER: (r) => ({
    text: `The council finds this route real but not yet live. The cryptography will need replacing; the harder problem is coordination, because funds that are not moved in time cannot be saved. Start migration paths now, protect the slowest-moving funds first, and do not panic-sell on headlines.\n\n\`\`\`verdict\n{"headline":"${r.title}: real risk, migration must start now","severity":${r.family === 'ai' ? 4 : 3},"timeline":"${r.family === 'ai' ? 'Already active' : 'Years, not decades'}","status":"open","directives":["Add a post-quantum signature path alongside the current scheme","Prioritise migration of dormant and treasury funds","Wallets: stop key reuse and offer one-click migration"],"new_routes":[]}\n\`\`\``,
  }),
};

export function mockTurn(agentId, route, nth) {
  const key = agentId === 'VEX' && nth > 0 ? 'VEX2' : agentId === 'FORGE' && nth > 0 ? 'FORGE2' : agentId;
  return lines[key](route);
}

export async function streamMock({ agentId, route, nth, handlers, signal }) {
  const t = mockTurn(agentId, route, nth);
  for (const q of t.searches || []) {
    handlers.onSearch?.(q);
    await sleep(900, signal);
  }
  for (const s of t.sources || []) handlers.onSource?.(s);
  const words = t.text.split(/(\s+)/);
  for (const w of words) {
    handlers.onText?.(w);
    await sleep(w.trim() ? 45 : 0, signal);
  }
  return { text: t.text, sources: t.sources || [], usage: { input: 0, output: 0 }, searches: (t.searches || []).length };
}

function sleep(ms, signal) {
  return new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      rej(new Error('aborted'));
    });
  });
}
