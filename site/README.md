# The site's sources

meridianbrowser.app is served from `docs/` (GitHub Pages). Most of its pages are built:

    python3 site/build.py

To build and preview it at http://localhost:8000/, run `npm run serve` (`site/serve.mjs`). It rebuilds when a file in `site/` changes and reloads the open pages; a change to a hand-written file in `docs/` reloads them too. A failed build is printed and the last good pages stay up.

- `pages/changelog.html` holds both languages (`<span lang="en">…</span><span lang="ru">…</span>`). The build makes `docs/changelog.html` (English) and `docs/ru/changelog.html` (Russian) from it, with hreflang and canonical links. `pages/index.html`, the home page, is English only; the Russian pages link to it. It also gets SoftwareApplication and FAQPage structured data from its Questions.
- `pages/privacy.html` becomes `docs/privacy.html`, English only.
- `nav/nav.html` and `nav/nav.css` are the header of every page. The build puts them in place of a page's two marks: `/*nav*/` in its style sheet and `<!--nav-->` in its body. It fills in the way back to the landing page, the words in the page's language and a link to the page in the other language. Change the header there, never in one page. The header takes its colours from `--ink` and `--bg`. It floats with no ground while the page's script keeps `kin` on `<html>` (the landing page's scrolling mode; the guides set it on the same media query); without it, it is a band.
- `guides/<slug>.html`: English guides, each starting with a JSON comment (title, description, h1…). Each becomes `docs/<slug>/index.html` in `guide_template.html`. A Russian version in `guides/ru/<slug>.html` becomes `docs/ru/<slug>/index.html`, and the two link to each other.
- `parts/<name>.html` is a piece every language's version of a guide shows alike, put in where the guide's body says `<!--part:name-->`. `agent-ask` is a preview of the browser to try: an agent's question and what follows each answer, done with radio buttons and styles in the template, no script.
- `docs/sitemap.xml` lists all of them.

### What a guide can set

The template (`guide_template.html`) is the landing page's design: the title under an arc, then one colour world per `<h2>`. A guide's JSON header may add:

- `space`: the guide's own colour (`s0`…`s8`, the template's classes), for its hero and its tile under "More guides". The default is `s6`. A Russian version takes the English guide's.
- `icon`: the drawing on the guide's tile under "More guides", a name from `ICONS` in `build.py` (add a path there for a new one). Without it the tile has none. A Russian version takes the English guide's.
- `arc`: labels on the hero's arc, left to right, such as dates. Start a label with `!` for the one that matters (red: it lands with a hit, and the arc's line is broken after it), `~` for a warning (yellow), `-` for a muted one. The arc is a timeline: put dates on it, nothing else. Without `arc` the arc is bare.
- `figure`: a drawing in the hero, styled by its class in the template. `panes` is four loose window panes inside the arc (`FIGURES` in `build.py`). `ride` puts tiles on the arc that travel from an "Arc" tile to a "Meridian" one: what the import brings (`RIDE` in `build.py`, in each language). A Russian guide names its own.
- `h1_lines`: the title's lines, when the automatic breaks read badly. Start a line with `*` to make it bold. A letter in braces, `l{o}ve`, is drawn as a beating heart with three named cursors on it.

In the body:

- `<h2>Title {#name}</h2>` gives the heading that id, for a link to that part of the page.
- `<h2>What you|lose</h2>`: a `|` sets the heading's line breaks, and a `*` after one makes that line bold. Without it, lines break between words and the last one is bold.
- `<!--cta-->` puts the download button at that place, and the section takes the download's colour. Without it the button gets a section of its own after the body.
- `<ul class="timeline">` is a rail of dated stops. A date is a big number with its small words around it: `<li><b><small>October</small> 22 <small>2026</small></b>text</li>`. `class="end"` on an item marks the stop the rest lead to; the rail after it is dashed. `<ul class="lost">` is a card for each thing that goes away: `<li><b>name</b><em>what to do</em><span>detail</span></li>`, the name struck out. `<ul class="gone">` is a row of struck-out names.
- `<ul class="feats">` is a card a feature, two to a row: `<li><b>name</b><span>words</span><span class="keys"><kbd>Ctrl+T</kbd></span></li>`. The keys are optional. Keep a name to a word or two: it stays on one line. `<li class="i-key">` puts an icon before the title: `spaces`, `pin`, `star`, `key`, `card`, `clock`, `bolt` or `puzzle` (the template has them).
- `<ol class="levels">` is a row of cards from least to most, each with a meter that fills up along the row: `<li><b>Off</b><em>Default</em><span>words</span></li>` (the `<em>` tag is optional). Its section takes the whole width.
- `<ol class="steps">` is a checklist to tick off, one dark card: `<li><label><input type="checkbox"><span>words</span></label></li>`. Each step's number is a key that goes down into a tick. Nothing is saved.
- `<blockquote class="quote"><b>the question</b><p>the answer</p><cite>who</cite></blockquote>` sets someone's own words as a dark card, the answer in the poster face. The template adds the quote marks.
- `<p class="slip"><b>tag</b>words</p>` is a slip for a thing to keep in mind, its tag stuck over the top edge.
- `<ul class="paths">` shows where to click, a card per system: `<li><b>macOS</b><span class="path"><kbd>Arc</kbd> › <kbd>Settings…</kbd></span></li>`. The last `<kbd>` is the one to press. A card can hold a plain `<span>` instead of a path.
- `<ul class="moves">` is a loose handful of tiles (what comes along). `<ul class="links">` sets each link as a card the full row wide, with an arrow key; a `<p class="ask">` before it is a small tag stuck over the first card's corner.
- `<span class="os"><svg …/>macOS</span>` keeps a system's icon and its name on one line, the icon in the text's colour.
- `<a class="next" href="…">` after a sentence puts the link on a line of its own. Leave out the full stop after it.
- The list with `class="sources"`, and its heading, move to the closing section, next to the header's `updated` note.

The headings are sized in the browser to fill their column, by the template's script. Anybody, Instrument Sans and DM Mono have no Cyrillic, so the Russian guides load Roboto Flex.

Edit the files here and run the build; don't edit the built pages in `docs/`. The images and `install.sh` are hand-written in `docs/`. So is `docs/ru/index.html`, the old Russian home page's address: a `noindex` redirect to the English home page. So is `docs/arc-alternatives-spaces/index.html`, the old address of the spaces guide, merged into `arc-alternatives`: a `noindex` redirect there. And `docs/vertical-tabs-windows/index.html`, merged into `windows` the same way. So is `docs/demo/plain.html`: a deliberately plain page (browser-default styles, `noindex`, not in the sitemap) that the browser's "Give this site a new look" card opens. Keep it plain and keep its address.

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
