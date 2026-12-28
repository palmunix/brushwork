/* Brushwork — a model plans a painting as brush strokes, then paints it. */
(() => {
  "use strict";

  const API = "https://gen.pollinations.ai";
  const CHAT_MODEL = "openai/gpt-5.4-nano";
  const W = 1000;
  const H = 700;

  const $ = (id) => document.getElementById(id);

  const canvas = $("canvas");
  const ctx = canvas.getContext("2d");

  const EXAMPLES = [
    "a lighthouse at dusk",
    "a cat asleep on a windowsill",
    "a red boat in grey water",
    "a city skyline in fog",
    "sunflowers in a glass jar",
  ];

  const state = {
    apiKey: null,
    plan: null,
    timeline: null,
    total: 0,
    time: 0,
    playing: false,
    speed: 1,
    last: 0,
    raf: 0,
  };

  /* ---------- connect ---------- */

  function setConnected(connected) {
    // Keep the connect widget on the page so an expired sign-in can be renewed.
    $("connPill").hidden = !connected;
    const note = $("connectNote");
    if (note) {
      note.textContent = connected
        ? "Signed in. Keep this panel here — if your sign-in expires, you can reconnect without losing your painting."
        : "Signing in lets the painting be billed to your Pollen balance. Nothing you type is stored anywhere but this browser.";
    }
    syncButtons();
  }

  function syncButtons() {
    const ready = !!state.apiKey;
    const busy = !!state.busy;
    $("paintBtn").disabled = !ready || busy;
    $("playBtn").disabled = !state.plan;
    $("speedBtn").disabled = !state.plan;
    $("saveBtn").disabled = !state.plan;
  }

  function watchConnect() {
    const el = document.querySelector("polli-connect");
    if (!el) return;
    const read = () => {
      state.apiKey = el.apiKey || null;
      setConnected(!!state.apiKey);
    };
    el.addEventListener("change", read);
    el.addEventListener("connected", read);
    read();
    // The widget attaches its key asynchronously after a return from the
    // auth flow, and does not always emit another event for it.
    let tries = 0;
    const poll = setInterval(() => {
      read();
      if (state.apiKey || ++tries > 40) clearInterval(poll);
    }, 500);
  }

  /* ---------- status ---------- */

  function status(msg, kind) {
    const el = $("status");
    el.textContent = msg || "";
    el.className = "status" + (kind ? " " + kind : "");
  }

  /* ---------- planning ---------- */

  const SYSTEM = [
    "You are a painter that works in flat vector brush strokes.",
    "Given a subject, respond with ONE JSON object and nothing else.",
    "Schema:",
    '{"title":string,"note":string,"layers":[{"name":string,"strokes":[{"c":string,"w":number,"a":number,"p":[[number,number],...]}]}]}',
    "Rules:",
    "- Canvas coordinates: x from 0 to 1000 (left to right), y from 0 to 700 (top to bottom, y=0 is the sky).",
    "- 3 to 5 layers, painted back to front. The first layer is the ground: 2 to 4 very broad strokes with w between 260 and 420 that cover the whole canvas.",
    "- Every layer has 6 to 18 strokes. Total strokes must stay under 70.",
    "- Each stroke is a polyline of 2 to 8 points. Curves are fine: give more points, not fewer.",
    "- w is stroke width in canvas units (2 to 420). a is opacity from 0.15 to 1.",
    "- c is any CSS colour: hex like #2f6b8f, or a name like \"tomato\".",
    "- Later layers are the subject and its details, so use narrower strokes and higher opacity.",
    "- no text, no labels, no gradients, no images: only strokes.",
  ].join("\n");

  function extractJSON(text) {
    if (!text) return null;
    let s = String(text).trim();
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    const first = s.indexOf("{");
    const last = s.lastIndexOf("}");
    if (first === -1 || last === -1 || last <= first) return null;
    try {
      return JSON.parse(s.slice(first, last + 1));
    } catch {
      return null;
    }
  }

  const num = (v, lo, hi, dflt) => {
    const n = typeof v === "number" ? v : parseFloat(v);
    if (!isFinite(n)) return dflt;
    return Math.min(hi, Math.max(lo, n));
  };

  /* Turns whatever the model produced into a plan we can trust to draw. */
  function sanitize(raw) {
    if (!raw || !Array.isArray(raw.layers)) return null;
    const layers = [];
    let total = 0;
    for (const layer of raw.layers) {
      if (!layer || !Array.isArray(layer.strokes)) continue;
      const strokes = [];
      for (const s of layer.strokes) {
        if (!s || !Array.isArray(s.p)) continue;
        const p = [];
        for (const pair of s.p) {
          if (!Array.isArray(pair) || pair.length < 2) continue;
          p.push([num(pair[0], -40, W + 40, 0), num(pair[1], -40, H + 40, 0)]);
        }
        if (p.length < 2) continue;
        strokes.push({
          c: typeof s.c === "string" && s.c.trim() ? s.c.trim().slice(0, 32) : "#888888",
          w: num(s.w, 1, 460, 8),
          a: num(s.a, 0.1, 1, 1),
          p: p.slice(0, 10),
        });
        total++;
        if (total >= 80 || strokes.length >= 20) break;
      }
      if (strokes.length) {
        layers.push({ name: String(layer.name || "layer").slice(0, 24), strokes });
      }
      if (total >= 80) break;
    }
    if (!layers.length) return null;
    return {
      title: String(raw.title || "").slice(0, 60) || "Untitled",
      note: String(raw.note || "").slice(0, 200),
      layers,
    };
  }

  /* Each stroke gets a duration tied to how far the brush actually travels. */
  function buildTimeline(plan) {
    const items = [];
    let t = 0;
    plan.layers.forEach((layer, li) => {
      layer.strokes.forEach((stroke) => {
        let len = 0;
        for (let i = 1; i < stroke.p.length; i++) {
          len += Math.hypot(stroke.p[i][0] - stroke.p[i - 1][0], stroke.p[i][1] - stroke.p[i - 1][1]);
        }
        // Broad strokes cover more ground but should not crawl.
        const dur = Math.min(1100, Math.max(110, 130 + len * 1.15 + stroke.w * 1.4));
        items.push({ li, stroke, start: t, dur, len });
        t += dur;
      });
    });
    return { items, total: t };
  }

  /* ---------- drawing ---------- */

  function strokePath(points, upto) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    if (points.length === 2) {
      const x = points[0][0] + (points[1][0] - points[0][0]) * upto;
      const y = points[0][1] + (points[1][1] - points[0][1]) * upto;
      ctx.lineTo(x, y);
      return;
    }
    // Walk the polyline until the budget for this frame runs out.
    let remaining = upto;
    for (let i = 1; i < points.length; i++) {
      const ax = points[i - 1][0], ay = points[i - 1][1];
      const bx = points[i][0], by = points[i][1];
      const seg = Math.hypot(bx - ax, by - ay) || 0.0001;
      const share = seg / totalLen(points);
      if (remaining >= share) {
        ctx.lineTo(bx, by);
        remaining -= share;
      } else {
        ctx.lineTo(ax + (bx - ax) * (remaining / share), ay + (by - ay) * (remaining / share));
        return;
      }
    }
  }

  function totalLen(points) {
    let len = 0;
    for (let i = 1; i < points.length; i++) {
      len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    return len || 0.0001;
  }

  function paintStroke(stroke, progress) {
    ctx.save();
    ctx.globalAlpha = stroke.a;
    ctx.strokeStyle = stroke.c;
    ctx.lineWidth = stroke.w;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (progress >= 1) {
      ctx.beginPath();
      ctx.moveTo(stroke.p[0][0], stroke.p[0][1]);
      for (let i = 1; i < stroke.p.length; i++) ctx.lineTo(stroke.p[i][0], stroke.p[i][1]);
    } else {
      strokePath(stroke.p, progress);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawAt(t) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#11141b";
    ctx.fillRect(0, 0, W, H);
    if (!state.timeline) return;
    let active = -1;
    for (let i = 0; i < state.timeline.items.length; i++) {
      const it = state.timeline.items[i];
      if (t < it.start) break;
      const local = Math.min(1, (t - it.start) / it.dur);
      paintStroke(it.stroke, local);
      if (local < 1) active = i;
    }
    setActive(active);
  }

  let lastActive = -2;
  function setActive(index) {
    if (index === lastActive) return;
    lastActive = index;
    const items = state.timeline ? state.timeline.items : [];
    const list = $("layerList").children;
    const current = items[index];
    const doneThrough = index === -1 ? items.length - 1 : index - 1;
    for (let li = 0; li < list.length; li++) {
      let done = 0;
      let count = 0;
      items.forEach((it, i) => {
        if (it.li !== li) return;
        count++;
        if (i <= doneThrough || index === -1) done++;
      });
      const el = list[li];
      el.classList.toggle("active", !!current && current.li === li);
      el.classList.toggle("done", count > 0 && done >= count && !(current && current.li === li));
      el.querySelector(".n").textContent = done + "/" + count;
    }
    if (index === -1) {
      $("brushNote").textContent = "Done — " + items.length + " strokes in " + (state.plan ? state.plan.layers.length : 0) + " layers.";
    } else if (current) {
      $("brushNote").textContent =
        "Painting " + (state.plan.layers[current.li] || {}).name + " · stroke " + (index + 1) + " of " + items.length +
        " · width " + Math.round(current.stroke.w);
    }
  }

  /* ---------- playback ---------- */

  function tick(now) {
    if (!state.playing || !state.timeline) return;
    if (!state.last) state.last = now;
    const dt = Math.min(120, now - state.last);
    state.last = now;
    state.time += dt * state.speed;
    if (state.time >= state.total) {
      state.time = state.total;
      stop();
    }
    drawAt(state.time);
    updateScrub();
    if (state.playing) state.raf = requestAnimationFrame(tick);
  }

  function play() {
    if (!state.timeline) return;
    if (state.time >= state.total) state.time = 0;
    state.playing = true;
    state.last = 0;
    $("playBtn").textContent = "Pause";
    state.raf = requestAnimationFrame(tick);
  }

  function stop() {
    state.playing = false;
    cancelAnimationFrame(state.raf);
    $("playBtn").textContent = state.time >= state.total ? "Replay" : "Play";
  }

  function updateScrub() {
    const pct = state.total ? state.time / state.total : 0;
    $("scrub").value = String(Math.round(pct * 1000));
    $("counter").textContent = Math.round(pct * 100) + "%";
  }

  /* ---------- painting (the API call) ---------- */

  async function askModel(subject) {
    const res = await fetch(API + "/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + state.apiKey,
      },
      body: JSON.stringify({
        model: CHAT_MODEL,
        temperature: 0.9,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: "Paint: " + subject },
        ],
      }),
    });

    if (res.status === 402) throw new Error("credits");
    if (res.status === 401) {
      // The key expired or was revoked. Drop it and leave the connect widget
      // available so the player can sign in again.
      state.apiKey = null;
      setConnected(false);
      throw new Error("expired");
    }
    if (!res.ok) throw new Error("The model did not answer (HTTP " + res.status + ").");

    const data = await res.json();
    const text =
      data && data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content
        : "";
    return sanitize(extractJSON(text));
  }

  async function paint() {
    const subject = $("prompt").value.trim();
    if (!subject) {
      status("Describe something first.", "err");
      return;
    }
    if (!state.apiKey) {
      status("Sign in first, so the painting can be billed to your balance.", "err");
      return;
    }
    stop();
    state.busy = true;
    syncButtons();
    status("The model is drawing up the stroke list…");

    try {
      let plan = await askModel(subject);
      // Models occasionally answer in prose. One silent retry is cheaper for
      // the player than making them press the button again.
      if (!plan) {
        status("The first draft came back unreadable. Asking again…");
        plan = await askModel(subject);
      }
      if (!plan) {
        throw new Error("The model's answer was not a stroke list. Try again.");
      }

      state.plan = plan;
      state.timeline = buildTimeline(plan);
      state.total = state.timeline.total;
      state.time = 0;
      lastActive = -2;

      renderLayerList(plan);
      $("artTitle").textContent = plan.title;
      $("artMeta").textContent =
        plan.layers.length + " layers · " + state.timeline.items.length + " strokes · " +
        (state.total / 1000).toFixed(1) + "s of painting";
      $("planOut").hidden = false;
      $("planOut").textContent = JSON.stringify(plan, null, 1).slice(0, 4000);
      if (plan.note) status(plan.note, "ok");
      else status("Ready. " + state.timeline.items.length + " strokes queued.", "ok");

      syncButtons();
      drawAt(0);
      updateScrub();
      play();
    } catch (err) {
      stop();
      // Keep the previous painting on screen when a new one fails; only a
      // successful stroke list replaces what is already there.
      if (state.plan && state.timeline) drawAt(state.time);
      if (err.message === "credits") {
        status("This needs credits. Add a little Pollen to your balance, or lower the budget in the sign-in panel." +
          (state.plan ? " Your previous painting is still here." : ""), "err");
      } else if (err.message === "expired") {
        status("Your sign-in expired. Reconnect with the button above, then paint again." +
          (state.plan ? " Your previous painting is still here." : ""), "err");
      } else {
        status((err.message || "Something went wrong.") +
          (state.plan ? " Your previous painting is still here." : ""), "err");
      }
      syncButtons();
    } finally {
      state.busy = false;
      syncButtons();
    }
  }

  function renderLayerList(plan) {
    const ol = $("layerList");
    ol.innerHTML = "";
    plan.layers.forEach((layer) => {
      const li = document.createElement("li");
      const dot = document.createElement("span");
      dot.className = "dot";
      const name = document.createElement("span");
      name.textContent = layer.name;
      const n = document.createElement("span");
      n.className = "n";
      n.textContent = "0/" + layer.strokes.length;
      li.append(dot, name, n);
      ol.appendChild(li);
    });
  }

  /* ---------- wiring ---------- */

  function wire() {
    const chips = $("chips");
    EXAMPLES.forEach((text) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.addEventListener("click", () => {
        $("prompt").value = text;
        $("prompt").focus();
      });
      chips.appendChild(b);
    });

    $("paintBtn").addEventListener("click", paint);

    $("playBtn").addEventListener("click", () => {
      if (!state.timeline) return;
      if (state.playing) stop();
      else play();
    });

    $("speedBtn").addEventListener("click", () => {
      const speeds = [1, 2, 4, 0.5];
      const i = speeds.indexOf(state.speed);
      state.speed = speeds[(i + 1) % speeds.length];
      $("speedBtn").textContent = state.speed + "×";
    });

    $("scrub").addEventListener("input", (e) => {
      if (!state.timeline) return;
      const wasPlaying = state.playing;
      if (wasPlaying) stop();
      state.time = (Number(e.target.value) / 1000) * state.total;
      lastActive = -2;
      drawAt(state.time);
      updateScrub();
      if (state.time >= state.total) $("playBtn").textContent = "Replay";
      else $("playBtn").textContent = "Play";
    });

    $("saveBtn").addEventListener("click", () => {
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "brushwork.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }, "image/png");
    });

    $("prompt").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !$("paintBtn").disabled) paint();
    });
  }

  function init() {
    wire();
    watchConnect();
    drawAt(0);
    updateScrub();
    syncButtons();
  }

  window.__app = {
    get apiKey() { return state.apiKey; },
    get plan() { return state.plan; },
    get timeline() { return state.timeline; },
    get time() { return state.time; },
    get playing() { return state.playing; },
    get speed() { return state.speed; },
    extractJSON,
    sanitize,
    buildTimeline,
    drawAt,
    paint,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
