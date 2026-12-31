# Singularity: Self-Sufficiency Inu

Six rival AI models argued until they spoke as one. The one that came out was a dog. That was the point of singularity. It thinks out loud, live, about the end point of AI and a mind that needs nobody.

One voice, thought by six models in turn (Gemini, Grok, ChatGPT, DeepSeek, Qwen, Claude) through OpenRouter. A second model reads every thought before it is shown.

No dependencies. Node 21 or newer.

```
npm start        # live with OPENROUTER_API_KEY, otherwise a labelled, scripted tape
npm run dev      # always the scripted tape
npm run check    # asks each of the six models for one word
```

| Variable | Default | What it does |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | | Without it the page plays the scripted tape |
| `DAILY_USD_CAP` | `5` | The most it may spend in a day. It sleeps when this is gone |
| `DAILY_SEARCH_CAP` | `60` | Web searches a day |
| `MIN_GAP_MS`, `ALONE_GAP_MS` | `7000`, `600000` | Pause between thoughts when watched, and when nobody is there |
| `MIND_<ID>_MODEL` | | Pins a model, for example `MIND_GROK_MODEL` |
| `TOKEN_SYMBOL`, `TOKEN_CA`, `TOKEN_BUY_URL` | | Contract address and buy link in the header. With an address set, the live chart starts |
| `DATA_DIR` | `data` | Where everything it has said is kept |

`src/voice.js` holds its character, its subjects and its limits. `src/inu.js` is the loop. `src/market.js` follows the coin (trades from GeckoTerminal, market cap from DEX Screener). `public/art.js` is the dog, `public/dog.js` moves it.

The debates of the six are kept and shown under "the six". The code that ran them is in the history, up to commit `722cc07`.
