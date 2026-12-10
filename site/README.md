# The site's sources

meridianbrowser.app is served from `docs/` (GitHub Pages). Most of its pages are built:

    python3 site/build.py

To build and preview it at http://localhost:8000/, run `npm run serve` (`site/serve.mjs`). It rebuilds when a file in `site/` changes and reloads the open pages; a change to a hand-written file in `docs/` reloads them too. A failed build is printed and the last good pages stay up.

- `pages/<name>.html` (the home page `index.html`, `changelog.html`) become `docs/<name>.html`, with the header and a canonical link. `changelog.html` holds both languages (`<span lang="en">…</span><span lang="ru">…</span>`, in a script's strings too): the build makes `docs/changelog.html` (English) and `docs/ru/changelog.html` (Russian) from it, with hreflang links. The Russian page's head is `RU_META` in `build.py`. The home page is English only; the Russian pages link to it.
- `pages/privacy.html` is written as a guide (see below) and built with `guide_template.html` into `docs/privacy.html`, at the site's root: the template's links up (`../`) become links across (`./`). It is not a guide: it has no tile under "More guides". Keep its sentences the policy's own. The home page also gets SoftwareApplication and FAQPage structured data from its Questions.
- `nav/nav.html` and `nav/nav.css` are the header of every page. The build puts them in place of a page's two marks: `/*nav*/` in its style sheet and `<!--nav-->` in its body. It fills in the way back to the landing page, the words in the page's language (`NAV_WORDS` in `build.py`) and a link to the page in the other language, where there is one. Change the header there, never in one page. The header takes its colours from `--ink` and `--bg`. It floats with no ground while the page's script keeps `kin` on `<html>` (the landing page's scrolling mode; the guides set it on the same media query); without it, it is a band.
- `guides/<slug>.html`: guides, each starting with a JSON comment (title, description, h1…). Each becomes `docs/<slug>/index.html` in `guide_template.html`. A Russian version in `guides/ru/<slug>.html` becomes `docs/ru/<slug>/index.html`, and the two link to each other. Write it as the English guide is written, links and all (`../windows/`, `../icon.png`): the build keeps a link to another Russian guide next to it and sends the rest (the home page, the images, a guide with no Russian version) one folder up. A Russian guide takes its English guide's colour and icon; the template's own words in Russian are `GUIDE_RU` in `build.py`.
- Every guide, and the privacy page, also gets a Markdown version next to it: `docs/<slug>/index.md` (`docs/ru/<slug>/index.md`, `docs/privacy.md`). `build.py` makes it from the guide's source body with a small converter (`Markdown`, built on `html.parser`; `to_markdown()`): the h1, the lede, the body with its parts in place, then the "updated" line. Links come out absolute, as the page's own links resolve. The template links the file in its head (`rel="alternate" type="text/markdown"`) and its "Copy page" button, under the lede, fetches it and copies it to the clipboard. A mockup part (a `<figure>`) is replaced by a one-line note. `docs/llms.txt` says all this in a line, by hand.
- `parts/<name>.html` is a piece of a guide kept in a file of its own, put in where the guide's body says `<!--part:name-->`. A Russian guide takes `parts/ru/<name>.html` if there is one (the parts show the browser, whose words are English; only what they say about it is translated). `agent-ask` is a preview of the browser to try: an agent's question and what follows each answer, done with radio buttons and styles in the template, no script. `context-insights` is a mockup of the Workbench with Context Insights open, built on the same styles.
- `docs/sitemap.xml` lists all of them.

### What a guide can set

The template (`guide_template.html`) is the landing page's design: the title under an arc, then one colour world per `<h2>`. A guide's JSON header may add:

