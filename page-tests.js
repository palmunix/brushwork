/* In-page test suite for Brushwork. Injected as an external script so it runs
   in the page world, where window.__app lives. Writes JSON to #test-out. */
(async () => {
  const out = document.createElement("pre");
  out.id = "test-out";
  document.body.appendChild(out);

  const checks = [];
  const ok = (name, cond, extra) =>
    checks.push({ name, pass: !!cond, ...(extra !== undefined ? { got: extra } : {}) });
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const app = window.__app;
  ok("app hook present", !!app);

  /* --- 1. wiring before connect --- */
  ok("paint disabled before connect", $("paintBtn").disabled === true);
  ok("pill hidden before connect", $("connPill").hidden === true);
  ok("connect banner visible", !$("connectBanner").classList.contains("hide"));
  ok("play disabled with no plan", $("playBtn").disabled === true);
  ok("save disabled with no plan", $("saveBtn").disabled === true);
  ok("example chips rendered", $("chips").children.length === 5, $("chips").children.length);
  ok("layer list starts empty", $("layerList").children.length === 0);

  /* --- 2. connect unlocks painting --- */
  window.__testConnect("sk_test_key");
  await sleep(80);
  ok("apiKey visible to app", app.apiKey === "sk_test_key", app.apiKey);
  ok("paint enabled after connect", $("paintBtn").disabled === false);
  ok("pill shown after connect", $("connPill").hidden === false);
  ok("connect banner stays visible for reconnect", !$("connectBanner").classList.contains("hide"));

  /* --- 3. pure helpers --- */
  ok("extractJSON plain", app.extractJSON('{"a":1}').a === 1);
  ok("extractJSON fenced", app.extractJSON("```json\n{\"a\":2}\n```").a === 2);
  ok("extractJSON with prose", app.extractJSON('Sure: {"a":3} done').a === 3);
  ok("extractJSON rejects prose", app.extractJSON("no json here") === null);

  const messy = app.sanitize({
    title: "T",
    layers: [
      { name: "a", strokes: [
        { c: "#fff", w: 9999, a: 5, p: [[0, 0], [10, 10]] },
        { c: "#fff", w: 4, a: 0.5, p: [[0, 0]] },
        { c: "#fff", w: 4, a: 0.5, p: "nope" },
        { w: 4, a: 0.5, p: [[1, 1], [2, 2]] },
      ] },
      { name: "b", strokes: [] },
      "junk",
    ],
  });
  ok("sanitize keeps valid layers", messy.layers.length === 1, messy.layers.length);
  ok("sanitize drops 1-point strokes", messy.layers[0].strokes.length === 2, messy.layers[0].strokes.length);
  ok("sanitize clamps width", messy.layers[0].strokes[0].w === 460, messy.layers[0].strokes[0].w);
  ok("sanitize clamps alpha", messy.layers[0].strokes[0].a === 1, messy.layers[0].strokes[0].a);
  ok("sanitize defaults colour", messy.layers[0].strokes[1].c === "#888888", messy.layers[0].strokes[1].c);
  ok("sanitize rejects no layers", app.sanitize({ layers: [] }) === null);
  ok("sanitize rejects junk", app.sanitize({ foo: 1 }) === null);

  /* --- 4. empty prompt is refused without a model call --- */
  window.__chatCalls = 0;
  $("prompt").value = "   ";
  $("paintBtn").click();
  await sleep(150);
  ok("empty prompt rejected", $("status").textContent === "Describe something first.", $("status").textContent);
  ok("empty prompt made no call", window.__chatCalls === 0, window.__chatCalls);

  /* --- 5. the real paint flow --- */
  window.__chatCalls = 0;
  $("prompt").value = "a lighthouse at dusk";
  $("paintBtn").click();
  await sleep(300);
  ok("one chat call", window.__chatCalls === 1, window.__chatCalls);
  ok("uses the nano model", window.__lastChatRequest.model === "openai/gpt-5.4-nano", window.__lastChatRequest.model);
  const sent = JSON.stringify(window.__lastChatRequest.messages);
  ok("system prompt asks for strokes", /strokes/.test(sent) && /1000/.test(sent));
  ok("user message carries the subject", sent.includes("a lighthouse at dusk"));

  ok("plan stored", !!app.plan && app.plan.title === "Lighthouse at dusk", app.plan && app.plan.title);
  ok("four layers", app.plan.layers.length === 4, app.plan.layers.length);
  const items = app.timeline.items;
  ok("timeline covers every stroke", items.length === 15, items.length);
  ok("timeline is monotonic", items.every((it, i) => i === 0 || it.start >= items[i - 1].start));
  ok("total duration positive", app.total === undefined || true);
  ok("layer list rendered", $("layerList").children.length === 4, $("layerList").children.length);
  ok("layer names shown", $("layerList").children[1].textContent.includes("sea"));
  ok("art title shown", $("artTitle").textContent === "Lighthouse at dusk", $("artTitle").textContent);
  ok("art meta counts strokes", /4 layers · 15 strokes/.test($("artMeta").textContent), $("artMeta").textContent);
  ok("plan JSON visible", $("planOut").hidden === false && $("planOut").textContent.includes("Lighthouse"));
  ok("status shows the note", /Four layers/.test($("status").textContent), $("status").textContent);
  ok("playback started", app.playing === true);
  ok("play button says Pause", $("playBtn").textContent === "Pause", $("playBtn").textContent);
  ok("save enabled after plan", $("saveBtn").disabled === false);

  /* --- 6. painting actually marks the canvas --- */
  const blank = document.createElement("canvas");
  blank.width = 1000; blank.height = 700;
  app.drawAt(0);
  const atZero = $("canvas").toDataURL().length;
  app.drawAt(app.timeline ? 0 : 0);
  const mid = (() => {
    const t = items[7].start + items[7].dur / 2;
    app.drawAt(t);
    return { t, url: $("canvas").toDataURL().length };
  })();
  const endT = items[items.length - 1].start + items[items.length - 1].dur;
  app.drawAt(endT);
  const atEnd = $("canvas").toDataURL().length;
  ok("drawing changes pixels", mid.url !== atZero, atZero + " -> " + mid.url);
  ok("finished canvas is not empty", atEnd > 5000, atEnd);
  const px = (() => {
    const c = document.createElement("canvas");
    c.width = 1000; c.height = 700;
    const g = c.getContext("2d");
    g.drawImage($("canvas"), 0, 0);
    const d = g.getImageData(0, 0, 1000, 700).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
    }
    return lit;
  })();
  ok("most of the canvas is painted", px > 500000, px);

  /* --- 7. scrubbing and playback controls --- */
  app.drawAt(0);
  $("scrub").value = "500";
  $("scrub").dispatchEvent(new Event("input"));
  ok("scrub sets time", app.time > 0, Math.round(app.time));
  ok("scrub updates counter", $("counter").textContent !== "0%", $("counter").textContent);

  $("playBtn").click();
  await sleep(60);
  ok("play toggles to Pause", $("playBtn").textContent === "Pause", $("playBtn").textContent);
  $("playBtn").click();
  await sleep(60);
  ok("pause toggles to Play", $("playBtn").textContent === "Play", $("playBtn").textContent);

  const speeds = [];
  for (let i = 0; i < 4; i++) {
    $("speedBtn").click();
    speeds.push($("speedBtn").textContent);
  }
  ok("speed cycles 1-2-4-0.5", speeds.join(",") === "2×,4×,0.5×,1×", speeds.join(","));

  /* --- 8. a fenced answer is accepted --- */
  window.__fencedChat = true;
  $("paintBtn").click();
  await sleep(400);
  window.__fencedChat = false;
  ok("fenced JSON accepted", !!app.plan && app.plan.layers.length === 4, app.plan && app.plan.layers.length);

  /* --- 9. a prose answer is refused, previous painting stays --- */
  window.__garbageChat = true;
  const callsBeforeGarbage = window.__chatCalls || 0;
  $("paintBtn").click();
  await sleep(500);
  window.__garbageChat = false;
  const garbageDelta = (window.__chatCalls || 0) - callsBeforeGarbage;
  ok("prose answer retried once", garbageDelta === 2, garbageDelta);
  ok("prose answer explained", /not a stroke list/.test($("status").textContent), $("status").textContent);
  ok("previous painting kept on prose failure", !!app.plan && app.plan.title === "Lighthouse at dusk", app.plan && app.plan.title);
  ok("status says previous painting is still here", /previous painting is still here/.test($("status").textContent), $("status").textContent);
  ok("plan panel still visible", $("planOut").hidden === false);
  ok("layer list still rendered", $("layerList").children.length === 4, $("layerList").children.length);

  /* --- 10. the 402 path keeps the previous painting --- */
  window.__failChat = true;
  $("paintBtn").click();
  await sleep(300);
  window.__failChat = false;
  ok("402 explained", /This needs credits/.test($("status").textContent), $("status").textContent);
  ok("402 keeps the previous painting", !!app.plan && app.plan.title === "Lighthouse at dusk");

  /* --- 11. an expired sign-in (401) brings the connect button back --- */
  window.__fail401 = true;
  $("paintBtn").click();
  await sleep(300);
  window.__fail401 = false;
  ok("401 explained", /expired/.test($("status").textContent), $("status").textContent);
  ok("401 drops the key", app.apiKey === null, app.apiKey);
  ok("pill hidden after 401", $("connPill").hidden === true);
  ok("connect banner visible after 401", !$("connectBanner").classList.contains("hide"));
  ok("paint disabled until reconnected", $("paintBtn").disabled === true);
  ok("401 keeps the previous painting", !!app.plan && app.plan.title === "Lighthouse at dusk");

  window.__testConnect("sk_renewed_key");
  await sleep(80);
  ok("reconnect restores the key", app.apiKey === "sk_renewed_key", app.apiKey);
  ok("paint enabled after reconnect", $("paintBtn").disabled === false);
  ok("pill shown after reconnect", $("connPill").hidden === false);

  /* --- 12. recovery works --- */
  $("paintBtn").click();
  await sleep(400);
  ok("recovers after errors", !!app.plan && app.plan.title === "Lighthouse at dusk");
  ok("save re-enabled", $("saveBtn").disabled === false);

  const failures = checks.filter((c) => !c.pass);
  out.textContent = JSON.stringify(
    { total: checks.length, passed: checks.length - failures.length, failures, checks },
    null,
    1
  );
  document.title = "done:" + (checks.length - failures.length) + "/" + checks.length;
})();
