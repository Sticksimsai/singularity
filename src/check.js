// npm run check: asks every seat for one word, so you know the key, the credit and all six models work.
import { AGENTS, SEAT_ORDER } from './agents.js';
import { resolveSeats } from './models.js';
import { streamTurn, hasKey } from './llm.js';

if (!hasKey()) {
  console.error('Set OPENROUTER_API_KEY first.');
  process.exit(1);
}
const seats = await resolveSeats();
let bad = 0;
let cost = 0;
for (const id of SEAT_ORDER) {
  const web = AGENTS[id].web > 0 ? 1 : 0;
  try {
    const r = await streamTurn({
      model: seats[id][0],
      system: 'You are being tested.',
      messages: [{ role: 'user', content: web ? 'Search the web for NIST FIPS 204, then reply with the word ready.' : 'Reply with the word ready.' }],
      maxTokens: 60,
      web,
    });
    cost += r.usage.cost;
    if (!r.text) throw new Error('answered with nothing');
    console.log(`ok    ${AGENTS[id].name.padEnd(9)} ${seats[id][0].padEnd(36)} thinking ${r.reasoning ? 'shared' : 'hidden'}${web ? `, ${r.pages.length} pages` : ''}, $${r.usage.cost.toFixed(4)}`);
  } catch (e) {
    bad++;
    console.log(`FAIL  ${AGENTS[id].name.padEnd(9)} ${seats[id][0]}\n      ${e.message}`);
  }
}
console.log(bad ? `${bad} of 6 seats failed.` : `All six seats work. This check cost $${cost.toFixed(4)}.`);
process.exit(bad ? 1 : 0);
