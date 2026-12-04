/* Preview-only design switcher. designs/serve.py injects this into every HTML
   page on the design ports; it is not part of any design. It jumps to the same
   page (path, query and hash) in another design, so one page can be compared
   across all four. Hidden inside the gallery's iframes. */
(function () {
  "use strict";
  if (window.top !== window.self) return;

  var CONFIG = __CONFIG__;
  var sites = CONFIG.sites;
  var designs = sites.filter(function (s) { return s.slug !== "current"; });
  var here = sites.filter(function (s) { return s.slug === CONFIG.current; })[0];
  var hostname = location.hostname;

  function urlFor(site) {
    return location.protocol + "//" + hostname + ":" + site.port + location.pathname + location.search + location.hash;
  }
  function galleryUrl() {
    return location.protocol + "//" + hostname + ":" + CONFIG.gallery + "/";
  }

  var idx = designs.indexOf(here);
  var prev = idx === -1 ? designs[designs.length - 1] : designs[(idx - 1 + designs.length) % designs.length];
  var next = idx === -1 ? designs[0] : designs[(idx + 1) % designs.length];

  var host = document.createElement("div");
  host.setAttribute("data-preview-switcher", "");
  var root = host.attachShadow({ mode: "open" });

  var items = sites.map(function (s) {
    var label = s.slug === "current" ? "Current site" : s.offset + ". " + s.name;
    return '<a role="menuitem" href="' + urlFor(s) + '"' + (s === here ? ' aria-current="true"' : "") + ">" + label + "</a>";
  }).join("");

  root.innerHTML =
    "<style>" +
      ":host{all:initial}" +
      ".bar{position:fixed;right:14px;bottom:14px;z-index:2147483646;display:flex;align-items:stretch;" +
        "font:500 12px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#f4f4f2;" +
        "background:rgba(20,20,22,.88);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);" +
        "border:1px solid rgba(255,255,255,.14);border-radius:999px;box-shadow:0 6px 24px rgba(0,0,0,.25);overflow:visible}" +
      ".bar a,.bar button{all:unset;cursor:pointer;display:flex;align-items:center;padding:9px 11px;color:inherit}" +
      ".bar a:hover,.bar button:hover{background:rgba(255,255,255,.1)}" +
      ".bar a:focus-visible,.bar button:focus-visible{outline:2px solid #8ab4ff;outline-offset:-2px}" +
      ".bar>:first-child{border-radius:999px 0 0 999px}.bar>:last-child{border-radius:0 999px 999px 0}" +
      ".name{gap:6px;letter-spacing:.02em}.name small{opacity:.6;font-size:11px}" +
      ".sep{width:1px;background:rgba(255,255,255,.14)}" +
      ".menu{position:absolute;right:0;bottom:calc(100% + 8px);min-width:170px;display:none;flex-direction:column;padding:6px;" +
        "background:rgba(20,20,22,.96);border:1px solid rgba(255,255,255,.14);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.3)}" +
      ".menu.open{display:flex}" +
      ".menu a{all:unset;cursor:pointer;padding:8px 10px;border-radius:7px;font:500 12px/1.2 inherit;color:#f4f4f2}" +
      ".menu a:hover,.menu a:focus-visible{background:rgba(255,255,255,.1)}" +
      ".menu a[aria-current]{color:#8ab4ff}" +
      ".menu .label{padding:6px 10px 4px;font-size:10px;letter-spacing:.08em;text-transform:uppercase;opacity:.5}" +
      "@media print{.bar{display:none}}" +
    "</style>" +
    '<nav class="bar" aria-label="Design preview">' +
      '<a href="' + urlFor(prev) + '" title="Previous design: ' + prev.name + '" aria-label="Previous design">◂</a>' +
      '<span class="sep"></span>' +
      '<button class="name" aria-haspopup="true" aria-expanded="false">' +
        (here.slug === "current" ? "Current site" : here.name + " <small>" + here.offset + "/" + designs.length + "</small>") +
      "</button>" +
      '<span class="sep"></span>' +
      '<a href="' + urlFor(next) + '" title="Next design: ' + next.name + '" aria-label="Next design">▸</a>' +
      '<span class="sep"></span>' +
      '<a href="' + galleryUrl() + '" title="All designs side by side" aria-label="Gallery">⊞</a>' +
      '<div class="menu" role="menu"><div class="label">Same page in…</div>' + items + "</div>" +
    "</nav>";

  var button = root.querySelector(".name");
  var menu = root.querySelector(".menu");
  button.addEventListener("click", function (e) {
    e.stopPropagation();
    var open = menu.classList.toggle("open");
    button.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", function () {
    menu.classList.remove("open");
    button.setAttribute("aria-expanded", "false");
  });

  // Links are built from location at load; keep them current as hashes change.
  window.addEventListener("hashchange", function () {
    Array.prototype.forEach.call(root.querySelectorAll("a"), function (a) {
      var u = new URL(a.href);
      if (String(u.port) !== String(CONFIG.gallery)) a.href = u.origin + location.pathname + location.search + location.hash;
    });
  });

  document.body.appendChild(host);
})();
