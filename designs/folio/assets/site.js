/* ==========================================================================
   Soroush H. Zargarbashi — site behaviour · Design 4: "Folio"

   1. Renderers for the data files (as in the root site, in Folio's markup).
   2. The page map: the panel lists the current page's sections, follows the
      scroll (active mark + reading line), and opens as a sheet on phones.
   3. The command palette: ⌘K / Ctrl K / "/" searches pages, sections,
      publications, posts, and links, with full keyboard support.
   4. Shortcuts: j / k between sections, g + i/p/w/c between pages, ? sheet.
   Every renderer is a no-op unless its hook element is on the page.
   ========================================================================== */
(function () {
  "use strict";

  var ROOT = document.documentElement;
  var BASE = ROOT.getAttribute("data-base") || "";   // 404.html sets "/"
  var PUBS_URL = BASE + "data/publications.json";
  var BLOGS_URL = BASE + "data/blogs.json";
  var WORDS_PER_MINUTE = 180; // technical prose reads slower; keep in sync with data/blogs.json
  var PLATFORM = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
  var IS_MAC = /mac|iphone|ipad|ipod/i.test(PLATFORM);
  var motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  var mobileQuery = window.matchMedia ? window.matchMedia("(max-width: 899px)") : null;

  /* ── helpers ─────────────────────────────────────────────────────────── */

  function $(selector, scope) { return (scope || document).querySelector(selector); }
  function $$(selector, scope) { return Array.prototype.slice.call((scope || document).querySelectorAll(selector)); }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  var jsonCache = {};
  function getJSON(url) {
    if (!jsonCache[url]) {
      jsonCache[url] = fetch(url).then(function (res) {
        if (!res.ok) throw new Error(url + " → " + res.status);
        return res.json();
      });
      jsonCache[url].catch(function () { delete jsonCache[url]; });
    }
    return jsonCache[url];
  }

  function getPosts() {
    return getJSON(BLOGS_URL).then(function (data) {
      return (data.posts || []).slice().sort(function (a, b) {
        return String(b.date).localeCompare(String(a.date));
      });
    });
  }

  function plainAuthors(authorsHtml) {
    return String(authorsHtml || "").replace(/<[^>]+>/g, "");
  }

  function truncate(text, max) {
    var clean = String(text || "").trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, clean.lastIndexOf(" ", max)).trim() + "…";
  }

  function postHref(post) { return BASE + "blog-post.html?slug=" + encodeURIComponent(post.slug); }
  function pubHref(pub) { return BASE + "pub.html?id=" + encodeURIComponent(pub.id); }

  function venueBadge(pub) {
    var venue = pub.tags && pub.tags[0] ? pub.tags[0] : pub.venueTag;
    return venue ? '<span class="venue-badge">' + esc(venue) + "</span>" : "";
  }

  function renderKeywords(tags) {
    return esc((tags || []).slice(1).join(" · "));
  }

  function postMetaLine(post) {
    var parts = [post.dateDisplay || post.date];
    if (post.readingMinutes) parts.push(post.readingMinutes + " min read");
    return parts.filter(Boolean).map(esc).join(" · ");
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  // Case- and accent-insensitive form used by search and anchors.
  function fold(text) {
    return String(text == null ? "" : text).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }

  function slugify(text) {
    return fold(text).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "section";
  }

  function reducedMotion() { return !!(motionQuery && motionQuery.matches); }
  function isMobile() { return !!(mobileQuery && mobileQuery.matches); }
  function barOffset() { return (isMobile() ? 60 : 0) + 28; }

  function isTyping(el) {
    if (!el) return false;
    var tag = el.tagName;
    return el.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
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
    }, { threshold: 0.08, rootMargin: "0px 0px -40px 0px" });

    targets.forEach(function (el) { observer.observe(el); });
  }

  /* ── publications ────────────────────────────────────────────────────── */

  // Home: numbered rows for the publications flagged `selected`.
  function renderSelectedWork(host, pubs) {
    var selected = pubs.filter(function (p) { return p.selected; });
    host.innerHTML = selected.map(function (pub, i) {
      return (
        '<a class="work-row" href="' + pubHref(pub) + '">' +
          '<span class="work-num">' + pad2(i + 1) + "</span>" +
          '<span class="work-title">' + esc(pub.title) + "</span>" +
          '<span class="work-venue">' + esc(pub.venueTag) + "</span>" +
          '<span class="work-arrow" aria-hidden="true">→</span>' +
        "</a>"
      );
    }).join("");
  }

  // Publications page: year-grouped entries with a trimmed abstract.
  // The page map lists the years with their counts.
  function renderPublicationList(host, pubs) {
    var years = pubs.map(function (p) { return p.year; })
      .filter(function (y, i, all) { return all.indexOf(y) === i; })
      .sort(function (a, b) { return b - a; });

    host.innerHTML = years.map(function (year) {
      var items = pubs.filter(function (p) { return p.year === year; }).map(function (pub) {
        var writeUp = pub.postSlug
          ? '<a class="link-accent" href="' + BASE + "blog-post.html?slug=" + encodeURIComponent(pub.postSlug) + '">Read the write-up →</a>'
          : "";
        var links = [
          pub.links && pub.links.paper ? '<a class="link-underline" href="' + esc(pub.links.paper) + '" target="_blank" rel="noopener">Paper ↗</a>' : "",
          pub.links && pub.links.poster ? '<a class="link-underline" href="' + esc(pub.links.poster) + '" target="_blank" rel="noopener">Poster ↗</a>' : "",
          pub.links && pub.links.talk ? '<a class="link-underline" href="' + esc(pub.links.talk) + '" target="_blank" rel="noopener">Talk ↗</a>' : "",
          '<a class="link-underline" href="' + pubHref(pub) + '">Abstract →</a>',
          writeUp
        ].filter(Boolean).join("");

        return (
          '<article class="pub-item">' +
            '<div class="pub-heading">' +
              '<a href="' + pubHref(pub) + '"><h3 class="pub-title">' + esc(pub.title) + "</h3></a>" +
              venueBadge(pub) +
            "</div>" +
            '<p class="pub-authors">' + pub.authorsHtml + "</p>" +
            '<p class="pub-abstract">' + esc(truncate(pub.abstract, 320)) + "</p>" +
            '<div class="pub-meta">' + renderKeywords(pub.tags) + "</div>" +
            '<div class="pub-links">' + links + "</div>" +
          "</article>"
        );
      }).join("");

      return (
        '<section class="pub-group" id="y' + esc(year) + '" aria-labelledby="y' + esc(year) + '-label">' +
          '<h2 class="pub-year" id="y' + esc(year) + '-label">' + esc(year) + "</h2>" +
          items +
        "</section>"
      );
    }).join("");

    PageMap.set(years.map(function (year) {
      var count = pubs.filter(function (p) { return p.year === year; }).length;
      return { href: "#y" + year, label: String(year), count: count, countLabel: count + (count === 1 ? " publication" : " publications") };
    }), { numbered: false });
  }

  // Publication detail page.
  function renderPublicationDetail(host, pubs) {
    var id = new URLSearchParams(location.search).get("id");
    var pub = pubs.filter(function (p) { return p.id === id; })[0];

    if (!pub) {
      host.innerHTML = '<h1 class="detail-title">Publication not found.</h1>' +
        '<p class="page-intro" style="margin-top:20px">It may have moved — see the <a class="link-accent" href="publications.html">full list</a>.</p>';
      PageMap.set([], {});
      return;
    }

    document.title = pub.title + " — Soroush H. Zargarbashi";

    var resource = function (url, label) {
      return url
        ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + label + " ↗</a>"
        : '<span class="is-disabled">' + label + "</span>";
    };
    var links = pub.links || {};

    host.innerHTML =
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
        (pub.postSlug ? '<a href="' + BASE + "blog-post.html?slug=" + encodeURIComponent(pub.postSlug) + '">Write-up →</a>' : "") +
      "</div>" +
      '<h2 class="detail-section-label" id="abstract">Abstract</h2>' +
      '<div class="prose" id="pub-abstract"><p>' + esc(pub.abstract) + "</p></div>" +
      '<h2 class="detail-section-label" id="topics">Topics</h2>' +
      '<div class="keyword-list">' + (pub.tags || []).slice(1).map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") + "</div>";

    typesetMath($("#pub-abstract"));
    PageMap.refresh();
  }

  /* ── writing ─────────────────────────────────────────────────────────── */

  // Home: teaser for the most recent post.
  function renderLatestPost(host, posts) {
    var post = posts[0];
    if (!post) { host.innerHTML = ""; return; }

    host.innerHTML =
      '<a class="teaser" href="' + postHref(post) + '">' +
        "<div>" +
          '<div class="teaser-meta">' + postMetaLine(post) + "</div>" +
          '<h3 class="teaser-title">' + esc(post.title) + "</h3>" +
          '<p class="teaser-dek">' + esc(post.description) + "</p>" +
        "</div>" +
        '<div class="teaser-cta">Read the post <span aria-hidden="true">→</span></div>' +
      "</a>";
  }

  // Writing page: the full archive. The page map lists the posts.
  function renderPostList(host, posts) {
    if (!posts.length) {
      host.innerHTML = '<p class="page-intro">No posts yet.</p>';
      PageMap.set([], {});
      return;
    }
    host.innerHTML = '<div class="post-list-inner">' + posts.map(function (post) {
      return (
        '<a class="post-row" id="post-' + esc(post.slug) + '" href="' + postHref(post) + '">' +
          '<div class="post-row-date">' +
            (post.category ? '<span class="post-row-kind">' + esc(post.category) + "</span>" : "") +
            '<span class="post-row-when">' + esc(post.dateDisplay || post.date) + "</span>" +
            (post.readingMinutes ? '<span class="post-row-len">' + esc(post.readingMinutes) + " min read</span>" : "") +
          "</div>" +
          "<div>" +
            '<h2 class="post-row-title">' + esc(post.title) + "</h2>" +
            '<p class="post-row-dek">' + esc(post.description) + "</p>" +
          "</div>" +
        "</a>"
      );
    }).join("") + "</div>";

    PageMap.set(posts.map(function (post) {
      return { href: "#post-" + post.slug, label: post.title, clamp: true };
    }), { numbered: true });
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

    fetch(BASE + "blogs/" + slug + ".md")
      .then(function (res) {
        if (!res.ok) throw new Error("not found");
        return res.text();
      })
      .then(function (text) {
        var parsed = parseFrontmatter(text);
        var data = parsed.data;
        var meta = [data.dateDisplay || data.date, readingMinutes(parsed.content) + " min read"];

        if (data.tags) {
          meta.push(data.tags.replace(/^\[|\]$/g, "").split(",")[0].trim());
        }

        document.title = (data.title || "Writing") + " — Soroush H. Zargarbashi";
        $("[data-post-meta]").textContent = meta.filter(Boolean).join(" · ");
        $("[data-post-title]").textContent = data.title || "";
        host.innerHTML = window.marked ? window.marked.parse(parsed.content) : esc(parsed.content);
        typesetMath(host);
        loadPlots(host);
        mapPostHeadings(host);
      })
      .catch(function () { showPostError(host); });
  }

  // The page map of a post is its h2s, which only exist once Markdown renders.
  function mapPostHeadings(host) {
    var used = {};
    var items = $$("h2", host).map(function (h) {
      var id = h.id || slugify(h.textContent);
      while (used[id] || (document.getElementById(id) && document.getElementById(id) !== h)) id += "-2";
      used[id] = true;
      h.id = id;
      return { href: "#" + id, label: h.textContent.trim(), clamp: true };
    });
    PageMap.set(items, { numbered: true });
    if (location.hash) {
      var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (target) scrollToEl(target, false);
    }
  }

  // Posts can embed live plots with <canvas data-plot="name">.
  function loadPlots(host) {
    if (!host.querySelector("[data-plot]")) return;
    var script = document.createElement("script");
    script.src = BASE + "assets/asd-plots/plots.js?v=20261030-3";
    document.body.appendChild(script);
  }

  function showPostError(host) {
    $("[data-post-title]").textContent = "Post not found.";
    host.innerHTML = '<p>The post you are looking for is not here. See <a href="blog.html">all writing</a>.</p>';
    PageMap.set([], {});
  }

  /* ── page map: scroll-spy, reading line ──────────────────────────────── */

  var PageMap = (function () {
    var list = $("[data-map-list]");
    var fill = $("[data-map-fill]");
    var mark = $("[data-map-mark]");
    var pct = $("[data-map-pct]");
    var barProgress = $("[data-bar-progress]");
    var panelBody = $("#panel-sheet");
    var links = [];
    var sections = [];
    var active = -2;
    var ticking = false;
    var observer = null;

    function collect() {
      links = [];
      sections = [];
      if (list) {
        $$("a[href^='#']", list).forEach(function (a) {
          var el = document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1)));
          if (!el) return;
          links.push(a);
          sections.push(el);
        });
      }
      // Sections entering or leaving view re-run the spy; scrolling inside a
      // long section keeps the reading line moving.
      if (observer) observer.disconnect();
      if ("IntersectionObserver" in window && sections.length) {
        observer = new IntersectionObserver(schedule, { threshold: [0, 0.25, 0.5, 0.75, 1] });
        sections.forEach(function (s) { observer.observe(s); });
      }
      active = -2;
      schedule();
    }

    function set(items, opts) {
      if (!list) return;
      opts = opts || {};
      var map = list.closest("[data-map]");
      if (map) map.hidden = !items.length;
      list.innerHTML = items.map(function (item, i) {
        return (
          '<li><a href="' + esc(item.href) + '">' +
            (opts.numbered ? '<span class="map-num">' + pad2(i + 1) + "</span>" : "") +
            '<span class="map-text' + (item.clamp ? " map-text--clamp" : "") + '">' + esc(item.label) + "</span>" +
            (item.count != null ? '<span class="map-count" title="' + esc(item.countLabel || item.count) + '">' + esc(pad2(item.count)) + '<span class="visually-hidden"> ' + esc(item.countLabel || "") + "</span></span>" : "") +
          "</a></li>"
        );
      }).join("");
      collect();
    }

    function schedule() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }

    function update() {
      ticking = false;
      var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      var progress = Math.min(1, Math.max(0, window.scrollY / max));
      if (pct) pct.textContent = Math.round(progress * 100) + "%";
      if (barProgress) barProgress.style.transform = "scaleX(" + progress.toFixed(4) + ")";
      if (!sections.length || !fill || !mark) return;

      // The reading line sits a third of the way down what is visible.
      var barH = isMobile() ? 60 : 0;
      var line = barH + (window.innerHeight - barH) * 0.32;
      var tops = sections.map(function (s) { return s.getBoundingClientRect().top; });
      var current = -1;
      for (var i = 0; i < tops.length; i++) if (tops[i] <= line) current = i;
      var atBottom = window.scrollY >= max - 2 && max > 2;
      if (atBottom) current = sections.length - 1;

      // How far through the active section the reader is.
      var frac = 0;
      if (current >= 0) {
        if (atBottom) {
          frac = 1;
        } else {
          var start = tops[current];
          var end = current + 1 < tops.length ? tops[current + 1] : sections[current].getBoundingClientRect().bottom;
          frac = Math.min(1, Math.max(0, (line - start) / Math.max(1, end - start)));
        }
      }

      if (current !== active) {
        links.forEach(function (a, j) {
          if (j === current) a.setAttribute("aria-current", "location");
          else a.removeAttribute("aria-current");
          a.classList.toggle("is-read", j < current);
        });
        active = current;
        keepInView(links[current]);
      }

      if (current >= 0) {
        var link = links[current];
        mark.style.opacity = "1";
        mark.style.height = link.offsetHeight + "px";
        mark.style.transform = "translateY(" + link.offsetTop + "px)";
        fill.style.height = (link.offsetTop + frac * link.offsetHeight) + "px";
      } else {
        mark.style.opacity = "0";
        fill.style.height = "0px";
      }
    }

    // On short desktop windows the panel scrolls; keep the active entry visible.
    function keepInView(link) {
      if (!link || !panelBody || isMobile()) return;
      var box = panelBody.getBoundingClientRect();
      var r = link.getBoundingClientRect();
      if (r.top < box.top + 40 || r.bottom > box.bottom - 120) {
        panelBody.scrollTop += r.top - box.top - box.height / 3;
      }
    }

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("load", schedule);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    collect();

    return {
      set: set,
      refresh: collect,
      update: schedule,
      sections: function () { return sections.slice(); }
    };
  })();

  // Smooth (unless reduced motion) scroll that respects the phone top bar.
  function scrollToEl(el, smooth) {
    if (!el) return;
    var top = window.scrollY + el.getBoundingClientRect().top - barOffset();
    window.scrollTo({ top: Math.max(0, top), behavior: smooth && !reducedMotion() ? "smooth" : "auto" });
  }

  /* ── phone sheet ─────────────────────────────────────────────────────── */

  var Sheet = (function () {
    var panel = $("[data-panel]");
    var toggle = $("[data-menu-toggle]");
    var open = false;

    function set(state) {
      if (!panel || !toggle) return;
      open = state;
      panel.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Menu");
      ROOT.classList.toggle("is-locked", open);
    }

    if (toggle) {
      toggle.addEventListener("click", function () { set(!open); });
      var sheet = $("#panel-sheet");
      if (sheet) sheet.addEventListener("click", function (e) {
        if (open && e.target.closest("a")) set(false);
      });
      if (mobileQuery && mobileQuery.addEventListener) {
        mobileQuery.addEventListener("change", function (e) { if (!e.matches && open) set(false); });
      }
    }

    return { close: function () { if (open) set(false); }, isOpen: function () { return open; } };
  })();

  /* ── toast ───────────────────────────────────────────────────────────── */

  var toastEl = null;
  var toastTimer = null;
  function toast(message) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("is-on"); }, 2200);
  }

  function copyText(text) {
    var done = function () { toast("Copied " + text); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast(text); }
      document.body.removeChild(area);
    }
  }

  /* ── icons for the palette ───────────────────────────────────────────── */

  var ICONS = {
    page: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M4 1.75h5.5L12.5 4.8V14.25H4z"/><path d="M9.25 1.9v3.1h3.1"/></svg>',
    section: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M6.2 2.5 5 13.5M11 2.5 9.8 13.5M2.8 5.8h11M2.2 10.2h11"/></svg>',
    paper: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="2.75" y="1.75" width="10.5" height="12.5" rx="1.5"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/></svg>',
    post: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 2.4l3 3L6 13H3v-3z"/><path d="M9.2 3.8l3 3"/></svg>',
    link: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5H3.5v9h9V10"/><path d="M9 2.75h4.25V7M13 3 7.5 8.5"/></svg>',
    copy: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.25" y="5.25" width="8.5" height="8.5" rx="1.5"/><path d="M10.5 2.25h-7a1.25 1.25 0 0 0-1.25 1.25v7"/></svg>',
    mail: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="1.75" y="3.25" width="12.5" height="9.5" rx="1.5"/><path d="m2.25 4 5.75 4.75L13.75 4"/></svg>'
  };

  var SEARCH_SVG = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12.6 12.6 17 17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

  /* ── command palette ─────────────────────────────────────────────────── */

  var Palette = (function () {
    var GROUPS = ["Pages", "On this page", "Publications", "Writing", "Links"];
    var el, input, listEl, status, live;
    var results = [];
    var activeIndex = 0;
    var lastFocus = null;
    var data = { state: "idle", pubs: [], posts: [] };

    var PAGES = [
      { kind: "page", title: "Index", sub: "index.html", href: BASE + "index.html", extra: "home" },
      { kind: "page", title: "Publications", sub: "publications.html", href: BASE + "publications.html", extra: "papers" },
      { kind: "page", title: "Writing", sub: "blog.html", href: BASE + "blog.html", extra: "blog posts essays" },
      { kind: "page", title: "CV", sub: "cv.html", href: BASE + "cv.html", extra: "curriculum vitae resume" },
      { kind: "link", title: "CV / PDF", sub: "resume.pdf", href: BASE + "resume.pdf", external: true, extra: "curriculum vitae resume download" }
    ];

    // The address itself lives only in the pages' own mailto: links.
    function contactItems() {
      var mail = $("a[href^='mailto:']");
      var address = mail ? mail.getAttribute("href").replace(/^mailto:/, "").split("?")[0] : "";
      if (!address) {
        return [{ kind: "section", title: "Contact", sub: "index.html#contact", href: BASE + "index.html#contact", extra: "email mail" }];
      }
      return [
        { kind: "copy", title: "Copy email address", sub: address, action: function () { copyText(address); }, extra: "contact mail clipboard" },
        { kind: "mail", title: "Email", sub: address, href: "mailto:" + address, extra: "contact mail" }
      ];
    }

    var LINKS = [
      { kind: "link", title: "LinkedIn", sub: "linkedin.com/in/soroushzargar", href: "https://linkedin.com/in/soroushzargar", external: true, extra: "contact" },
      { kind: "link", title: "GitHub", sub: "github.com/soroushzargar", href: "https://github.com/soroushzargar", external: true, extra: "code" },
      { kind: "link", title: "Google Scholar", sub: "scholar.google.com", href: "https://scholar.google.com/citations?user=XnPiy-YAAAAJ", external: true, extra: "citations papers" },
      { kind: "link", title: "Unsplash", sub: "unsplash.com/@soroushzargar", href: "https://www.unsplash.com/@soroushzargar", external: true, extra: "photos photography" }
    ];

    function build() {
      el = document.createElement("div");
      el.className = "overlay palette";
      el.hidden = true;
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-modal", "true");
      el.setAttribute("aria-label", "Search the site");
      el.innerHTML =
        '<div class="overlay-backdrop" data-close></div>' +
        '<div class="overlay-box">' +
          '<div class="pal-field">' + SEARCH_SVG +
            '<input class="pal-input" type="search" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" ' +
              'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" ' +
              'placeholder="Search pages, papers, posts, links…" aria-label="Search pages, papers, posts, and links" />' +
            '<kbd class="pal-esc" data-close title="Close">Esc</kbd>' +
          "</div>" +
          '<div class="pal-list" id="pal-list" role="listbox" aria-label="Results"></div>' +
          '<div class="pal-foot">' +
            '<span class="pal-hint"><kbd>↑</kbd><kbd>↓</kbd> move</span>' +
            '<span class="pal-hint"><kbd>↵</kbd> open</span>' +
            '<span class="pal-hint"><kbd>esc</kbd> close</span>' +
            '<span class="pal-status" data-pal-status></span>' +
          "</div>" +
          '<div class="visually-hidden" role="status" aria-live="polite" data-pal-live></div>' +
        "</div>";
      document.body.appendChild(el);

      input = $(".pal-input", el);
      listEl = $(".pal-list", el);
      status = $("[data-pal-status]", el);
      live = $("[data-pal-live]", el);

      input.addEventListener("input", function () { activeIndex = 0; render(); });
      input.addEventListener("keydown", onKey);
      $$("[data-close]", el).forEach(function (c) { c.addEventListener("click", close); });

      // Hover selects; moving (not entering) avoids fighting the arrow keys
      // when the list scrolls under a resting pointer.
      listEl.addEventListener("mousemove", function (e) {
        var opt = e.target.closest("[role='option']");
        if (!opt) return;
        var i = Number(opt.getAttribute("data-i"));
        if (i !== activeIndex) { activeIndex = i; paintActive(false); }
      });
      listEl.addEventListener("mousedown", function (e) { e.preventDefault(); }); // keep focus in the input
      listEl.addEventListener("click", function (e) {
        var opt = e.target.closest("[role='option']");
        if (!opt) return;
        run(results[Number(opt.getAttribute("data-i"))], e.metaKey || e.ctrlKey);
      });

      // Focus trap: nothing outside the palette takes focus while it is open.
      document.addEventListener("focusin", function (e) {
        if (!el.hidden && !el.contains(e.target)) input.focus();
      });
    }

    function sectionItems() {
      return $$("[data-map-list] a").map(function (a) {
        var text = $(".map-text", a);
        return { kind: "section", title: (text ? text.textContent : a.textContent).trim(), sub: "Jump to section", href: a.getAttribute("href") };
      });
    }

    function dataItems() {
      var pubs = data.pubs.map(function (pub) {
        return {
          kind: "paper",
          group: "Publications",
          title: pub.title,
          sub: plainAuthors(pub.authorsHtml),
          meta: pub.venueTag,
          href: pubHref(pub),
          extra: [pub.venueTag, pub.year, (pub.tags || []).join(" ")].join(" ")
        };
      });
      var posts = data.posts.map(function (post) {
        return {
          kind: "post",
          group: "Writing",
          title: post.title,
          sub: [post.category, post.dateDisplay || post.date, post.readingMinutes ? post.readingMinutes + " min read" : ""].filter(Boolean).join(" · "),
          meta: post.category,
          href: postHref(post),
          extra: (post.tags || []).join(" ") + " " + (post.date || "")
        };
      });
      return pubs.concat(posts);
    }

    function allItems() {
      var tag = function (group) { return function (item) { item.group = group; return item; }; };
      return PAGES.map(tag("Pages"))
        .concat(sectionItems().map(tag("On this page")))
        .concat(dataItems())
        .concat(contactItems().concat(LINKS).map(tag("Links")));
    }

    function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

    function score(item, tokens, query) {
      var title = fold(item.title);
      var hay = fold([item.title, item.sub, item.meta, item.extra].join(" "));
      var s = 0;
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (hay.indexOf(t) === -1) return -1;
        if (title.indexOf(t) === 0) s += 8;
        else if (new RegExp("(^|[^a-z0-9])" + escapeRe(t)).test(title)) s += 5;
        else if (title.indexOf(t) !== -1) s += 2;
      }
      if (title === query) s += 20;
      return s;
    }

    function search(query) {
      var q = fold(query).trim();
      var tokens = q.split(/\s+/).filter(Boolean);
      var items = allItems();
      if (!tokens.length) {
        return items.filter(function (i) { return i.group === "Pages" || i.group === "On this page"; });
      }
      var scored = items.map(function (item, order) {
        return { item: item, s: score(item, tokens, q), order: order };
      }).filter(function (x) { return x.s >= 0; });
      return GROUPS.reduce(function (out, g) {
        return out.concat(scored.filter(function (x) { return x.item.group === g; })
          .sort(function (a, b) { return b.s - a.s || a.order - b.order; })
          .map(function (x) { return x.item; }));
      }, []);
    }

    // Wrap the matched tokens in <mark>: match on the folded text, but mark
    // the original characters (so "hullermeier" lights up "Hüllermeier").
    function highlight(text, tokens) {
      var chars = Array.from(String(text || ""));
      if (!tokens.length) return esc(chars.join(""));
      var folded = "";
      var map = [];
      chars.forEach(function (c, i) {
        var f = fold(c);
        for (var j = 0; j < f.length; j++) { folded += f[j]; map.push(i); }
      });
      var marks = [];
      tokens.forEach(function (t) {
        var from = 0, at;
        while ((at = folded.indexOf(t, from)) !== -1) {
          for (var k = at; k < at + t.length; k++) marks[map[k]] = true;
          from = at + t.length;
        }
      });
      var out = "", open = false;
      chars.forEach(function (c, i) {
        if (marks[i] && !open) { out += "<mark>"; open = true; }
        if (!marks[i] && open) { out += "</mark>"; open = false; }
        out += esc(c);
      });
      return out + (open ? "</mark>" : "");
    }

    // A sub-line whose first match would sit past the visible width is cut
    // to start shortly before it, so the highlight is always seen.
    function excerpt(text, tokens) {
      var chars = Array.from(String(text || ""));
      if (!tokens.length || chars.length < 56) return chars.join("");
      var folded = "";
      var map = [];
      chars.forEach(function (c, i) {
        var f = fold(c);
        for (var j = 0; j < f.length; j++) { folded += f[j]; map.push(i); }
      });
      var first = -1;
      tokens.forEach(function (t) {
        var at = folded.indexOf(t);
        if (at !== -1 && (first === -1 || at < first)) first = at;
      });
      if (first === -1) return chars.join("");
      var start = map[first];
      if (start < 40) return chars.join("");
      var cut = chars.lastIndexOf(" ", start - 18);
      return "…" + chars.slice(cut === -1 ? start - 18 : cut + 1).join("");
    }

    function render() {
      var query = input.value;
      var tokens = fold(query).trim().split(/\s+/).filter(Boolean);
      results = search(query);
      if (activeIndex >= results.length) activeIndex = Math.max(0, results.length - 1);

      if (!results.length) {
        listEl.innerHTML =
          '<div class="pal-empty"><strong>Nothing matches “' + esc(query.trim()) + "”</strong>" +
          (data.state === "loading" ? "Papers and posts are still loading." : "Try a title, a venue, a year, or a topic.") + "</div>";
        input.removeAttribute("aria-activedescendant");
        live.textContent = "No results";
        return;
      }

      var html = "";
      var lastGroup = null;
      var groupIndex = 0;
      results.forEach(function (item, i) {
        if (item.group !== lastGroup) {
          if (lastGroup !== null) html += "</div>";
          groupIndex++;
          html += '<div role="group" aria-labelledby="pal-g' + groupIndex + '"><div class="pal-group-label" id="pal-g' + groupIndex + '">' + esc(item.group) + "</div>";
          lastGroup = item.group;
        }
        html +=
          '<div class="pal-opt" role="option" id="pal-opt-' + i + '" data-i="' + i + '" aria-selected="false">' +
            '<span class="pal-icon" aria-hidden="true">' + (ICONS[item.kind] || ICONS.page) + "</span>" +
            '<span class="pal-text"><span class="pal-title">' + highlight(item.title, tokens) + "</span>" +
              (item.sub ? '<span class="pal-sub">' + highlight(excerpt(item.sub, tokens), tokens) + "</span>" : "") +
            "</span>" +
            '<span class="pal-meta">' + (item.meta ? esc(item.meta) : "") + "</span>" +
            '<span class="pal-enter" aria-hidden="true"><kbd>↵</kbd></span>' +
          "</div>";
      });
      html += "</div>";
      listEl.innerHTML = html;
      live.textContent = results.length + (results.length === 1 ? " result" : " results");
      paintActive(true);
    }

    function paintActive(scroll) {
      $$("[role='option']", listEl).forEach(function (opt) {
        opt.setAttribute("aria-selected", String(Number(opt.getAttribute("data-i")) === activeIndex));
      });
      var current = $("#pal-opt-" + activeIndex, listEl);
      if (!current) return;
      input.setAttribute("aria-activedescendant", current.id);
      if (!scroll) return;
      if (activeIndex === 0) listEl.scrollTop = 0;
      else current.scrollIntoView({ block: "nearest" });
    }

    function move(delta) {
      if (!results.length) return;
      activeIndex = (activeIndex + delta + results.length) % results.length;
      paintActive(true);
    }

    function onKey(e) {
      if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "Enter") {
        e.preventDefault();
        if (results[activeIndex]) run(results[activeIndex], e.metaKey || e.ctrlKey);
      }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "Tab") { e.preventDefault(); }
    }

    function run(item, newTab) {
      if (!item) return;
      if (item.action) { close(); item.action(); return; }
      var href = item.href;
      if (href.charAt(0) === "#") {
        close();
        Sheet.close();
        var target = document.getElementById(decodeURIComponent(href.slice(1)));
        if (target) {
          if (history.pushState) history.pushState(null, "", href);
          scrollToEl(target, true);
        }
        return;
      }
      if (/^mailto:/.test(href)) { close(); location.href = href; return; }
      if (item.external || newTab) {
        close();
        window.open(href, "_blank", "noopener");
        return;
      }
      location.href = href;
    }

    function ensureData() {
      if (data.state === "ready" || data.state === "loading") return;
      data.state = "loading";
      status.textContent = "Loading papers and posts…";
      Promise.all([getJSON(PUBS_URL), getPosts()]).then(function (res) {
        data.pubs = res[0] || [];
        data.posts = res[1] || [];
        data.state = "ready";
        status.textContent = data.pubs.length + " papers · " + data.posts.length + " posts";
        if (!el.hidden) render();
      }).catch(function (err) {
        data.state = "error";
        status.textContent = "Papers and posts could not be loaded.";
        console.error("[site] palette", err);
      });
    }

    function open() {
      if (!el) build();
      if (!el.hidden) { input.focus(); input.select(); return; }
      Shortcuts.close();
      Sheet.close();
      lastFocus = document.activeElement;
      el.hidden = false;
      ROOT.classList.add("is-locked");
      input.value = "";
      activeIndex = 0;
      ensureData();
      render();
      input.focus();
    }

    function close() {
      if (!el || el.hidden) return;
      input.blur();                    // a hidden input must not keep the keys
      el.hidden = true;
      ROOT.classList.remove("is-locked");
      if (lastFocus && document.contains(lastFocus) && lastFocus !== document.body) {
        lastFocus.focus({ preventScroll: true });
      }
    }

    return {
      open: open,
      close: close,
      toggle: function () { if (el && !el.hidden) close(); else open(); },
      isOpen: function () { return !!el && !el.hidden; }
    };
  })();

  /* ── shortcut sheet, chord hint ──────────────────────────────────────── */

  var Shortcuts = (function () {
    var el = null;
    var lastFocus = null;
    var mod = IS_MAC ? "⌘" : "Ctrl";

    function row(keys, desc) { return "<div><dt>" + keys + "</dt><dd>" + desc + "</dd></div>"; }

    function build() {
      el = document.createElement("div");
      el.className = "overlay keys";
      el.hidden = true;
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-modal", "true");
      el.setAttribute("aria-labelledby", "keys-title");
      el.innerHTML =
        '<div class="overlay-backdrop" data-close></div>' +
        '<div class="overlay-box">' +
          '<div class="keys-head"><h2 id="keys-title">Keyboard shortcuts</h2>' +
            '<button class="keys-close" type="button" data-close aria-label="Close"><kbd>Esc</kbd></button></div>' +
          '<dl class="keys-list">' +
            row("<kbd>" + mod + "</kbd><kbd>K</kbd><small>or</small><kbd>/</kbd>", "Search pages, sections, papers, posts, and links") +
            row("<kbd>j</kbd><small>/</small><kbd>k</kbd>", "Next / previous section") +
            row("<kbd>g</kbd><kbd>i</kbd>", "Go to Index") +
            row("<kbd>g</kbd><kbd>p</kbd>", "Go to Publications") +
            row("<kbd>g</kbd><kbd>w</kbd>", "Go to Writing") +
            row("<kbd>g</kbd><kbd>c</kbd>", "Go to CV") +
            row("<kbd>?</kbd>", "Show this sheet") +
            row("<kbd>Esc</kbd>", "Close the palette, this sheet, or the menu") +
          "</dl>" +
        "</div>";
      document.body.appendChild(el);
      $$("[data-close]", el).forEach(function (c) { c.addEventListener("click", close); });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Tab") { e.preventDefault(); $(".keys-close", el).focus(); }
      });
      document.addEventListener("focusin", function (e) {
        if (!el.hidden && !el.contains(e.target)) $(".keys-close", el).focus();
      });
    }

    function open() {
      if (!el) build();
      if (!el.hidden) return;
      Sheet.close();
      lastFocus = document.activeElement;
      el.hidden = false;
      ROOT.classList.add("is-locked");
      $(".keys-close", el).focus();
    }

    function close() {
      if (!el || el.hidden) return;
      if (el.contains(document.activeElement)) document.activeElement.blur();
      el.hidden = true;
      ROOT.classList.remove("is-locked");
      if (lastFocus && document.contains(lastFocus) && lastFocus !== document.body) lastFocus.focus({ preventScroll: true });
    }

    return {
      open: open,
      close: close,
      toggle: function () { if (el && !el.hidden) close(); else open(); },
      isOpen: function () { return !!el && !el.hidden; }
    };
  })();

  var Chord = (function () {
    var el = null;
    var timer = null;
    var pending = false;

    function show() {
      if (!el) {
        el = document.createElement("div");
        el.className = "chord";
        el.setAttribute("aria-hidden", "true");
        el.innerHTML =
          '<span class="chord-key"><kbd>g</kbd> then</span>' +
          "<span><kbd>i</kbd> Index</span><span><kbd>p</kbd> Publications</span>" +
          "<span><kbd>w</kbd> Writing</span><span><kbd>c</kbd> CV</span>";
        document.body.appendChild(el);
      }
      pending = true;
      el.classList.add("is-on");
      clearTimeout(timer);
      timer = setTimeout(hide, 1600);
    }

    function hide() {
      pending = false;
      clearTimeout(timer);
      if (el) el.classList.remove("is-on");
    }

    return { show: show, hide: hide, isPending: function () { return pending; } };
  })();

  /* ── keyboard ────────────────────────────────────────────────────────── */

  var GO = { i: "index.html", p: "publications.html", w: "blog.html", c: "cv.html" };
  var jump = { index: null, until: 0 };

  function stepSection(dir) {
    var sections = PageMap.sections();
    if (!sections.length) return;
    var offset = barOffset();
    var index;

    if (jump.index !== null && Date.now() < jump.until) {
      index = jump.index + dir;       // still gliding from the last press
    } else if (dir > 0) {
      index = sections.length;
      for (var i = 0; i < sections.length; i++) {
        if (sections[i].getBoundingClientRect().top > offset + 6) { index = i; break; }
      }
    } else {
      index = -1;
      for (var j = sections.length - 1; j >= 0; j--) {
        if (sections[j].getBoundingClientRect().top < offset - 6) { index = j; break; }
      }
    }

    if (index >= sections.length) return;
    if (index < 0) {
      window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
      jump.index = -1;
    } else {
      scrollToEl(sections[index], true);
      jump.index = index;
    }
    jump.until = Date.now() + 650;
  }

  document.addEventListener("keydown", function (e) {
    var key = e.key;

    // ⌘K / Ctrl K works everywhere, even in fields.
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && key && key.toLowerCase() === "k") {
      e.preventDefault();
      Palette.toggle();
      return;
    }
    if (Palette.isOpen()) return;      // the palette handles its own keys

    if (key === "Escape") {
      if (Shortcuts.isOpen()) Shortcuts.close();
      else if (Sheet.isOpen()) Sheet.close();
      Chord.hide();
      return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isTyping(e.target)) return;

    if (Chord.isPending()) {
      var dest = GO[key && key.toLowerCase()];
      Chord.hide();
      if (dest) { e.preventDefault(); location.href = BASE + dest; }
      return;
    }

    if (key === "?") { e.preventDefault(); Shortcuts.toggle(); return; }
    if (Shortcuts.isOpen()) return;

    if (key === "/") { e.preventDefault(); Palette.open(); return; }
    if (key === "j") { e.preventDefault(); stepSection(1); return; }
    if (key === "k") { e.preventDefault(); stepSection(-1); return; }
    if (key === "g") { e.preventDefault(); Chord.show(); return; }
  });

  /* ── wiring ──────────────────────────────────────────────────────────── */

  $$("[data-mod]").forEach(function (el) { el.textContent = IS_MAC ? "⌘" : "Ctrl "; });
  $$("[data-open-palette]").forEach(function (b) {
    b.addEventListener("click", function () { Palette.open(); });
  });
  $$("[data-open-shortcuts]").forEach(function (b) {
    b.addEventListener("click", function () { Shortcuts.open(); });
  });

  // Map links scroll smoothly, keep the hash, and close the phone sheet.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-map-list] a");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    var target = document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1)));
    if (!target) return;
    e.preventDefault();
    Sheet.close();
    if (history.pushState) history.pushState(null, "", a.getAttribute("href"));
    scrollToEl(target, true);
  });

  /* ── boot ────────────────────────────────────────────────────────────── */

  function fail(where, host) {
    return function (err) {
      console.error("[site] " + where, err);
      if (host) host.innerHTML = '<p class="page-intro">This list could not be loaded. The full record is in the <a class="link-accent" href="' + BASE + 'resume.pdf">CV (PDF)</a>.</p>';
    };
  }

  initReveals();

  var selectedWork = $("[data-selected-work]");
  var pubList = $("[data-publication-list]");
  var pubDetail = $("[data-publication-detail]");

  if (selectedWork || pubList || pubDetail) {
    getJSON(PUBS_URL).then(function (pubs) {
      if (selectedWork) renderSelectedWork(selectedWork, pubs);
      if (pubList) renderPublicationList(pubList, pubs);
      if (pubDetail) renderPublicationDetail(pubDetail, pubs);
      PageMap.update();
    }).catch(fail("publications", selectedWork || pubList || pubDetail));
  }

  var latestPost = $("[data-latest-post]");
  var postList = $("[data-post-list]");

  if (latestPost || postList) {
    getPosts().then(function (posts) {
      if (latestPost) renderLatestPost(latestPost, posts);
      if (postList) renderPostList(postList, posts);
      PageMap.update();
    }).catch(fail("blogs", latestPost || postList));
  }

  var postBody = $("[data-post-body]");
  if (postBody) renderPost(postBody);
})();
