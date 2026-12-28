// Builds a testable copy of Brushwork: swaps the CDN widget for a stub and
// replaces fetch with a deterministic painter, so the shipped code runs end to
// end without a real Pollinations account.
import { readFile, writeFile } from "node:fs/promises";

const DIR = "/home/marck/opencode/quests-apps/brushwork";
const SRC = DIR + "/index.html";
const APP = DIR + "/app.js";
const OUT = DIR + "/test-harness.html";

let html = await readFile(SRC, "utf8");
const app = await readFile(APP, "utf8");

const CDN =
  '<script defer src="https://cdn.jsdelivr.net/npm/@pollinations/ui@0.1.0-alpha.20/dist/connect.js"></script>';

const stub = `<script>
(() => {
  let key = null;
  class PolliConnectStub extends HTMLElement {
    get apiKey() { return key; }
    set apiKey(v) { key = v; }
    connectedCallback() { this.innerHTML = '<button type="button">Connect (stub)</button>'; }
  }
  customElements.define('polli-connect', PolliConnectStub);
  window.__testConnect = (k) => {
    key = k || null;
    document.querySelector('polli-connect').dispatchEvent(new Event('change'));
  };

  // A hand-written plan that looks like a real painter's answer: sky, water,
  // cliff, lighthouse, light beam.
  const PLAN = {
    title: 'Lighthouse at dusk',
    note: 'Four layers, back to front: sky, sea, rock, then the tower and its beam.',
    layers: [
      { name: 'sky', strokes: [
        { c: '#1b2c4a', w: 400, a: 1, p: [[120, 80], [420, 60], [760, 90], [960, 120]] },
        { c: '#3d4a6b', w: 320, a: 0.95, p: [[140, 220], [400, 200], [780, 230]] },
        { c: '#a5645a', w: 280, a: 0.9, p: [[160, 340], [420, 330], [700, 350], [940, 360]] },
        { c: '#f0a35e', w: 190, a: 0.85, p: [[200, 420], [440, 412], [700, 424]] },
      ] },
      { name: 'sea', strokes: [
        { c: '#132f3f', w: 300, a: 1, p: [[80, 520], [420, 512], [900, 528]] },
        { c: '#1d4a5e', w: 140, a: 0.8, p: [[120, 560], [380, 552], [700, 566]] },
        { c: '#2a6478', w: 60, a: 0.7, p: [[180, 600], [420, 594], [760, 606]] },
        { c: '#e9c48a', w: 22, a: 0.5, p: [[520, 540], [640, 548], [780, 556], [880, 566]] },
      ] },
      { name: 'rock', strokes: [
        { c: '#22252b', w: 200, a: 1, p: [[520, 640], [700, 610], [880, 650], [980, 690]] },
        { c: '#33383f', w: 90, a: 0.9, p: [[560, 630], [700, 600], [830, 640]] },
      ] },
      { name: 'tower', strokes: [
        { c: '#e6e2d8', w: 54, a: 1, p: [[700, 470], [706, 400], [704, 330]] },
        { c: '#c1415a', w: 44, a: 1, p: [[706, 400], [712, 372]] },
        { c: '#ffffff', w: 20, a: 1, p: [[706, 330], [742, 326]] },
        { c: '#ffe9a8', w: 12, a: 0.35, p: [[742, 326], [860, 300], [960, 286]] },
        { c: '#ffe9a8', w: 8, a: 0.22, p: [[742, 328], [880, 344], [970, 360]] },
      ] },
    ],
  };

  let calls = 0;
  const realFetch = window.fetch.bind(window);

  window.fetch = async (url, opts) => {
    const u = String(url);
    const body = opts && opts.body ? JSON.parse(opts.body) : {};
    if (/\\/v1\\/chat\\/completions/.test(u)) {
      calls++;
      window.__chatCalls = calls;
      window.__lastChatRequest = { model: body.model, messages: body.messages };
      if (window.__failChat) {
        return { ok: false, status: 402, json: async () => ({ error: { message: 'no credits' } }) };
      }
      if (window.__fail401) {
        return { ok: false, status: 401, json: async () => ({ error: { message: 'unauthorized' } }) };
      }
      if (window.__garbageChat) {
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { role: 'assistant', content: 'Sorry, I cannot draw that.' } }] }) };
      }
      if (window.__fencedChat) {
        return {
          ok: true, status: 200,
          json: async () => ({ choices: [{ message: { role: 'assistant', content: 'Here you go:\\n\\u0060\\u0060\\u0060json\\n' + JSON.stringify(PLAN) + '\\n\\u0060\\u0060\\u0060\\nHope you like it.' } }] }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { role: 'assistant', content: JSON.stringify(PLAN) } }] }) };
    }
    return realFetch(url, opts);
  };
})();
</script>`;

html = html.replace(CDN, stub);
if (!html.includes("PolliConnectStub")) {
  console.error("FAIL: CDN tag not replaced");
  process.exit(1);
}

html = html.replace('<script src="app.js"></script>', "<script>\n" + app + "\n</script>");

await writeFile(OUT, html, "utf8");
console.log("wrote", OUT, html.length, "bytes");
console.log("stub:", html.includes("PolliConnectStub"), "app inlined:", html.includes("__app"));
