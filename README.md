# Brushwork

Watch a language model paint. It composes a picture as real brush strokes — colours, widths, and paths — and then you watch it lay them onto the canvas one at a time, layer by layer.

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**[Try it →](https://palmunix.github.io/brushwork/)**

No image model is involved. The model writes a plan, and the browser paints it.

## How it works

1. You type a subject, e.g. `a lighthouse at dusk`.
2. One chat completion call asks `openai/gpt-5.4-nano` for strict JSON: a title, a short note, and 3–5 **layers**, each holding brush strokes.
3. Each stroke is a CSS colour, a width in canvas units, an opacity, and a polyline of 2–8 points on a 1000 × 700 canvas.
4. The browser validates the plan, builds a timeline where each stroke's duration scales with how far the brush actually travels, and animates them back to front.

Because the strokes are geometry rather than pixels, you can pause mid-stroke, scrub anywhere in the painting, change the speed, or re-watch the same drawing. The plan is the artwork: a successful new painting replaces it, while a failed request leaves the previous painting on screen.

The sign-in panel stays on the page after you connect, so if your key expires (`401`) you can reconnect without reloading.

### Why it looks like a painting and not like noise

The system prompt constrains the model the way a painter would plan:

- **Layer 1 is the ground** — two to four very broad strokes (width 260–420) covering the whole canvas.
- **Later layers are the subject** — narrower strokes, higher opacity, drawn on top.
- Total strokes stay under 70, so a painting finishes in roughly 8–15 seconds.

Everything the model returns is treated as untrusted. `sanitize()` clamps widths to 1–460 and opacity to 0.1–1, drops strokes with fewer than two points, limits layers to 20 strokes and 80 overall, and falls back to `#888888` for a missing colour. If the answer is prose instead of JSON, the app asks once more before giving up, and reports what went wrong.

## Controls

| Control | What it does |
| --- | --- |
| **Paint it** | Ask the model for a new plan and start painting it |
| **Play / Pause** | Stop and resume the animation |
| **Scrub** | Jump to any moment in the painting |
| **1× / 2× / 4× / 0.5×** | Cycle playback speed |
| **Save PNG** | Download the canvas as it currently stands |

Editing the subject and pressing Paint again replaces the painting from a blank canvas.

## Running it

There is no build step and no dependencies. The app is three files:

```
index.html   markup and styles
app.js       the whole game
```

Serve the directory over HTTP — `file://` will not work, because the sign-in widget is a module loaded from a CDN:

```sh
python3 -m http.server 8000
# then open http://127.0.0.1:8000/
```

## Models and endpoints

Both calls go to `https://gen.pollinations.ai`:

- `POST /v1/chat/completions` with `model: "openai/gpt-5.4-nano"` — one call per painting, temperature 0.9.

That is the only backend. There is no server of ours, no database, and no analytics.

## Payment

The app has no account system of its own. You sign in with Pollinations and the painting is billed to **your own** Pollen balance:

```html
<polli-connect budget="5" expiry="7" label="Watch a model paint"></polli-connect>
```

`budget="5"` grants the app at most 5 credits of spending and `expiry="7"` limits the grant to seven days. One painting is a single small text completion — well under a cent — so a normal session costs a fraction of a credit. When the balance is empty the API answers `402`, and when the key expires it answers `401`; the app says so plainly, keeps your previous painting, and lets you sign in again without losing it.

Nothing about you is stored: the access key lives in the widget, and the only thing this app keeps is the plan it is currently painting, in memory.

## Accessibility

- The canvas is exposed as `role="img"` with a label, and the stroke count, layer progress and current stroke are all available as text, so the painting is describable without seeing it.
- Every control is a real `<button>` or `<input>`, reachable by keyboard, with a visible `:focus-visible` ring.
- Status changes are announced through `role="status"` with `aria-live="polite"`.
- Layer progress is shown as text (`4/4`, `0/2`), never by colour alone.
- Body text meets WCAG AA contrast in the dark theme; there is no horizontal overflow down to 320 px.

## Tests

`build-harness.mjs` produces a self-contained `test-harness.html`: it swaps the CDN sign-in widget for a stub, replaces `fetch` with a deterministic painter, and exposes `window.__app` so the shipped code can be driven from a browser.

`page-tests.js` runs 71 assertions against it, covering wiring before sign-in, JSON extraction from fenced and prose-wrapped answers, plan sanitising (clamping, dropping, defaults), refusal of an empty subject without a model call, the full paint flow, layer list and progress, that the canvas actually changes while painting and is mostly covered at the end, scrubbing, speed cycling, play/pause, retry on an unreadable answer, keeping the connect panel available after sign-in, preserving the previous painting on `402`, prose or `401` failures, reconnecting after an expired key, and recovery afterwards.

```sh
node build-harness.mjs
# serve the directory, open test-harness.html, then inject page-tests.js
```

## Licence

MIT.
