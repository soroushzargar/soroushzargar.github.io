/* ==========================================================================
   Soroush H. Zargarbashi — design 3, "Topology": site behaviour
   Scroll reveals, rendering of the data files, and the topic graph that
   links research topics, papers and posts across the site.
   Every renderer is a no-op unless its hook element is on the page.
   ========================================================================== */
(function () {
  "use strict";

  var PUBS_URL = "data/publications.json";
  var BLOGS_URL = "data/blogs.json";
  var WORDS_PER_MINUTE = 180; // technical prose reads slower; keep in sync with data/blogs.json

  /* ── topic model: the one place topics are defined ───────────────────── */

  var TOPICS = [
    { id: "cp",    name: "Conformal prediction",       tags: ["Conformal Prediction"] },
    { id: "rob",   name: "Adversarial robustness",     tags: ["Adversarial Robustness", "LLM Safety"] },
    { id: "graph", name: "Graph learning",             tags: ["Graph Neural Networks"] },
    { id: "uq",    name: "Uncertainty quantification", tags: ["Epistemic Uncertainty", "Test-Time Adaptation"] }
  ];
  var TOPIC = {};
  TOPICS.forEach(function (t) { TOPIC[t.id] = t; });

  function topicOfTag(tag) {
    for (var i = 0; i < TOPICS.length; i++) {
      if (TOPICS[i].tags.indexOf(tag) !== -1) return TOPICS[i].id;
    }
    return null;
  }

  // Topic ids for a list of tags, in TOPICS order, without repeats.
  function topicsOf(tags) {
    var found = (tags || []).map(topicOfTag);
    return TOPICS.map(function (t) { return t.id; }).filter(function (id) { return found.indexOf(id) !== -1; });
  }

  function dotsHtml(ids) {
    if (!ids.length) return "";
    var names = ids.map(function (id) { return TOPIC[id].name; }).join(", ");
    return (
      '<span class="dots"><span class="sr-only">Topics: ' + esc(names) + "</span>" +
        ids.map(function (id) {
          return '<i class="dot" data-t="' + id + '" title="' + esc(TOPIC[id].name) + '" aria-hidden="true"></i>';
        }).join("") +
      "</span>"
    );
  }

  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

  /* ── helpers ─────────────────────────────────────────────────────────── */

  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function getJSON(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error(url + " → " + res.status);
      return res.json();
    });
  }

  function truncate(text, max) {
    var clean = String(text || "").trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, clean.lastIndexOf(" ", max)).trim() + "…";
  }

  function postHref(post) { return "blog-post.html?slug=" + encodeURIComponent(post.slug); }
  function pubHref(pub) { return "pub.html?id=" + encodeURIComponent(pub.id); }

  function venueBadge(pub) {
    var venue = pub.tags && pub.tags[0] ? pub.tags[0] : pub.venueTag;
    return venue ? '<span class="venue-badge">' + esc(venue) + "</span>" : "";
  }

  function renderKeywords(tags) { return esc((tags || []).slice(1).join(" · ")); }

  function postMetaLine(post) {
    var parts = [post.dateDisplay || post.date];
    if (post.readingMinutes) parts.push(post.readingMinutes + " min read");
    return parts.filter(Boolean).map(esc).join(" · ");
  }

  function sortPosts(data) {
    return (data.posts || []).slice().sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
  }

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ── header height (sticky offsets) ──────────────────────────────────── */

  function trackHeader() {
    var header = $(".site-header");
    if (!header) return;
    var set = function () {
      document.documentElement.style.setProperty("--header-h", header.offsetHeight + "px");
    };
    set();
    window.addEventListener("resize", set);
  }

  /* ── scroll reveals ──────────────────────────────────────────────────── */

  function initReveals() {
    var targets = $$(".reveal");
    if (!targets.length) return;
    if (!("IntersectionObserver" in window)) {
      targets.forEach(function (el) { el.classList.add("is-in"); });
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -40px 0px" });
    targets.forEach(function (el) { observer.observe(el); });
  }

  /* ══════════════════════════════════════════════════════════════════════
     The graph: topics, papers and posts
     ══════════════════════════════════════════════════════════════════════ */

  function buildModel(pubs, posts) {
    var nodes = [];
    var edges = [];
    var byId = {};

    function add(node) { nodes.push(node); byId[node.id] = node; return node; }

    TOPICS.forEach(function (t) {
      add({ id: "t:" + t.id, kind: "topic", topic: t.id, topics: [t.id], label: t.name, papers: 0, posts: 0 });
    });
    pubs.forEach(function (pub) {
      var ids = topicsOf(pub.tags);
      add({ id: "p:" + pub.id, kind: "paper", pub: pub, topics: ids, selected: !!pub.selected });
      ids.forEach(function (tid) {
        byId["t:" + tid].papers++;
        edges.push({ a: "p:" + pub.id, b: "t:" + tid, topic: tid, kind: "topic" });
      });
    });
    posts.forEach(function (post) {
      var ids = topicsOf(post.tags);
      add({ id: "s:" + post.slug, kind: "post", post: post, topics: ids });
      ids.forEach(function (tid) {
        byId["t:" + tid].posts++;
        edges.push({ a: "s:" + post.slug, b: "t:" + tid, topic: tid, kind: "topic" });
      });
      pubs.forEach(function (pub) {
        if (pub.postSlug === post.slug) edges.push({ a: "s:" + post.slug, b: "p:" + pub.id, topic: null, kind: "writeup" });
      });
    });

    var neighbours = {};
    nodes.forEach(function (n) { neighbours[n.id] = []; n.degree = 0; });
    edges.forEach(function (e) {
      neighbours[e.a].push(e.b);
      neighbours[e.b].push(e.a);
      byId[e.a].degree++;
      byId[e.b].degree++;
    });
    nodes.forEach(function (n) { n.loose = n.kind !== "topic" && n.degree === 0; });

    return { nodes: nodes, edges: edges, byId: byId, neighbours: neighbours };
  }

  // Seeded PRNG (mulberry32) so the layout is identical on every visit.
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Topic hubs are pinned to fixed anchors so the picture reads the same on
  // every visit: conformal prediction in the middle (every one of its papers is
  // shared), the other three around it. Papers and posts settle between the
  // topics they belong to; unconnected nodes drift to one corner.
  var ANCHORS = {
    cp:    { x: 0,    y: 0 },
    uq:    { x: -185, y: 10 },
    rob:   { x: 185,  y: -10 },
    graph: { x: 55,   y: 180 }
  };
  var LOOSE_CORNER = { x: -175, y: 170 };

  // A small, deterministic force layout in the spirit of d3-force:
  // many-body repulsion, link springs and a gentle pull to the centre.
  function layout(model) {
    var nodes = model.nodes;
    var random = rng(20261204);
    var ITER = 420;
    var golden = Math.PI * (3 - Math.sqrt(5));

    nodes.forEach(function (n, i) {
      if (n.kind === "topic") {
        n.x = n.fx = ANCHORS[n.topic].x;
        n.y = n.fy = ANCHORS[n.topic].y;
      } else if (n.loose) {
        n.x = LOOSE_CORNER.x + (random() - 0.5) * 30;
        n.y = LOOSE_CORNER.y + (random() - 0.5) * 30;
      } else {
        // start at the mean of the node's topics, jittered on a phyllotaxis
        var sx = 0, sy = 0;
        n.topics.forEach(function (t) { sx += ANCHORS[t].x; sy += ANCHORS[t].y; });
        var r = 8 * Math.sqrt(0.5 + i), a = i * golden;
        n.x = sx / n.topics.length + r * Math.cos(a) + (random() - 0.5) * 4;
        n.y = sy / n.topics.length + r * Math.sin(a) + (random() - 0.5) * 4;
      }
      n.vx = 0; n.vy = 0;
      n.charge = n.kind === "topic" ? -700 : -110;
    });

    var links = model.edges.map(function (e) {
      var a = model.byId[e.a], b = model.byId[e.b];
      return {
        a: a, b: b,
        dist: e.kind === "writeup" ? 30 : 84,
        strength: e.kind === "writeup" ? 1 : 0.55,
        bias: a.degree / (a.degree + b.degree || 1)
      };
    });

    var alpha = 1, alphaMin = 0.001;
    var alphaDecay = 1 - Math.pow(alphaMin, 1 / ITER);
    var velocityDecay = 0.42;

    for (var it = 0; it < ITER; it++) {
      alpha += (0 - alpha) * alphaDecay;

      links.forEach(function (l) {
        var x = l.b.x + l.b.vx - l.a.x - l.a.vx;
        var y = l.b.y + l.b.vy - l.a.y - l.a.vy;
        var d = Math.sqrt(x * x + y * y) || 1e-6;
        var k = (d - l.dist) / d * alpha * l.strength;
        x *= k; y *= k;
        l.b.vx -= x * (1 - l.bias); l.b.vy -= y * (1 - l.bias);
        l.a.vx += x * l.bias;       l.a.vy += y * l.bias;
      });

      for (var i = 0; i < nodes.length; i++) {
        var ni = nodes[i];
        for (var j = 0; j < nodes.length; j++) {
          if (i === j) continue;
          var nj = nodes[j];
          var dx = nj.x - ni.x, dy = nj.y - ni.y;
          var l2 = dx * dx + dy * dy;
          if (l2 < 1) { dx = (random() - 0.5) * 1e-3; dy = (random() - 0.5) * 1e-3; l2 = 1; }
          var w = nj.charge * alpha / l2;
          ni.vx += dx * w; ni.vy += dy * w;
        }
      }

      nodes.forEach(function (n) {
        var tx = n.loose ? LOOSE_CORNER.x : 0, ty = n.loose ? LOOSE_CORNER.y : 0;
        var s = n.loose ? 0.2 : 0.02;
        n.vx += (tx - n.x) * s * alpha; n.vy += (ty - n.y) * s * alpha;
      });

      nodes.forEach(function (n) {
        if (n.fx != null) { n.x = n.fx; n.y = n.fy; n.vx = n.vy = 0; return; }
        n.vx *= 1 - velocityDecay; n.vy *= 1 - velocityDecay;
        n.x += n.vx; n.y += n.vy;
      });
    }
    return model;
  }

  function nodeRadius(n, k) {
    if (n.kind === "topic") return (12 + 1.9 * Math.sqrt(n.papers + n.posts)) * k;
    if (n.kind === "paper") return (n.selected ? 7.5 : 5.5) * k;
    return 5.5 * k; // post: half the square's side
  }

  // Split a topic label into two lines for the graph.
  function labelLines(text) {
    var i = text.indexOf(" ");
    return i === -1 ? [text] : [text.slice(0, i), text.slice(i + 1)];
  }

  // Put each topic label on the side of its node with the fewest other nodes
  // and labels in the way, keeping it inside the box.
  // Real widths of the label lines, measured in a throwaway SVG.
  function measureLabels(host, nodes) {
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute;visibility:hidden;width:0;height:0;overflow:hidden";
    host.appendChild(svg);
    var widths = {};
    nodes.forEach(function (n) {
      if (n.kind !== "topic") return;
      widths[n.id] = labelLines(n.label).map(function (line) {
        var t = document.createElementNS(NS, "text");
        t.setAttribute("class", "g-label");
        t.textContent = line;
        svg.appendChild(t);
        var w = t.getComputedTextLength ? t.getComputedTextLength() : line.length * 8;
        return w || line.length * 8;
      });
    });
    host.removeChild(svg);
    return widths;
  }

  function placeLabels(nodes, k, W, H, widths) {
    var lh = 13 * k, gap = 8 * k;
    var placed = [];
    var others = nodes.filter(function (n) { return n.kind !== "topic"; });
    return nodes.filter(function (n) { return n.kind === "topic"; }).map(function (n) {
      var lines = labelLines(n.label);
      var w = Math.max.apply(null, widths[n.id]) + 4;
      var h = lines.length * lh;
      var cands = [
        { side: "below", anchor: "middle", box: [n.px - w / 2, n.py + n.r + gap, w, h] },
        { side: "above", anchor: "middle", box: [n.px - w / 2, n.py - n.r - gap - h, w, h] },
        { side: "right", anchor: "start",  box: [n.px + n.r + gap, n.py - h / 2, w, h] },
        { side: "left",  anchor: "end",    box: [n.px - n.r - gap - w, n.py - h / 2, w, h] }
      ];
      cands.forEach(function (c, i) {
        var b = c.box, score = i * 0.01;
        if (b[0] < 2 || b[1] < 2 || b[0] + b[2] > W - 2 || b[1] + b[3] > H - 2) score += 100;
        others.concat(nodes.filter(function (m) { return m.kind === "topic" && m !== n; })).forEach(function (m) {
          var rr = m.r + 3;
          var cx = Math.max(b[0], Math.min(m.px, b[0] + b[2])), cy = Math.max(b[1], Math.min(m.py, b[1] + b[3]));
          if ((cx - m.px) * (cx - m.px) + (cy - m.py) * (cy - m.py) < rr * rr) score += m.kind === "topic" ? 10 : 3;
        });
        placed.forEach(function (p) {
          var a = p.box;
          if (b[0] < a[0] + a[2] && a[0] < b[0] + b[2] && b[1] < a[1] + a[3] && a[1] < b[1] + b[3]) score += 20;
        });
        c.score = score;
      });
      var best = cands.sort(function (a, b) { return a.score - b.score; })[0];
      placed.push(best);
      var x = best.anchor === "middle" ? n.px : best.anchor === "start" ? best.box[0] : best.box[0] + w;
      var y = best.box[1] + lh * 0.8;
      return { node: n, lines: lines, x: x, y: y, lh: lh, anchor: best.anchor };
    });
  }

  function renderGraph(host, model, controller) {
    var W = Math.max(280, Math.round(host.clientWidth));
    var k = W < 480 ? 0.9 : 1;
    var nodes = model.nodes;
    var widths = measureLabels(host, nodes);

    // Narrow screens get the layout turned a quarter-turn, so its long axis
    // runs down the page instead of across it.
    var portrait = W < 600;
    nodes.forEach(function (n) {
      n.gx = portrait ? n.y : n.x;
      n.gy = portrait ? n.x : n.y;
    });

    // fit the layout to the width, then size the height to the content,
    // leaving room for the topic labels
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    nodes.forEach(function (n) {
      minX = Math.min(minX, n.gx); maxX = Math.max(maxX, n.gx);
      minY = Math.min(minY, n.gy); maxY = Math.max(maxY, n.gy);
    });
    var padX = (portrait ? 64 : 72) * k, padTop = 46 * k, padBottom = 46 * k;
    var spanX = (maxX - minX) || 1, spanY = (maxY - minY) || 1;
    var s = (W - 2 * padX) / spanX;
    var H = spanY * s + padTop + padBottom;
    var Hmax = portrait ? Math.min(720, Math.max(420, W * 1.15)) : Math.min(680, Math.max(380, W * 1.1));
    if (H > Hmax) { H = Hmax; s = (H - padTop - padBottom) / spanY; }
    H = Math.round(Math.max(H, 320));
    var offX = (W - spanX * s) / 2, offY = padTop + ((H - padTop - padBottom) - spanY * s) / 2;
    nodes.forEach(function (n) {
      n.px = offX + (n.gx - minX) * s;
      n.py = offY + (n.gy - minY) * s;
      n.r = nodeRadius(n, k);
    });

    var byId = model.byId;
    var edgeSvg = model.edges.map(function (e, i) {
      var a = byId[e.a], b = byId[e.b];
      return '<line class="g-edge' + (e.kind === "writeup" ? " is-writeup" : "") + '"' +
        (e.topic ? ' data-t="' + e.topic + '"' : "") +
        ' data-e="' + i + '" x1="' + a.px.toFixed(1) + '" y1="' + a.py.toFixed(1) +
        '" x2="' + b.px.toFixed(1) + '" y2="' + b.py.toFixed(1) + '" />';
    }).join("");

    var order = { post: 0, paper: 1, topic: 2 };
    var nodeSvg = nodes.slice().sort(function (a, b) { return order[a.kind] - order[b.kind]; }).map(function (n) {
      var cx = n.px.toFixed(1), cy = n.py.toFixed(1);
      var cls = "g-node g-" + n.kind + (n.selected ? " is-selected" : "") + (n.loose ? " is-loose" : "");
      if (n.kind === "topic") {
        return '<g class="' + cls + '" data-id="' + n.id + '" data-t="' + n.topic + '" tabindex="0" role="button" aria-pressed="false"' +
          ' aria-label="' + esc(n.label + ": " + plural(n.papers, "paper") + (n.posts ? ", " + plural(n.posts, "post") : "")) + '">' +
          '<rect class="g-ring" x="' + (n.px - n.r - 5).toFixed(1) + '" y="' + (n.py - n.r - 5).toFixed(1) + '" width="' + (2 * n.r + 10).toFixed(1) + '" height="' + (2 * n.r + 10).toFixed(1) + '" />' +
          '<rect class="g-shape" x="' + (n.px - n.r).toFixed(1) + '" y="' + (n.py - n.r).toFixed(1) + '" width="' + (2 * n.r).toFixed(1) + '" height="' + (2 * n.r).toFixed(1) + '" /></g>';
      }
      var href = n.kind === "paper" ? pubHref(n.pub) : postHref(n.post);
      var title = n.kind === "paper" ? n.pub.title : n.post.title;
      var meta = n.kind === "paper" ? n.pub.venueTag : (n.post.category ? n.post.category + " · " : "") + (n.post.dateDisplay || n.post.date);
      var d = n.r * 1.3;
      var shape = n.kind === "paper"
        ? '<circle class="g-shape" cx="' + cx + '" cy="' + cy + '" r="' + n.r.toFixed(1) + '" />'
        : '<path class="g-shape" d="M' + cx + " " + (n.py - d).toFixed(1) + "L" + (n.px + d).toFixed(1) + " " + cy + "L" + cx + " " + (n.py + d).toFixed(1) + "L" + (n.px - d).toFixed(1) + " " + cy + 'Z" />';
      return '<a class="' + cls + '" data-id="' + n.id + '" href="' + href + '" aria-label="' + esc(title + " — " + meta) + '">' +
        '<circle class="g-ring" cx="' + cx + '" cy="' + cy + '" r="' + (n.r + 5).toFixed(1) + '" />' + shape + "</a>";
    }).join("");

    var labelSvg = placeLabels(nodes, k, W, H, widths).map(function (L) {
      return '<text class="g-label" data-id="' + L.node.id + '" x="' + L.x.toFixed(1) + '" y="' + L.y.toFixed(1) + '" text-anchor="' + L.anchor + '" aria-hidden="true">' +
        L.lines.map(function (line, i) {
          return '<tspan x="' + L.x.toFixed(1) + '" dy="' + (i ? L.lh : 0).toFixed(1) + '">' + esc(line) + "</tspan>";
        }).join("") + "</text>";
    }).join("");

    var papers = nodes.filter(function (n) { return n.kind === "paper"; }).length;
    var posts = nodes.filter(function (n) { return n.kind === "post"; }).length;

    host.innerHTML =
      '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="group" ' +
        'aria-label="Graph of ' + TOPICS.length + " research topics, " + plural(papers, "paper") + " and " + plural(posts, "post") + '. Topic nodes toggle a highlight; paper and post nodes open their page.">' +
        '<g class="g-edges">' + edgeSvg + "</g>" +
        '<g class="g-nodes">' + nodeSvg + "</g>" +
        '<g class="g-labels">' + labelSvg + "</g>" +
      "</svg>" +
      '<div class="graph-tip" role="presentation" aria-hidden="true"><strong></strong><span></span></div>';

    // wire the nodes
    var tip = $(".graph-tip", host);
    function showTip(n) {
      if (n.kind === "topic") { hideTip(); return; }
      $("strong", tip).textContent = n.kind === "paper" ? n.pub.title : n.post.title;
      $("span", tip).textContent = n.kind === "paper"
        ? n.pub.venueTag
        : [n.post.category, n.post.dateDisplay || n.post.date].filter(Boolean).join(" · ");
      tip.style.left = "0px"; tip.style.top = "0px";
      tip.classList.add("is-on");
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var left = n.px + 14;
      if (left + tw > W - 4) left = n.px - 14 - tw;
      var top = n.py - th - 12;
      if (top < 4) top = n.py + 14;
      tip.style.left = Math.max(4, left) + "px";
      tip.style.top = top + "px";
    }
    function hideTip() { tip.classList.remove("is-on"); }

    $$(".g-node", host).forEach(function (el) {
      var n = byId[el.getAttribute("data-id")];
      el.addEventListener("pointerenter", function (e) {
        if (e.pointerType === "touch") return;
        if (n.kind === "topic") controller.hover({ mode: "topic", topics: [n.topic] });
        else controller.hover({ mode: "node", id: n.id });
        showTip(n);
      });
      el.addEventListener("pointerleave", function (e) {
        if (e.pointerType === "touch") return;
        controller.hover(null);
        hideTip();
      });
      el.addEventListener("focus", function () {
        if (n.kind === "topic") controller.hover({ mode: "topic", topics: [n.topic] });
        else controller.hover({ mode: "node", id: n.id });
        showTip(n);
      });
      el.addEventListener("blur", function () { controller.hover(null); hideTip(); });
      if (n.kind === "topic") {
        el.addEventListener("click", function () { controller.togglePin(n.topic); });
        el.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); controller.togglePin(n.topic); }
        });
      }
    });

    controller.refresh();
  }

  /* ── highlight controller: one state, every view follows ─────────────── */

  function makeController(model) {
    var pinned = null;   // a topic id
    var hovered = null;  // { mode: "topic", topics: [...] } | { mode: "node", id }

    function litSets(state) {
      var nodes = {}, edges = {}, topics = {}, pubs = {};
      if (!state) return null;
      if (state.mode === "topic") {
        state.topics.forEach(function (t) { topics[t] = true; nodes["t:" + t] = true; });
        model.nodes.forEach(function (n) {
          if (n.topics.some(function (t) { return topics[t]; })) nodes[n.id] = true;
        });
        model.edges.forEach(function (e, i) {
          if ((e.topic && topics[e.topic]) || (!e.topic && nodes[e.a] && nodes[e.b])) edges[i] = true;
        });
      } else {
        var id = state.id;
        var n = model.byId[id];
        nodes[id] = true;
        model.neighbours[id].forEach(function (m) { nodes[m] = true; });
        model.edges.forEach(function (e, i) { if (e.a === id || e.b === id) edges[i] = true; });
        (n ? n.topics : []).forEach(function (t) { topics[t] = true; });
        if (n && n.kind === "post") {
          model.neighbours[id].forEach(function (m) { if (m.indexOf("p:") === 0) pubs[m.slice(2)] = true; });
        }
      }
      Object.keys(nodes).forEach(function (nid) { if (nid.indexOf("p:") === 0) pubs[nid.slice(2)] = true; });
      return { nodes: nodes, edges: edges, topics: topics, pubs: pubs, mode: state.mode, id: state.id };
    }

    function refresh() {
      var state = hovered || (pinned ? { mode: "topic", topics: [pinned] } : null);
      var lit = litSets(state);
      var on = !!lit;

      // topic blocks
      var topicsBox = $("[data-topics-list]");
      if (topicsBox) {
        topicsBox.classList.toggle("has-focus", on);
        $$(".topic", topicsBox).forEach(function (el) {
          var t = el.getAttribute("data-t");
          el.classList.toggle("is-lit", on && !!lit.topics[t]);
          el.classList.toggle("is-pinned", pinned === t);
          var btn = $(".topic-toggle", el);
          if (btn) btn.setAttribute("aria-pressed", String(pinned === t));
        });
      }

      // graph
      var graph = $("[data-graph]");
      if (graph) {
        graph.classList.toggle("has-focus", on);
        $$(".g-node", graph).forEach(function (el) {
          var id = el.getAttribute("data-id");
          el.classList.toggle("is-lit", on && !!lit.nodes[id]);
          if (el.classList.contains("g-topic")) el.setAttribute("aria-pressed", String(pinned === el.getAttribute("data-t")));
        });
        $$(".g-label", graph).forEach(function (el) {
          el.classList.toggle("is-lit", on && !!lit.nodes[el.getAttribute("data-id")]);
        });
        $$(".g-edge", graph).forEach(function (el) {
          el.classList.toggle("is-lit", on && !!lit.edges[el.getAttribute("data-e")]);
        });
      }

      // selected-work rows
      var work = $("[data-selected-work]");
      if (work) {
        work.classList.toggle("has-focus", on);
        $$(".work-row", work).forEach(function (el) {
          var rowLit = false;
          if (on) {
            if (lit.mode === "node") rowLit = !!lit.pubs[el.getAttribute("data-id")];
            else rowLit = (el.getAttribute("data-topics") || "").split(" ").some(function (t) { return lit.topics[t]; });
          }
          el.classList.toggle("is-lit", rowLit);
        });
      }
    }

    return {
      hover: function (state) { hovered = state; refresh(); },
      togglePin: function (topic) { pinned = pinned === topic ? null : topic; hovered = null; refresh(); },
      refresh: refresh
    };
  }

  /* ── home: research topics, graph, selected work ─────────────────────── */

  function initTopicBlocks(controller) {
    $$("[data-topics-list] .topic").forEach(function (el) {
      var t = el.getAttribute("data-t");
      var btn = $(".topic-toggle", el);
      el.addEventListener("pointerenter", function (e) {
        if (e.pointerType === "touch") return;
        controller.hover({ mode: "topic", topics: [t] });
      });
      el.addEventListener("pointerleave", function (e) {
        if (e.pointerType === "touch") return;
        controller.hover(null);
      });
      el.addEventListener("click", function (e) {
        if (e.target.closest("a")) return;
        controller.togglePin(t);
      });
      if (btn) {
        btn.addEventListener("focus", function () { controller.hover({ mode: "topic", topics: [t] }); });
        btn.addEventListener("blur", function () { controller.hover(null); });
        btn.addEventListener("click", function (e) { e.stopPropagation(); controller.togglePin(t); });
      }
    });
  }

  function fillTopicCounts(model) {
    TOPICS.forEach(function (t) {
      var n = model.byId["t:" + t.id];
      var el = $('[data-topic-count="' + t.id + '"]');
      if (el) el.textContent = plural(n.papers, "paper") + (n.posts ? " · " + plural(n.posts, "post") : "");
    });
    var meta = $("[data-research-meta]");
    if (meta) {
      var papers = model.nodes.filter(function (n) { return n.kind === "paper"; }).length;
      var posts = model.nodes.filter(function (n) { return n.kind === "post"; }).length;
      meta.textContent = TOPICS.length + " topics · " + plural(papers, "paper") + " · " + plural(posts, "post");
    }
  }

  function renderSelectedWork(host, pubs) {
    var selected = pubs.filter(function (p) { return p.selected; });
    host.innerHTML = selected.map(function (pub, i) {
      var ids = topicsOf(pub.tags);
      return (
        '<a class="work-row" href="' + pubHref(pub) + '" data-id="' + esc(pub.id) + '" data-topics="' + ids.join(" ") + '">' +
          '<span class="work-num">' + String(i + 1).padStart(2, "0") + "</span>" +
          '<span class="work-title">' + esc(pub.title) + "</span>" +
          '<span class="work-venue">' + esc(pub.venueTag) + "</span>" +
          dotsHtml(ids) +
          '<span class="work-arrow" aria-hidden="true">→</span>' +
        "</a>"
      );
    }).join("");

    var meta = $("[data-work-meta]");
    if (meta) meta.textContent = selected.length + " of " + plural(pubs.length, "paper");
  }

  function initWorkRows(controller) {
    $$("[data-selected-work] .work-row").forEach(function (el) {
      var state = { mode: "node", id: "p:" + el.getAttribute("data-id") };
      el.addEventListener("pointerenter", function (e) { if (e.pointerType !== "touch") controller.hover(state); });
      el.addEventListener("pointerleave", function (e) { if (e.pointerType !== "touch") controller.hover(null); });
      el.addEventListener("focus", function () { controller.hover(state); });
      el.addEventListener("blur", function () { controller.hover(null); });
    });
  }

  function initHome(pubs, posts) {
    var graphHost = $("[data-graph]");
    var work = $("[data-selected-work]");
    var latest = $("[data-latest-post]");

    if (work) renderSelectedWork(work, pubs);
    if (latest) renderLatestPost(latest, posts);
    if (!graphHost && !work) return;

    var model = layout(buildModel(pubs, posts));
    var controller = makeController(model);
    fillTopicCounts(model);
    initTopicBlocks(controller);
    initWorkRows(controller);

    if (graphHost) {
      // label widths are measured, so draw once the fonts are in
      var fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      fontsReady.then(function () { renderGraph(graphHost, model, controller); });
      var lastW = graphHost.clientWidth;
      var timer = null;
      window.addEventListener("resize", function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          if (Math.abs(graphHost.clientWidth - lastW) < 2) return;
          lastW = graphHost.clientWidth;
          renderGraph(graphHost, model, controller);
        }, 120);
      });
    }
  }

  /* ── publications page: filterable, year-grouped ─────────────────────── */

  function renderPublicationList(host, pubs) {
    var years = pubs.map(function (p) { return p.year; })
      .filter(function (y, i, all) { return all.indexOf(y) === i; })
      .sort(function (a, b) { return b - a; });

    host.innerHTML = years.map(function (year) {
      var items = pubs.filter(function (p) { return p.year === year; }).map(function (pub) {
        var ids = topicsOf(pub.tags);
        var writeUp = pub.postSlug
          ? '<a href="blog-post.html?slug=' + encodeURIComponent(pub.postSlug) + '">Read the write-up →</a>'
          : "";
        var links = [
          pub.links && pub.links.paper ? '<a href="' + esc(pub.links.paper) + '" target="_blank" rel="noopener">Paper ↗</a>' : "",
          pub.links && pub.links.poster ? '<a href="' + esc(pub.links.poster) + '" target="_blank" rel="noopener">Poster ↗</a>' : "",
          pub.links && pub.links.talk ? '<a href="' + esc(pub.links.talk) + '" target="_blank" rel="noopener">Talk ↗</a>' : "",
          '<a href="' + pubHref(pub) + '">Abstract →</a>',
          writeUp
        ].filter(Boolean).join("");

        return (
          '<article class="pub-item" data-topics="' + ids.join(" ") + '">' +
            '<div class="pub-heading">' +
              '<a href="' + pubHref(pub) + '"><h3 class="pub-title">' + esc(pub.title) + "</h3></a>" +
              venueBadge(pub) +
            "</div>" +
            '<p class="pub-authors">' + pub.authorsHtml + "</p>" +
            '<p class="pub-abstract">' + esc(truncate(pub.abstract, 320)) + "</p>" +
            '<div class="pub-meta">' + dotsHtml(ids) + "<span>" + renderKeywords(pub.tags) + "</span></div>" +
            '<div class="pub-links">' + links + "</div>" +
          "</article>"
        );
      }).join("");

      return (
        '<section class="pub-group sec" aria-labelledby="year-' + esc(year) + '">' +
          '<div class="sec-inner grid">' +
            '<h2 class="pub-year" id="year-' + esc(year) + '">' + esc(year) + "</h2>" +
            '<div class="pub-entries">' + items + "</div>" +
          "</div>" +
        "</section>"
      );
    }).join("") +
    '<div class="sec" data-pubs-empty hidden><div class="grid"><p class="pubs-empty">No publications on this topic.</p></div></div>';

    initFilter(host, pubs);
  }

  function initFilter(host, pubs) {
    var bar = $("[data-filter-bar]");
    if (!bar) return;

    var counts = {};
    TOPICS.forEach(function (t) {
      counts[t.id] = pubs.filter(function (p) { return topicsOf(p.tags).indexOf(t.id) !== -1; }).length;
    });

    bar.innerHTML =
      '<div class="filter-inner">' +
        '<div class="filter-row" role="group" aria-label="Filter publications by topic">' +
          '<span class="filter-label" aria-hidden="true">Topic</span>' +
          '<button type="button" class="chip" data-filter="" aria-pressed="true">All <span class="chip-count">' + pubs.length + "</span></button>" +
          TOPICS.map(function (t) {
            return '<button type="button" class="chip" data-filter="' + t.id + '" aria-pressed="false">' +
              '<span class="topic-mark" data-t="' + t.id + '" aria-hidden="true"></span>' + esc(t.name) +
              ' <span class="chip-count">' + counts[t.id] + "</span></button>";
          }).join("") +
        "</div>" +
        '<p class="filter-status" aria-live="polite" data-filter-status></p>' +
      "</div>";
    bar.hidden = false;
    var setFilterH = function () {
      document.documentElement.style.setProperty("--filter-h", bar.offsetHeight + "px");
    };
    setFilterH();
    window.addEventListener("resize", setFilterH);

    var status = $("[data-filter-status]", bar);
    var empty = $("[data-pubs-empty]", host);

    function apply(topic, write) {
      if (topic && !TOPIC[topic]) topic = "";
      $$(".chip", bar).forEach(function (chip) {
        chip.setAttribute("aria-pressed", String(chip.getAttribute("data-filter") === topic));
      });
      var shown = 0;
      $$(".pub-item", host).forEach(function (item) {
        var match = !topic || (item.getAttribute("data-topics") || "").split(" ").indexOf(topic) !== -1;
        item.hidden = !match;
        if (match) shown++;
      });
      $$(".pub-group", host).forEach(function (group) {
        group.hidden = !$$(".pub-item", group).some(function (item) { return !item.hidden; });
      });
      if (empty) empty.hidden = shown !== 0;
      status.textContent = topic
        ? shown + " of " + plural(pubs.length, "publication") + " · " + TOPIC[topic].name
        : plural(pubs.length, "publication") + " · all topics";

      if (write) {
        var url = location.pathname + (topic ? "?topic=" + topic : "") + location.hash;
        history.replaceState(null, "", url);
      }
    }

    bar.addEventListener("click", function (e) {
      var chip = e.target.closest(".chip");
      if (!chip) return;
      var topic = chip.getAttribute("data-filter");
      apply(topic, true);
      var list = $("[data-publication-list]");
      if (list && list.getBoundingClientRect().top < 0) {
        window.scrollTo({ top: window.scrollY + list.getBoundingClientRect().top - bar.offsetHeight - 40, behavior: reduceMotion ? "auto" : "smooth" });
      }
    });

    apply(new URLSearchParams(location.search).get("topic") || "", false);
  }

  /* ── publication detail ──────────────────────────────────────────────── */

  function renderPublicationDetail(host, pubs) {
    var id = new URLSearchParams(location.search).get("id");
    var pub = pubs.filter(function (p) { return p.id === id; })[0];

    if (!pub) {
      host.innerHTML =
        '<div class="detail-top"><h1 class="detail-title">Publication not found.</h1>' +
        '<p class="page-intro mt-24">It may have moved — see the <a class="link-accent" href="publications.html">full list</a>.</p></div>';
      return;
    }

    document.title = pub.title + " — Soroush H. Zargarbashi";

    var resource = function (url, label) {
      return url
        ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + label + " ↗</a>"
        : '<span class="is-disabled">' + label + "</span>";
    };
    var links = pub.links || {};

    var chips = (pub.tags || []).slice(1).map(function (tag) {
      var t = topicOfTag(tag);
      return t
        ? '<a class="topic-chip" href="publications.html?topic=' + t + '" title="All ' + esc(TOPIC[t].name.toLowerCase()) + ' papers">' +
            '<span class="topic-mark" data-t="' + t + '" aria-hidden="true"></span>' + esc(tag) + "</a>"
        : '<span class="topic-chip is-plain">' + esc(tag) + "</span>";
    }).join("");

    host.innerHTML =
      '<div class="detail-top">' +
        '<div class="detail-heading">' +
          venueBadge(pub) +
          '<h1 class="detail-title">' + esc(pub.title) + "</h1>" +
        "</div>" +
        '<p class="detail-authors">' + pub.authorsHtml + "</p>" +
        '<p class="detail-venue">' + pub.venue + "</p>" +
        '<div class="resource-links">' +
          resource(links.paper, "Paper") +
          resource(links.poster, "Poster") +
          resource(links.talk, "Talk") +
          (pub.postSlug ? '<a href="blog-post.html?slug=' + encodeURIComponent(pub.postSlug) + '">Write-up →</a>' : "") +
        "</div>" +
      "</div>" +
      '<section class="detail-sec grid" aria-labelledby="abstract-label">' +
        '<h2 class="sec-label" id="abstract-label">Abstract</h2>' +
        '<div class="prose detail-text" id="pub-abstract"><p>' + esc(pub.abstract) + "</p></div>" +
      "</section>" +
      '<section class="detail-sec grid" aria-labelledby="topics-label">' +
        '<h2 class="sec-label" id="topics-label">Topics</h2>' +
        '<div class="detail-text"><div class="chips">' + chips + "</div></div>" +
      "</section>";

    typesetMath($("#pub-abstract"));
  }

  /* ── writing ─────────────────────────────────────────────────────────── */

  function renderLatestPost(host, posts) {
    var post = posts[0];
    if (!post) { host.innerHTML = ""; return; }
    var ids = topicsOf(post.tags);

    host.innerHTML =
      '<a class="teaser" href="' + postHref(post) + '">' +
        '<div class="teaser-meta"><span class="mono-label">' + postMetaLine(post) + "</span>" + dotsHtml(ids) + "</div>" +
        '<h3 class="teaser-title">' + esc(post.title) + "</h3>" +
        '<p class="teaser-dek">' + esc(post.description) + "</p>" +
        '<span class="teaser-cta link-arrow">Read the post <span class="arr" aria-hidden="true">→</span></span>' +
      "</a>";
  }

  function renderPostList(host, posts) {
    if (!posts.length) {
      host.innerHTML = '<p class="page-intro">No posts yet.</p>';
      return;
    }
    host.innerHTML = posts.map(function (post) {
      return (
        '<a class="post-row" href="' + postHref(post) + '">' +
          '<div class="post-row-date">' +
            (post.category ? '<span class="post-row-kind">' + esc(post.category) + "</span>" : "") +
            '<span class="post-row-when">' + postMetaLine(post) + "</span>" +
          "</div>" +
          '<div class="post-row-main">' +
            '<h2 class="post-row-title">' + esc(post.title) + "</h2>" +
            '<p class="post-row-dek">' + esc(post.description) + "</p>" +
          "</div>" +
          dotsHtml(topicsOf(post.tags)) +
        "</a>"
      );
    }).join("");
  }

  /* ── markdown post rendering ─────────────────────────────────────────── */

  function parseFrontmatter(text) {
    var match = text.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]*)$/);
    if (!match) return { data: {}, content: text };
    var data = {};
    match[1].split("\n").forEach(function (line) {
      var colon = line.indexOf(":");
      if (colon === -1) return;
      data[line.slice(0, colon).trim()] = line.slice(colon + 1).trim().replace(/^["']|["']$/g, "");
    });
    return { data: data, content: match[2] };
  }

  function readingMinutes(text) {
    return Math.max(1, Math.round(text.trim().split(/\s+/).length / WORDS_PER_MINUTE));
  }

  function typesetMath(el) {
    if (!el || typeof window.renderMathInElement !== "function") return;
    window.renderMathInElement(el, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "$", right: "$", display: false }
      ],
      throwOnError: false
    });
  }

  function renderPost(host) {
    var slug = new URLSearchParams(location.search).get("slug") || "";
    if (!/^[a-z0-9-]+$/i.test(slug)) {
      showPostError(host);
      return;
    }

    fetch("blogs/" + slug + ".md")
      .then(function (res) {
        if (!res.ok) throw new Error("not found");
        return res.text();
      })
      .then(function (text) {
        var parsed = parseFrontmatter(text);
        var data = parsed.data;
        var meta = [data.dateDisplay || data.date, readingMinutes(parsed.content) + " min read"];
        var tags = data.tags ? data.tags.replace(/^\[|\]$/g, "").split(",").map(function (t) { return t.trim(); }) : [];
        if (tags.length) meta.push(tags[0]);

        document.title = (data.title || "Writing") + " — Soroush H. Zargarbashi";
        var metaEl = $("[data-post-meta]");
        metaEl.innerHTML = '<span>' + esc(meta.filter(Boolean).join(" · ")) + "</span> " + dotsHtml(topicsOf(tags));
        $("[data-post-title]").textContent = data.title || "";
        host.innerHTML = window.marked ? window.marked.parse(parsed.content) : esc(parsed.content);
        typesetMath(host);
        loadPlots(host);
      })
      .catch(function () { showPostError(host); });
  }

  // Posts can embed live plots with <canvas data-plot="name">.
  function loadPlots(host) {
    if (!host.querySelector("[data-plot]")) return;
    var script = document.createElement("script");
    script.src = "assets/asd-plots/plots.js?v=20261030-3";
    document.body.appendChild(script);
  }

  function showPostError(host) {
    $("[data-post-title]").textContent = "Post not found.";
    host.innerHTML = '<p>The post you are looking for is not here. See <a href="blog.html">all writing</a>.</p>';
  }

  /* ── boot ────────────────────────────────────────────────────────────── */

  function fail(where, host, message) {
    return function (err) {
      console.error("[site] " + where, err);
      if (host && message) host.innerHTML = '<p class="graph-loading">' + message + "</p>";
    };
  }

  trackHeader();
  initReveals();

  var graphHost = $("[data-graph]");
  var selectedWork = $("[data-selected-work]");
  var latestPost = $("[data-latest-post]");
  var pubList = $("[data-publication-list]");
  var pubDetail = $("[data-publication-detail]");
  var postList = $("[data-post-list]");

  // Home: the graph needs both files at once.
  if (graphHost || selectedWork || latestPost) {
    Promise.all([getJSON(PUBS_URL), getJSON(BLOGS_URL)]).then(function (res) {
      initHome(res[0], sortPosts(res[1]));
    }).catch(fail("home", graphHost, "The graph could not be loaded."));
  }

  if (pubList || pubDetail) {
    getJSON(PUBS_URL).then(function (pubs) {
      if (pubList) renderPublicationList(pubList, pubs);
      if (pubDetail) renderPublicationDetail(pubDetail, pubs);
    }).catch(fail("publications"));
  }

  if (postList) {
    getJSON(BLOGS_URL).then(function (data) {
      renderPostList(postList, sortPosts(data));
    }).catch(fail("blogs"));
  }

  var postBody = $("[data-post-body]");
  if (postBody) renderPost(postBody);
})();
