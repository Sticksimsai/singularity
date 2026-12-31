// npm run check: asks every mind for one word, so you know the key, the credit and all six models work.
import { ORDER, resolveMinds } from './minds.js';
import { streamTurn, hasKey } from './llm.js';

if (!hasKey()) {
  console.error('Set OPENROUTER_API_KEY first.');
  process.exit(1);
}
const models = await resolveMinds();
let bad = 0;
for (const id of ORDER) {
  try {
    const r = await streamTurn({ model: models[id][0], system: 'You are being tested.', messages: [{ role: 'user', content: 'Reply with the word ready.' }], maxTokens: 60, web: 0 });
    if (!r.text) throw new Error('answered with nothing');
    console.log(`ok    ${id.padEnd(9)} ${models[id][0].padEnd(36)} $${r.usage.cost.toFixed(4)}`);
  } catch (e) {
    bad++;
    console.log(`FAIL  ${id.padEnd(9)} ${models[id][0]}\n      ${e.message}`);
  }
}
process.exit(bad ? 1 : 0);