- `space`: the guide's own colour (`s0`…`s8`, the template's classes), for its hero and its tile under "More guides". The default is `s6`.
- `icon`: the drawing on the guide's tile under "More guides", a name from `ICONS` in `build.py` (add a path there for a new one). Without it the tile has none.
- `arc`: labels on the hero's arc, left to right, such as dates. Start a label with `!` for the one that matters (red: it lands with a hit, and the arc's line is broken after it), `~` for a warning (yellow), `-` for a muted one. The arc is a timeline: put dates on it, nothing else. Without `arc` the arc is bare.
- `figure`: a drawing in the hero, styled by its class in the template. `panes` is four loose window panes inside the arc (`FIGURES` in `build.py`). `ride` puts tiles on the arc that travel from an "Arc" tile to a "Meridian" one: what the import brings (`RIDE` in `build.py`, in each language). `shield` sets tiles round the arc that fly at it and bounce off, one after another: what never gets in (`SHIELD` in `build.py`, the privacy page's). `lanes` draws the arc as six lanes of a track, one a browser, and a lane pointed at shows its browser's icon and name on a tile that springs up and slides along the lane under the pointer (the figure's own small script reads the pointer's angle and lane). From lane to lane the one tile stays up and goes over: it leans across, the names roll through its window and its colour changes (`LANES` in `build.py`).
- `h1`: the page's title.
- `nav`: the name on the guide's tile under the other guides, when a catchier one than the title fits. Without it the tile carries the title.
- `h1_lines`: the title's lines, when the automatic breaks read badly. Start a line with `*` to make it bold. A letter in braces, `l{o}ve`, is drawn as a beating heart with three named cursors on it.

In the body:

- `<h2>Title {#name}</h2>` gives the heading that id, for a link to that part of the page.
- `<h2>What you|lose</h2>`: a `|` sets the heading's line breaks, and a `*` after one makes that line bold. Without it, lines break between words and the last one is bold.
- `<!--cta-->` puts the download button at that place, and the section takes the download's colour. Without it the button gets a section of its own after the body.
- `<ul class="timeline">` is a rail of dated stops. A date is a big number with its small words around it: `<li><b><small>October</small> 22 <small>2026</small></b>text</li>`. `class="end"` on an item marks the stop the rest lead to; the rail after it is dashed. `<ul class="lost">` is a card for each thing that goes away: `<li><b>name</b><em>what to do</em><span>detail</span></li>`, the name struck out. `<ul class="gone">` is a row of struck-out names.
- `<ul class="feats">` is a card a feature, two to a row: `<li><b>name</b><span>words</span><span class="keys"><kbd>Ctrl+T</kbd></span></li>`. The keys are optional. Keep a name to a word or two: it stays on one line. Where several products each have their own answer, put `<dl class="who"><dt>Dia</dt><dd>its answer</dd>…</dl>` in place of the `<span>`: a line a product. `<b><img class="logo" src="../browsers/zen.svg" alt="" width="96" height="96">Zen</b>` puts a product's own icon before the title (the icons are in `docs/browsers/`, each from that product's site). The same `<img class="logo">` stands before a product's name in a comparison table's first cell. A cell that answers per system is `<dl class="sys"><dt>Mac</dt><dd><b class="yes">Yes</b> <small>Apple silicon</small></dd>…</dl>`: the names stand in a column beside their answers. In a table, `<b class="yes">Yes</b>` is a ticked chip, `<i class="ns">Not stated</i>` a dashed one, `<i class="no">No</i>` a dimmed word, `<span class="tags"><i>Spaces</i><i>Folders</i></span>` a list of things as tags (keep one order down a column), and a `<small>` straight after any of these is a note on a line of its own. `<span class="pair"><b class="yes">Yes</b><small>MIT</small></span>` puts a word (a licence) under its chip, from the chip's left edge. `<li class="i-key">` puts an icon before the title: `spaces`, `pin`, `star`, `key`, `card`, `clock`, `bolt`, `puzzle`, `pie`, `back`, `target`, `ask` or `box` (the template has them).
- `<ol class="levels">` is a row of cards from least to most, each with a meter that fills up along the row: `<li><b>Off</b><em>Default</em><span>words</span></li>` (the `<em>` tag is optional). Its section takes the whole width.
- `<ol class="steps">` is a checklist to tick off, one dark card: `<li><label><input type="checkbox"><span>words</span></label></li>`. Each step's number is a key that goes down into a tick. Nothing is saved.
- `<blockquote class="quote"><b>the question</b><p>the answer</p><cite>who</cite></blockquote>` sets someone's own words as a dark card, the answer in the poster face. The template adds the quote marks.
- `<p class="slip"><b>tag</b>words</p>` is a slip for a thing to keep in mind, its tag stuck over the top edge.
- `<ul class="paths">` shows where to click, a card per system: `<li><b>macOS</b><span class="path"><kbd>Arc</kbd> › <kbd>Settings…</kbd></span></li>`. The last `<kbd>` is the one to press. A card can hold a plain `<span>` instead of a path.
- `<ul class="moves">` is a loose handful of tiles (what comes along). `<ul class="links">` sets each link as a card the full row wide, with an arrow key; a `<p class="ask">` before it is a small tag stuck over the first card's corner.
- `<kbd>⇧⌘E</kbd>` or `<kbd>Ctrl+Shift+E</kbd>`: the build draws a shortcut as a key per press (`chords` in `build.py`), and the keys go down in order. Write it as one `<kbd>`; a menu item or a single key stays as it is. A part's own keys aren't touched.
- `<span class="os"><svg …/>macOS</span>` keeps a system's icon and its name on one line, the icon in the text's colour.
- `<a class="next" href="…">` after a sentence puts the link on a line of its own. Leave out the full stop after it.
- The list with `class="sources"`, and its heading, move to the closing section, next to the header's `updated` note.

