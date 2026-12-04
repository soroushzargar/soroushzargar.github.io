/* ==========================================================================
   The home-page instrument: a live split-conformal-prediction field.

   Three Gaussian classes (A, B, C) in a 2D feature space, a softmax-of-
   distances classifier p_k(x) ∝ exp(−‖x − μ_k‖² / 2σ²), and split conformal
   calibration on n = 500 held-out points with score s = 1 − p_y(x):

       q̂   = the ⌈(n + 1)(1 − α)⌉-th smallest calibration score
       C(x) = { k : 1 − p_k(x) ≤ q̂ } = { k : p_k(x) ≥ 1 − q̂ }

   The background shows the set every location gets; the test point follows
   the pointer (or drifts on a Lissajous path when idle); the readout shows
   C(x), the three p_k and the 1 − q̂ threshold. Empirical coverage and mean
   set size come from a further 1 000 held-out points. Everything is seeded,
   so the figure is the same on every visit.
   ========================================================================== */
(function () {
  "use strict";

  var root = document.querySelector("[data-field]");
  if (!root) return;

  var stage = root.querySelector(".field-stage");
  var canvas = root.querySelector("canvas");
  var ctx = canvas.getContext("2d");
  var readout = root.querySelector(".field-readout");
  var roSet = readout.querySelector("[data-ro-set]");
  var roRows = readout.querySelectorAll(".ro-row");
  var roThr = readout.querySelector(".ro-thr");
  var roFoot = readout.querySelector("[data-ro-foot]");
  var slider = root.querySelector(".field-range");
  var outAlpha = root.querySelector("[data-alpha]");
  var outTarget = root.querySelector("[data-target]");
  var outCov = root.querySelector("[data-cov]");
  var outSize = root.querySelector("[data-size]");
  var live = root.querySelector("[data-live]");
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ── the problem ─────────────────────────────────────────────────────── */

  // The visible window keeps the space isotropic: it is one unit tall and as
  // wide as the stage's aspect ratio allows (4:3 on wide screens, square on phones).
  var XC = 2 / 3, YMAX = 1;
  var XMIN = 0, XMAX = 4 / 3, XSPAN = 4 / 3;
  var MEANS = [[0.45, 0.60], [0.88, 0.64], [0.67, 0.34]];
  var SPREAD = 0.15;                                // data
  var SIGMA = 0.15;                                 // model
  var INV2S2 = 1 / (2 * SIGMA * SIGMA);
  var NAMES = ["A", "B", "C"];
  var RGB = [[245, 165, 36], [45, 212, 191], [167, 139, 250]];
  var NEUTRAL = [232, 230, 225];
  var GROUND = [13, 18, 25];                        // .field-stage background
  var N_CAL = 500, N_TEST = 1000;
  var IDLE_MS = 2500;
  var STATIC_POINT = { x: 0.56, y: 0.47 };          // between A and C: ambiguous at the default α

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sample(rng, n) {
    var pts = [];
    for (var i = 0; i < n; i++) {
      var k = Math.floor(rng() * 3);
      var u = rng() || 1e-9, v = rng();
      var r = Math.sqrt(-2 * Math.log(u));
      pts.push({
        x: MEANS[k][0] + SPREAD * r * Math.cos(2 * Math.PI * v),
        y: MEANS[k][1] + SPREAD * r * Math.sin(2 * Math.PI * v),
        k: k
      });
    }
    return pts;
  }

  // p_k(x) for all three classes, written into out[o..o+2]; log-sum-exp for safety.
  function probs(x, y, out, o) {
    var a0 = -((x - MEANS[0][0]) * (x - MEANS[0][0]) + (y - MEANS[0][1]) * (y - MEANS[0][1])) * INV2S2;
    var a1 = -((x - MEANS[1][0]) * (x - MEANS[1][0]) + (y - MEANS[1][1]) * (y - MEANS[1][1])) * INV2S2;
    var a2 = -((x - MEANS[2][0]) * (x - MEANS[2][0]) + (y - MEANS[2][1]) * (y - MEANS[2][1])) * INV2S2;
    var m = Math.max(a0, a1, a2);
    var e0 = Math.exp(a0 - m), e1 = Math.exp(a1 - m), e2 = Math.exp(a2 - m);
    var z = e0 + e1 + e2;
    out[o] = e0 / z; out[o + 1] = e1 / z; out[o + 2] = e2 / z;
  }

  var rng = mulberry32(7);
  var cal = sample(rng, N_CAL);
  var test = sample(rng, N_TEST);

  var tmp = new Float64Array(3);
  var calScores = new Float64Array(N_CAL);
  cal.forEach(function (p, i) { probs(p.x, p.y, tmp, 0); calScores[i] = 1 - tmp[p.k]; });
  calScores.sort();

  var testP = new Float32Array(N_TEST * 3);
  var testY = new Uint8Array(N_TEST);
  test.forEach(function (p, i) { probs(p.x, p.y, testP, i * 3); testY[i] = p.k; });

  function qhatFor(alpha) {
    var k = Math.ceil((N_CAL + 1) * (1 - alpha) - 1e-9);
    return k > N_CAL ? 1 : calScores[k - 1];
  }

  function stats(thr) {
    var covered = 0, size = 0;
    for (var i = 0; i < N_TEST; i++) {
      var o = i * 3;
      var c = (testP[o] >= thr ? 1 : 0) + (testP[o + 1] >= thr ? 1 : 0) + (testP[o + 2] >= thr ? 1 : 0);
      size += c;
      if (testP[o + testY[i]] >= thr) covered++;
    }
    return { coverage: covered / N_TEST, size: size / N_TEST };
  }

  /* ── state ───────────────────────────────────────────────────────────── */

  var alpha = parseFloat(slider.value) || 0.1;
  var thr = 1 - qhatFor(alpha);

  var W = 0, H = 0, DPR = 1;           // stage size in CSS px, device pixel ratio
  var P = null;                        // p_k per CSS pixel, 3 floats each
  var base = document.createElement("canvas");
  var bctx = base.getContext("2d");

  var pos = reduced.matches ? { x: STATIC_POINT.x, y: STATIC_POINT.y } : lissajous(0);
  var target = { x: pos.x, y: pos.y };
  var ro = { x: 0, y: 0, w: 0, h: 0, placed: false, key: "" };
  var inside = false, dragging = false, lastInput = -Infinity;
  var tIdle = 0, last = 0, raf = 0, visible = true;

  function lissajous(t) {
    var w = (2 * Math.PI) / 22;
    return { x: 0.665 + 0.25 * Math.sin(2 * w * t + 0.7), y: 0.52 + 0.16 * Math.sin(3 * w * t) };
  }

  function toScreen(x, y) { return [((x - XMIN) / XSPAN) * W, (1 - y / YMAX) * H]; }
  function toWorld(px, py) { return { x: XMIN + (px / W) * XSPAN, y: (1 - py / H) * YMAX }; }
  function clampWorld(p) {
    return { x: Math.min(XMAX - 0.005, Math.max(XMIN + 0.005, p.x)), y: Math.min(YMAX - 0.005, Math.max(0.005, p.y)) };
  }

  /* ── field image ─────────────────────────────────────────────────────── */

  function computeProbs() {
    P = new Float32Array(W * H * 3);
    for (var py = 0; py < H; py++) {
      var y = (1 - (py + 0.5) / H) * YMAX;
      for (var px = 0; px < W; px++) {
        probs(XMIN + ((px + 0.5) / W) * XSPAN, y, P, (py * W + px) * 3);
      }
    }
  }

  function mix(rgb, a) {
    return [
      Math.round(GROUND[0] + (rgb[0] - GROUND[0]) * a),
      Math.round(GROUND[1] + (rgb[1] - GROUND[1]) * a),
      Math.round(GROUND[2] + (rgb[2] - GROUND[2]) * a)
    ];
  }

  function buildBase() {
    if (!W || !H) return;
    var BW = base.width, BH = base.height;
    var n = W * H;

    // set membership per CSS pixel as a 3-bit mask, and where the set changes
    var mask = new Uint8Array(n);
    for (var i = 0; i < n; i++) {
      var o = i * 3;
      mask[i] = (P[o] >= thr ? 1 : 0) | (P[o + 1] >= thr ? 2 : 0) | (P[o + 2] >= thr ? 4 : 0);
    }
    var edge = new Uint8Array(n);
    for (var py = 0; py < H; py++) {
      for (var px = 0; px < W; px++) {
        var j = py * W + px, m = mask[j];
        if ((px < W - 1 && mask[j + 1] !== m) || (py < H - 1 && mask[j + W] !== m)) edge[j] = 1;
      }
    }

    // colours per mask: [fill, stripe A, stripe B] — stripes only for ambiguous sets
    var palette = [];
    for (var mm = 0; mm < 8; mm++) {
      var members = [0, 1, 2].filter(function (k) { return mm & (1 << k); });
      if (members.length === 0) palette[mm] = { fill: GROUND };
      else if (members.length === 1) palette[mm] = { fill: mix(RGB[members[0]], 0.15) };
      else if (members.length === 2) {
        var avg = [0, 1, 2].map(function (c) { return (RGB[members[0]][c] + RGB[members[1]][c]) / 2; });
        palette[mm] = { fill: mix(avg, 0.08), stripes: [mix(RGB[members[0]], 0.62), mix(RGB[members[1]], 0.62)] };
      } else {
        palette[mm] = { fill: mix(NEUTRAL, 0.05), stripes: [mix(NEUTRAL, 0.32)] };
      }
    }
    var edgeColor = mix(NEUTRAL, 0.2);

    var img = bctx.createImageData(BW, BH);
    var d = img.data;
    var period = Math.max(6, Math.round(7 * DPR));
    var lineW = Math.max(2, Math.round(1.6 * DPR));
    var k = 0;
    for (var Y = 0; Y < BH; Y++) {
      var cy = Math.min(H - 1, Math.floor(Y / DPR));
      for (var X = 0; X < BW; X++) {
        var cx = Math.min(W - 1, Math.floor(X / DPR));
        var idx = cy * W + cx;
        var pal = palette[mask[idx]];
        var c;
        if (edge[idx]) c = edgeColor;
        else if (pal.stripes) {
          var diag = X + Y;
          if (diag % period < lineW) c = pal.stripes[Math.floor(diag / period) % pal.stripes.length];
          else c = pal.fill;
        } else c = pal.fill;
        d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
        k += 4;
      }
    }
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.putImageData(img, 0, 0);
    bctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    // axis ticks along the bottom and left edges
    bctx.strokeStyle = "rgba(232, 230, 225, 0.22)";
    bctx.lineWidth = 1;
    bctx.beginPath();
    for (var ti = Math.ceil(XMIN * 10 + 1e-6); ti / 10 < XMAX - 1e-6; ti++) {
      var sx = Math.round(toScreen(ti / 10, 0)[0]) + 0.5;
      bctx.moveTo(sx, H); bctx.lineTo(sx, H - (ti % 5 === 0 ? 8 : 4));
    }
    for (var ty = 0.1; ty < YMAX; ty += 0.1) {
      var sy = Math.round((1 - ty / YMAX) * H) + 0.5;
      bctx.moveTo(0, sy); bctx.lineTo(Math.abs(ty - 0.5) < 1e-6 ? 8 : 4, sy);
    }
    bctx.stroke();

    // calibration points
    bctx.lineWidth = 0.8;
    bctx.strokeStyle = "rgba(9, 12, 17, 0.85)";
    for (var c2 = 0; c2 < 3; c2++) {
      bctx.fillStyle = "rgb(" + RGB[c2].join(",") + ")";
      bctx.beginPath();
      for (var q = 0; q < N_CAL; q++) {
        var p = cal[q];
        if (p.k !== c2 || p.x < XMIN || p.x > XMAX || p.y < 0 || p.y > YMAX) continue;
        var s = toScreen(p.x, p.y);
        bctx.moveTo(s[0] + 1.9, s[1]);
        bctx.arc(s[0], s[1], 1.9, 0, Math.PI * 2);
      }
      bctx.fill();
      bctx.stroke();
    }

    // class centres, labelled
    bctx.font = "500 12px 'JetBrains Mono', ui-monospace, monospace";
    bctx.textBaseline = "middle";
    for (var c3 = 0; c3 < 3; c3++) {
      var mu = toScreen(MEANS[c3][0], MEANS[c3][1]);
      bctx.strokeStyle = "rgba(9, 12, 17, 0.9)";
      bctx.lineWidth = 3;
      bctx.beginPath();
      bctx.moveTo(mu[0] - 6, mu[1]); bctx.lineTo(mu[0] + 6, mu[1]);
      bctx.moveTo(mu[0], mu[1] - 6); bctx.lineTo(mu[0], mu[1] + 6);
      bctx.stroke();
      bctx.strokeStyle = "rgb(" + RGB[c3].join(",") + ")";
      bctx.lineWidth = 1.5;
      bctx.stroke();
      bctx.lineWidth = 3;
      bctx.strokeStyle = "rgba(9, 12, 17, 0.9)";
      bctx.strokeText(NAMES[c3], mu[0] + 9, mu[1] - 10);
      bctx.fillStyle = "rgb(" + RGB[c3].join(",") + ")";
      bctx.fillText(NAMES[c3], mu[0] + 9, mu[1] - 10);
    }
  }

  /* ── drawing ─────────────────────────────────────────────────────────── */

  var pt = new Float64Array(3);

  function draw() {
    if (!W || !H) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    var s = toScreen(pos.x, pos.y);
    var sx = Math.round(s[0]) + 0.5, sy = Math.round(s[1]) + 0.5;
    probs(pos.x, pos.y, pt, 0);
    var members = [0, 1, 2].filter(function (k) { return pt[k] >= thr; });

    // crosshair
    ctx.save();
    ctx.strokeStyle = "rgba(232, 230, 225, 0.2)";
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(0, sy); ctx.lineTo(sx - 14, sy);
    ctx.moveTo(sx + 14, sy); ctx.lineTo(W, sy);
    ctx.moveTo(sx, 0); ctx.lineTo(sx, sy - 14);
    ctx.moveTo(sx, sy + 14); ctx.lineTo(sx, H);
    ctx.stroke();
    ctx.restore();

    // the test point
    var ring = members.length === 1 ? "rgb(" + RGB[members[0]].join(",") + ")" : members.length === 0 ? "rgba(232, 230, 225, 0.55)" : "#e8e6e1";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(9, 12, 17, 0.75)";
    ctx.beginPath(); ctx.arc(sx, sy, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = ring;
    ctx.beginPath(); ctx.arc(sx, sy, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx - 13, sy); ctx.lineTo(sx - 10, sy);
    ctx.moveTo(sx + 10, sy); ctx.lineTo(sx + 13, sy);
    ctx.moveTo(sx, sy - 13); ctx.lineTo(sx, sy - 10);
    ctx.moveTo(sx, sy + 10); ctx.lineTo(sx, sy + 13);
    ctx.stroke();
    ctx.fillStyle = "#e8e6e1";
    ctx.beginPath(); ctx.arc(sx, sy, 2.2, 0, Math.PI * 2); ctx.fill();

    updateReadout(members, s[0], s[1]);
  }

  function updateReadout(members, sx, sy) {
    var key = members.join("") + "|" + pt[0].toFixed(2) + pt[1].toFixed(2) + pt[2].toFixed(2) + "|" + thr.toFixed(3);
    if (key !== ro.key) {
      ro.key = key;
      roSet.innerHTML = members.length
        ? "{" + members.map(function (k) { return '<span class="k' + k + '">' + NAMES[k] + "</span>"; }).join(", ") + "}"
        : '<span class="empty">∅</span>';
      for (var k = 0; k < 3; k++) {
        var row = roRows[k];
        row.classList.toggle("is-in", pt[k] >= thr);
        row.querySelector(".ro-fill").style.width = (pt[k] * 100).toFixed(1) + "%";
        row.querySelector(".ro-p").textContent = pt[k].toFixed(2);
      }
      roThr.style.left = (thr * 100).toFixed(1) + "%";
      roFoot.textContent = "1 − q̂ = " + thr.toFixed(2) + " · |C| = " + members.length;
      ro.w = readout.offsetWidth;
      ro.h = readout.offsetHeight;
    }

    var gap = 18, edgePad = 8;
    var tx = sx + gap, ty = sy + gap;
    if (tx + ro.w > W - edgePad) tx = sx - gap - ro.w;
    if (ty + ro.h > H - edgePad) ty = sy - gap - ro.h;
    tx = Math.max(edgePad, Math.min(W - ro.w - edgePad, tx));
    ty = Math.max(edgePad, Math.min(H - ro.h - edgePad, ty));

    if (!ro.placed || reduced.matches) { ro.x = tx; ro.y = ty; ro.placed = true; }
    else { ro.x += (tx - ro.x) * 0.22; ro.y += (ty - ro.y) * 0.22; }
    readout.style.transform = "translate3d(" + ro.x.toFixed(1) + "px," + ro.y.toFixed(1) + "px,0)";
    readout.classList.add("is-on");
  }

  /* ── α and the numbers under the canvas ──────────────────────────────── */

  var liveTimer = 0;

  function applyAlpha(announce) {
    alpha = Math.round(parseFloat(slider.value) * 100) / 100;
    thr = 1 - qhatFor(alpha);
    var st = stats(thr);
    var target = Math.round((1 - alpha) * 100);
    outAlpha.textContent = alpha.toFixed(2);
    outTarget.textContent = target + "%";
    outCov.textContent = (st.coverage * 100).toFixed(1) + "%";
    outSize.textContent = st.size.toFixed(2);
    var min = parseFloat(slider.min), max = parseFloat(slider.max);
    slider.style.setProperty("--fill", (((alpha - min) / (max - min)) * 100).toFixed(1) + "%");
    slider.setAttribute("aria-valuetext", "alpha " + alpha.toFixed(2) + ", target coverage " + target + " percent");

    if (announce) {
      clearTimeout(liveTimer);
      liveTimer = setTimeout(function () {
        live.textContent = "Alpha " + alpha.toFixed(2) + ": empirical coverage " + (st.coverage * 100).toFixed(1) +
          " percent, mean set size " + st.size.toFixed(2) + ".";
      }, 700);
    }
    buildBase();
    draw();
  }

  slider.addEventListener("input", function () { applyAlpha(true); });

  /* ── input ───────────────────────────────────────────────────────────── */

  function setFromEvent(e) {
    var r = stage.getBoundingClientRect();
    target = clampWorld(toWorld(e.clientX - r.left, e.clientY - r.top));
    lastInput = performance.now();
    if (reduced.matches) { pos = target; draw(); }
    wake();
  }

  stage.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") inside = true; });
  stage.addEventListener("pointerleave", function (e) {
    if (e.pointerType === "mouse") { inside = false; lastInput = performance.now(); }
  });
  stage.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse" || dragging) setFromEvent(e);
  });
  stage.addEventListener("pointerdown", function (e) {
    if (e.pointerType !== "mouse") dragging = true;
    setFromEvent(e);
  });
  function endDrag() { dragging = false; lastInput = performance.now(); }
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  // Arrow keys move the test point (Shift for bigger steps).
  var keyTimer = 0;
  stage.addEventListener("keydown", function (e) {
    var step = e.shiftKey ? 0.1 : 0.025;
    var dx = 0, dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = step;
    else if (e.key === "ArrowDown") dy = -step;
    else return;
    e.preventDefault();
    var from = dragging || inside || performance.now() - lastInput < IDLE_MS ? target : pos;
    target = clampWorld({ x: from.x + dx, y: from.y + dy });
    lastInput = performance.now() + 4000; // keyboard users get longer before the drift resumes
    if (reduced.matches) { pos = target; draw(); }
    wake();
    clearTimeout(keyTimer);
    keyTimer = setTimeout(function () {
      probs(target.x, target.y, pt, 0);
      var members = [0, 1, 2].filter(function (k) { return pt[k] >= thr; });
      live.textContent = "Test point at " + target.x.toFixed(2) + ", " + target.y.toFixed(2) + ". Prediction set " +
        (members.length ? members.map(function (k) { return NAMES[k]; }).join(", ") : "empty") + ".";
    }, 400);
  });

  /* ── loop ────────────────────────────────────────────────────────────── */

  function shouldRun() { return visible && !document.hidden && !reduced.matches && W > 0; }

  function tick(now) {
    raf = 0;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    var idle = !inside && !dragging && now - lastInput > IDLE_MS;
    var k;
    if (idle) {
      tIdle += dt;
      target = lissajous(tIdle);
      k = 1 - Math.pow(1 - 0.05, dt * 60);
    } else {
      k = 1 - Math.pow(1 - 0.35, dt * 60);
    }
    pos.x += (target.x - pos.x) * k;
    pos.y += (target.y - pos.y) * k;
    draw();
    if (shouldRun()) raf = requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (reduced.matches) return;
    if (!raf && shouldRun()) raf = requestAnimationFrame(tick);
  }

  function onReducedChange() {
    if (reduced.matches) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      pos = { x: STATIC_POINT.x, y: STATIC_POINT.y };
      target = { x: pos.x, y: pos.y };
      draw();
    } else wake();
  }
  if (reduced.addEventListener) reduced.addEventListener("change", onReducedChange);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      wake();
    }).observe(stage);
  }
  document.addEventListener("visibilitychange", wake);

  /* ── size ────────────────────────────────────────────────────────────── */

  var sizeQueued = false;
  function resize() {
    sizeQueued = false;
    var r = stage.getBoundingClientRect();
    var w = Math.max(0, Math.round(r.width)), h = Math.max(0, Math.round(r.height));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    if (w === W && h === H && dpr === DPR) return;
    W = w; H = h; DPR = dpr;
    XSPAN = YMAX * (W / H);
    XMIN = XC - XSPAN / 2;
    XMAX = XC + XSPAN / 2;
    canvas.width = base.width = Math.round(W * DPR);
    canvas.height = base.height = Math.round(H * DPR);
    computeProbs();
    buildBase();
    ro.key = "";
    draw();
    wake();
  }
  function queueResize() {
    if (sizeQueued) return;
    sizeQueued = true;
    requestAnimationFrame(resize);
  }

  if ("ResizeObserver" in window) new ResizeObserver(queueResize).observe(stage);
  else window.addEventListener("resize", queueResize);

  applyAlpha(false);
  resize();

  // the centre labels use JetBrains Mono: repaint once the face is in
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { buildBase(); draw(); });
  }
})();
