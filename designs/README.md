# Four design directions

Four complete alternatives to the current design. They share the content and
the order of the current site: the same pages, sections and items, in the same
sequence, all read from the same `data/` and `blogs/` files. Each one is
innovative in one way.

| # | Name | Innovation | Try |
|---|------|------------|-----|
| 1 | **Preprint** | **The site typeset as a paper.** The name is the title, the intro is the abstract, and the sections are numbered. Links, dates and venues sit in Tufte-style margin notes. Experience is a booktabs table, and publications are a bibliography with citation previews. | Hover a reference in §3. On a phone, tap a margin-note number. |
| 2 | **Coverage** | **The research, explorable.** The hero is a live conformal-prediction field: your cursor is a test point, the panel shows its prediction set, and an α slider trades coverage for set size. A dark instrument-panel look carries through the site. | Move the cursor over the field and drag α. |
| 3 | **Topology** | **Everything is connected.** Research topics, papers and posts form one graph. Hovering a topic lights up its papers in the graph and in Selected work, and the same topics filter the Publications page. Swiss grid, one primary colour per topic. | Hover a topic or a node. Use the filters on Publications. |
| 4 | **Folio** | **Never lose the map.** A split screen whose left panel is always a live map of the current page, plus a ⌘K command palette over every page, section, paper and post, plus keyboard shortcuts. | Press `⌘K` or `/`, `j`/`k`, `g p`, `?`. |

## See them

```sh
python3 designs/serve.py
```

| URL | What |
|-----|------|
| <http://localhost:8000> | **Gallery**: all four side by side, with one page picker (Home, Publications, Paper, Writing, Post, CV, 404) and a Desktop/Mobile toggle |
| <http://localhost:8001> | 1. Preprint |
| <http://localhost:8002> | 2. Coverage |
| <http://localhost:8003> | 3. Topology |
| <http://localhost:8004> | 4. Folio |
| <http://localhost:8005> | The current site, unchanged |

If port 8000 is taken, run `python3 designs/serve.py --port 9000`; the
designs then use 9001–9005. The script needs Python 3.7+ and nothing else.

Inside any design, a small dark pill in the bottom-right corner switches to
**the same page** in another design (◂ ▸), or back to the gallery (⊞). The
preview server injects that pill. It is not part of any design and will not
ship if a design is promoted.

## How it is organised

```
designs/
  serve.py               preview server (stdlib only)
  gallery.html           the side-by-side page on :8000
  preview-switcher.js    the bottom-right pill (preview only)
  preprint/  coverage/  topology/  folio/
      index.html  publications.html  pub.html  blog.html
      blog-post.html  cv.html  404.html
      assets/site.css  assets/site.js  (+ any extra assets)
```

Each design folder is an **overlay on the repository root**. On a design's
port, the server answers a request from `designs/<name>/` when the file exists
there, and from the root otherwise. So every design sees `data/`, `blogs/`,
`portrait.jpg`, `resume.pdf` and `assets/asd-plots/` at the same paths as in
production, and nothing is duplicated. Editing `data/publications.json` or a
post in `blogs/` updates all four designs and the current site at once.

## Promoting a design

Copy its folder over the root, then check the diff:

```sh
cp -R designs/folio/. .      # replaces the 7 pages and assets/site.css, assets/site.js
git diff --stat
```

Delete `designs/` afterwards if you no longer need the alternatives. Deploys
run only from `master`. While `designs/` is in the published tree, its pages
are reachable under `/designs/<name>/`, where they will not find their data,
because they are written to live at the root.
