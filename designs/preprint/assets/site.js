/* ==========================================================================
   Soroush H. Zargarbashi — Design 1: Preprint — site behaviour
   Scroll reveals, rendering of the data files as a paper (bibliography,
   arXiv-style abstract page, numbered article), citation previews in the
   margin, and the contents list of a post. Every renderer is a no-op unless
   its hook element is on the page.
   ========================================================================== */
(function () {
  "use strict";

  var PUBS_URL = "data/publications.json";
  var BLOGS_URL = "data/blogs.json";
  var WORDS_PER_MINUTE = 180; // technical prose reads slower; keep in sync with data/blogs.json

  /* ── helpers ─────────────────────────────────────────────────────────── */

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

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
    return clean.slice(0, clean.lastIndexOf(" ", max)).trim().replace(/[,;:.—–-]+$/, "") + "…";
  }

  // "Title" → "Title." unless it already ends in punctuation.
  function sentence(text) {
    var t = String(text || "").trim();
    return /[.?!…]$/.test(t) ? t : t + ".";
  }

  function postHref(post) {
    return "blog-post.html?slug=" + encodeURIComponent(post.slug);
  }

  function pubHref(pub) {
    return "pub.html?id=" + encodeURIComponent(pub.id);
  }

  function venueOf(pub) {
    return pub.tags && pub.tags[0] ? pub.tags[0] : pub.venueTag;
  }

  // An award named in the venue tag ("ICLR 2026 Workshop · Best Poster Award").
  function awardOf(pub) {
    var parts = String(pub.venueTag || "").split("·").map(function (s) { return s.trim(); });
    return parts.filter(function (p) { return /award/i.test(p) && p !== venueOf(pub); })[0] || "";
  }

  function keywords(tags) {
    return (tags || []).slice(1);
  }

  function postMetaLine(post) {
    var parts = [post.dateDisplay || post.date];
    if (post.readingMinutes) parts.push(post.readingMinutes + " min read");
    return parts.filter(Boolean).map(esc).join(" · ");
  }

  function bracket(href, label, external, extraClass) {
    var attrs = external ? ' target="_blank" rel="noopener"' : "";
    return '<a class="bl' + (extraClass ? " " + extraClass : "") + '" href="' + esc(href) + '"' + attrs + "><span>" + label + "</span></a>";
  }

  function bracketOff(label) {
    return '<span class="bl is-disabled" aria-disabled="true" title="Not available"><span>' + label + "</span></span>";
  }

  function slugify(text, used) {
    var base = String(text).toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
    var slug = base, n = 2;
    while (used[slug]) slug = base + "-" + n++;
    used[slug] = true;
    return slug;
  }

  /* ── scroll reveals ──────────────────────────────────────────────────── */

  function initReveals() {
    var targets = document.querySelectorAll(".reveal");
    if (!targets.length) return;

    if (!("IntersectionObserver" in window)) {
      Array.prototype.forEach.call(targets, function (el) { el.classList.add("is-in"); });
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -40px 0px" });

    Array.prototype.forEach.call(targets, function (el) { observer.observe(el); });
  }

  /* ── publications ────────────────────────────────────────────────────── */

  // Home §3: the selected publications as a numbered bibliography.
  function renderSelectedWork(host, pubs) {
    var selected = pubs.filter(function (p) { return p.selected; });
    if (!selected.length) {
      host.innerHTML = '<li class="bib-status">No selected work yet.</li>';
      return;
    }
    host.innerHTML = selected.map(function (pub, i) {
      return (
        "<li>" +
          '<a class="bib-entry" href="' + pubHref(pub) + '" data-cite="' + i + '">' +
            '<span class="bib-num cite">[' + (i + 1) + "]</span>" +
            '<span class="bib-title">' + esc(sentence(pub.title)) + "</span> " +
            '<span class="bib-venue">' + esc(sentence(pub.venueTag)) + "</span>" +
          "</a>" +
        "</li>"
      );
    }).join("");

    var scope = host.closest("[data-cite-scope]");
    if (scope) initCitePreview(scope, host, selected);
  }

  // The innovation: hovering or focusing a reference shows its preview card
  // in the margin, aligned with the entry. Pointer devices with room only.
  function initCitePreview(scope, list, pubs) {
    var card = $("[data-cite-preview]", scope);
    var hint = $(".cite-hint", scope);
    if (!card) return;

    var roomy = window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 900px)");
    var current = null;
    var hideTimer = 0;

    function fill(pub, n) {
      card.innerHTML =
        '<div class="cp-key"><span class="cite">[' + n + "]</span>" +
          '<span class="sc">' + esc(venueOf(pub)) + "</span></div>" +
        '<p class="cp-authors">' + pub.authorsHtml + "</p>" +
        '<p class="cp-venue">' + pub.venue + "</p>" +
        '<p class="cp-abstract">' + esc(truncate(pub.abstract, 260)) + "</p>" +
        '<p class="cp-open">Open the abstract page →</p>';
    }

    function place(entry) {
      var scopeBox = scope.getBoundingClientRect();
      var entryBox = entry.getBoundingClientRect();
      var top = entryBox.top - scopeBox.top + 2;
      var maxTop = scope.offsetHeight - card.offsetHeight;
      card.style.top = Math.max(0, Math.min(top, maxTop)) + "px";
    }

    function show(entry) {
      if (!roomy.matches) return;
      clearTimeout(hideTimer);
      if (entry === current) return;
      var i = +entry.getAttribute("data-cite");
      var wasOn = card.classList.contains("is-on");

      if (current) current.classList.remove("is-previewed");
      current = entry;
      entry.classList.add("is-previewed");
      fill(pubs[i], i + 1);

      if (!wasOn) {
        card.style.transition = "none";
        place(entry);
        void card.offsetHeight;
        card.style.transition = "";
      } else {
        place(entry);
      }
      card.classList.add("is-on");
      if (hint) hint.classList.add("is-hidden");
    }

    function hide() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        card.classList.remove("is-on");
        if (current) current.classList.remove("is-previewed");
        current = null;
        if (hint) hint.classList.remove("is-hidden");
      }, 140);
    }

    // Reserve room in the section so every card can sit level with its entry.
    function reserve() {
      scope.style.minHeight = "";
      if (!roomy.matches) return;
      var scopeTop = scope.getBoundingClientRect().top;
      var need = 0;
      Array.prototype.forEach.call(list.querySelectorAll(".bib-entry"), function (entry) {
        var i = +entry.getAttribute("data-cite");
        fill(pubs[i], i + 1);
        need = Math.max(need, entry.getBoundingClientRect().top - scopeTop + 2 + card.offsetHeight);
      });
      if (current) fill(pubs[+current.getAttribute("data-cite")], +current.getAttribute("data-cite") + 1);
      if (need > scope.offsetHeight) scope.style.minHeight = Math.ceil(need + 8) + "px";
    }
    reserve();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(reserve);

    list.addEventListener("mouseover", function (e) {
      var entry = e.target.closest(".bib-entry");
      if (entry) show(entry);
    });
    list.addEventListener("mouseleave", hide);
    list.addEventListener("focusin", function (e) {
      var entry = e.target.closest(".bib-entry");
      if (entry) show(entry);
    });
    list.addEventListener("focusout", function (e) {
      if (!list.contains(e.relatedTarget)) hide();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && current) hide();
    });
    var resizeTimer = 0;
    window.addEventListener("resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(reserve, 150);
      if (current && roomy.matches) place(current);
      if (!roomy.matches) hide();
    });
  }

  // Publications page: year sections, one continuously numbered bibliography.
  function renderPublicationList(host, pubs) {
    var years = pubs.map(function (p) { return p.year; })
      .filter(function (y, i, all) { return all.indexOf(y) === i; })
      .sort(function (a, b) { return b - a; });

    var n = 0;
    host.innerHTML = years.map(function (year) {
      var items = pubs.filter(function (p) { return p.year === year; }).map(function (pub) {
        n += 1;
        var links = pub.links || {};
        var award = awardOf(pub);
        var kw = keywords(pub.tags);
        var resources = [
          links.paper ? bracket(links.paper, "Paper ↗", true) : "",
          links.poster ? bracket(links.poster, "Poster ↗", true) : "",
          links.talk ? bracket(links.talk, "Talk ↗", true) : "",
          bracket(pubHref(pub), "Abstract →"),
          pub.postSlug ? bracket("blog-post.html?slug=" + encodeURIComponent(pub.postSlug), "Read the write-up →") : ""
        ].filter(Boolean).join("");

        return (
          '<article class="pub-entry" id="' + esc(pub.id) + '">' +
            '<p class="marginnote venue-note"><span class="sc">' + esc(venueOf(pub)) + "</span>" +
              (award ? '<span class="award">' + esc(award) + "</span>" : "") +
            "</p>" +
            '<h3 class="pub-title"><span class="bib-num cite">[' + n + "]</span>" +
              '<a class="pub-title-link" href="' + pubHref(pub) + '"><span class="pub-title-text">' + esc(pub.title) + "</span></a></h3>" +
            '<p class="pub-authors">' + pub.authorsHtml + "</p>" +
            '<p class="pub-abstract">' + esc(truncate(pub.abstract, 320)) + "</p>" +
            (kw.length ? '<p class="pub-keywords"><i>Keywords:</i> ' + esc(kw.join(" · ")) + "</p>" : "") +
            '<div class="brackets">' + resources + "</div>" +
          "</article>"
        );
      }).join("");

      return (
        '<section class="sec pub-year" aria-labelledby="year-' + esc(year) + '">' +
          '<h2 class="sec-head year-head col" id="year-' + esc(year) + '">' + esc(year) + "</h2>" +
          '<div class="col">' + items + "</div>" +
        "</section>"
      );
    }).join("");
  }

  // Publication detail: an arXiv abstract page, typeset.
  function renderPublicationDetail(host, pubs) {
    var id = new URLSearchParams(location.search).get("id");
    var pub = pubs.filter(function (p) { return p.id === id; })[0];

    if (!pub) {
      host.innerHTML =
        '<h1 class="detail-title">Publication not found.</h1>' +
        '<p class="detail-venue">It may have moved — see the <a class="url" href="publications.html">full list</a>.</p>';
      return;
    }

    document.title = pub.title + " — Soroush H. Zargarbashi";

    var links = pub.links || {};
    var award = awardOf(pub);
    var kw = keywords(pub.tags);
    var resource = function (url, label) {
      return url ? bracket(url, label + " ↗", true) : bracketOff(label);
    };

    host.innerHTML =
      '<p class="detail-kicker"><span class="sc">' + esc(venueOf(pub)) + "</span>" +
        (award ? ' <span class="award">· ' + esc(award) + "</span>" : "") + "</p>" +
      '<h1 class="detail-title">' + esc(pub.title) + "</h1>" +
      '<p class="detail-authors">' + pub.authorsHtml + "</p>" +
      '<p class="detail-venue">' + pub.venue + "</p>" +
      '<div class="brackets">' +
        resource(links.paper, "Paper") +
        resource(links.poster, "Poster") +
        resource(links.talk, "Talk") +
        (pub.postSlug ? bracket("blog-post.html?slug=" + encodeURIComponent(pub.postSlug), "Write-up →") : "") +
      "</div>" +
      '<div class="detail-abstract" id="pub-abstract"><p><b>Abstract:</b>' + esc(pub.abstract) + "</p></div>" +
      '<table class="detail-meta"><tbody>' +
        '<tr><th scope="row">Topics:</th><td>' + (kw.length ? esc(kw.join("; ")) : "—") + "</td></tr>" +
      "</tbody></table>";

    typesetMath($("#pub-abstract"));
  }

  /* ── writing ─────────────────────────────────────────────────────────── */

  // Home §6: the most recent post, its meta in the margin.
  function renderLatestPost(host, posts) {
    var post = posts[0];
    if (!post) { host.innerHTML = '<p class="muted">No posts yet.</p>'; return; }

    host.innerHTML =
      '<a class="post-teaser" href="' + postHref(post) + '">' +
        '<span class="marginnote">' + postMetaLine(post) + "</span>" +
        '<h3 class="post-teaser-title">' + esc(post.title) + "</h3>" +
        '<p class="post-teaser-dek">' + esc(post.description) + "</p>" +
        '<p class="post-teaser-cta">Read the post <span aria-hidden="true">→</span></p>' +
      "</a>";
  }

  // Writing page: the archive, dates and kinds in the margin.
  function renderPostList(host, posts) {
    if (!posts.length) {
      host.innerHTML = '<div class="col"><p class="muted">No posts yet.</p></div>';
      return;
    }
    host.innerHTML = '<div class="col">' + posts.map(function (post) {
      return (
        '<a class="post-entry" href="' + postHref(post) + '">' +
          '<span class="marginnote">' +
            (post.category ? '<span class="post-kind"><span class="sc">' + esc(post.category) + "</span></span>" : "") +
            postMetaLine(post) +
          "</span>" +
          '<h2 class="post-entry-title">' + esc(post.title) + "</h2>" +
          '<p class="post-entry-dek">' + esc(post.description) + "</p>" +
        "</a>"
      );
    }).join("") + "</div>";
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

        if (data.tags) {
          meta.push(data.tags.replace(/^\[|\]$/g, "").split(",")[0].trim());
        }

        document.title = (data.title || "Writing") + " — Soroush H. Zargarbashi";
        $("[data-post-meta]").textContent = meta.filter(Boolean).join(" · ");
        $("[data-post-title]").textContent = data.title || "";
        host.innerHTML = window.marked ? window.marked.parse(parsed.content) : esc(parsed.content);
        typesetMath(host);
        buildContents(host);
        loadPlots(host);
      })
      .catch(function () { showPostError(host); });
  }

  // A numbered contents list of the post's sections, in the margin.
  function buildContents(body) {
    var toc = $("[data-toc]");
    if (!toc) return;
    var heads = body.querySelectorAll("h2");
    if (heads.length < 2) { toc.hidden = true; return; }

    var used = {};
    var items = Array.prototype.map.call(heads, function (h, i) {
      if (!h.id) h.id = slugify(h.textContent, used);
      return '<li><a href="#' + h.id + '"><span>' + (i + 1) + "</span><span>" + esc(h.textContent) + "</span></a></li>";
    }).join("");
    $("ol", toc).innerHTML = items;
    toc.hidden = false;

    if (!("IntersectionObserver" in window)) return;
    var links = toc.querySelectorAll("a");
    var active = -1;
    var setActive = function (i) {
      if (i === active) return;
      active = i;
      Array.prototype.forEach.call(links, function (a, j) { a.classList.toggle("is-active", j === i); });
    };
    var onScroll = function () {
      var line = window.innerHeight * 0.3;
      var current = -1;
      Array.prototype.forEach.call(heads, function (h, i) {
        if (h.getBoundingClientRect().top < line) current = i;
      });
      setActive(Math.max(0, current));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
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
    $("[data-post-meta]").textContent = "";
    host.innerHTML = '<p>The post you are looking for is not here. See <a href="blog.html">all writing</a>.</p>';
    var toc = $("[data-toc]");
    if (toc) toc.hidden = true;
  }

  /* ── boot ────────────────────────────────────────────────────────────── */

  function fail(where, host, message) {
    return function (err) {
      console.error("[site] " + where, err);
      if (host && message) host.innerHTML = message;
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
    }).catch(function (err) {
      fail("publications")(err);
      var msg = 'The bibliography could not be loaded. The full list is also in the <a class="url" href="resume.pdf">CV (PDF)</a>.';
      if (selectedWork) selectedWork.innerHTML = '<li class="bib-status">' + msg + "</li>";
      if (pubList) pubList.innerHTML = '<div class="col"><p class="muted">' + msg + "</p></div>";
      if (pubDetail) pubDetail.innerHTML = '<p class="muted">' + msg + "</p>";
    });
  }

  var latestPost = $("[data-latest-post]");
  var postList = $("[data-post-list]");

  if (latestPost || postList) {
    getJSON(BLOGS_URL).then(function (data) {
      var posts = (data.posts || []).slice().sort(function (a, b) {
        return String(b.date).localeCompare(String(a.date));
      });
      if (latestPost) renderLatestPost(latestPost, posts);
      if (postList) renderPostList(postList, posts);
    }).catch(function (err) {
      fail("blogs")(err);
      var msg = '<p class="muted">The list of posts could not be loaded.</p>';
      if (latestPost) latestPost.innerHTML = msg;
      if (postList) postList.innerHTML = '<div class="col">' + msg + "</div>";
    });
  }

  var postBody = $("[data-post-body]");
  if (postBody) renderPost(postBody);
})();