The headings are sized in the browser to fill their column, by the template's script. Anybody, Instrument Sans and DM Mono have no Cyrillic, so the Russian pages load Roboto Flex in their place (DM Mono still sets the Latin labels).

Edit the files here and run the build; don't edit the built pages in `docs/`. The images and `install.sh` are hand-written in `docs/`. So are the redirects at old addresses, each a `noindex` page that sends on: `docs/ru/index.html`, the old Russian home page's address, goes to the English home page. So is `docs/arc-alternatives-spaces/index.html`, the old address of the spaces guide, merged into `arc-alternatives`: a `noindex` redirect there. And `docs/vertical-tabs-windows/index.html`, merged into `windows` the same way. So is `docs/demo/plain.html`: a deliberately plain page (browser-default styles, `noindex`, not in the sitemap) that the browser's "Give this site a new look" card opens. Keep it plain and keep its address.

## Tests

    npm run test:site

It runs three suites, and each fails below 100% coverage:

- `npm run test:py`: pytest for `build.py` and `lab/build_artifact.py` (`tests/site/py/`), line and branch coverage. A golden test builds into a temp folder and compares it byte for byte with `docs/`, so commit the rebuilt `docs/` with any change to `site/`.
- `npm run test:node`: `node:test` for the lab tools, `serve.mjs` and the `serve`/`lab` scripts (`tests/site/node/`).
- `npm run test:web`: Playwright on the built `docs/index.html` and the lab pages (`tests/site/web/`). It covers every inline `<script>` line, using V8 coverage (`tests/site/web/coverage.mjs`). `tests/site/web/coverage-exclusions.json` lists the few lines allowed to stay missed, each with the reason. Tests never reach the network: every request off 127.0.0.1 is blocked unless a test answers it.

To check that the tests catch a change, run them against a mutant: `MUTANT='{"file":"docs/index.html","from":"a < b","to":"a <= b"}' npx playwright test <specs>`. It serves the changed page in place of the file (`from` must occur once) and never writes to disk. The raw coverage files start with the spec's name, so you can see which specs run a line.

The first run needs Playwright's Chromium (`npx playwright install chromium`) and [uv](https://docs.astral.sh/uv/).

## The design lab

`lab/` is a design lab: landing page concepts to compare, one self-contained file each, with `lab/index.html` to flip between them and the current page. Run `npm run lab` and open http://localhost:8010/site/lab/. It is not built into `docs/`. To share it, `python3 site/lab/build_artifact.py <out dir>` lays it out as one artifact (pages plus the images they use) and prints the files to publish beside `index.html`.
