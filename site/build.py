#!/usr/bin/env python3
"""Builds the site in docs/ (GitHub Pages, meridianbrowser.app) from site/.

  python3 site/build.py [--out DIR]

- site/pages/<name>.html become docs/<name>.html, with the header (site/nav/) and a canonical link.
- site/guides/<slug>.html are pages with a JSON header in a leading comment; each becomes
  docs/<slug>/index.html in the guide template.
- docs/sitemap.xml lists every page built.
- The home page gets its structured data: SoftwareApplication, and FAQPage from its Questions.

Edit site/, never the built pages in docs/ (the build overwrites them). Images and install.sh stay
hand-written in docs/.
"""

import argparse
import html
import json
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, 'site')
DOCS = os.path.join(ROOT, 'docs')
BASE = 'https://meridianbrowser.app/'


def url_of(name):
  """The page's address: index is the folder itself."""
  return BASE + ('' if name == 'index' else f'{name}.html')


def with_nav(text, home, space=''):
  """The page with the header (site/nav/) in place of its two marks: /*nav*/ in a style sheet and
  <!--nav--> in the body. `home` is the way to the landing page ('' on it), `space` the colour
  class the header starts with."""
  folder = os.path.join(ROOT, 'site', 'nav')
  markup = open(os.path.join(folder, 'nav.html'), encoding='utf-8').read().strip()
  values = {'home': home, 'top': home or '#top', 'far': home and ' far', 'class': ('nav ' + space).strip()}
  for k, v in values.items():
    markup = markup.replace('{{' + k + '}}', v)
  styles = open(os.path.join(folder, 'nav.css'), encoding='utf-8').read().strip()
  return text.replace('/*nav*/', styles).replace('<!--nav-->', markup)


def faq_items(text):
  """(question, answer) from the page's Questions, as plain text."""
  items = []
  qa = text[text.index('<div class="qa">'):]
  for m in re.finditer(r'<article[^>]*><h3>(.*?)</h3><p>(.*?)</p></article>', qa, re.S):
    plain = lambda s: html.unescape(re.sub(r'<[^>]+>', '', s)).strip()
    items.append((plain(m.group(1)), plain(m.group(2))))
  return items


def structured_data(text):
  app = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    'name': 'Meridian',
    'url': url_of('index'),
    'description': re.search(r'<meta name="description" content="([^"]*)"', text).group(1),
    'operatingSystem': 'macOS, Windows',
    'applicationCategory': 'BrowserApplication',
    'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'},
    'downloadUrl': 'https://github.com/Undermove/meridian-browser/releases/latest',
    'license': 'https://opensource.org/licenses/MIT',
    'image': BASE + 'screenshot.jpg',
    'sameAs': ['https://github.com/Undermove/meridian-browser'],
  }
  faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'inLanguage': 'en',
    'mainEntity': [{'@type': 'Question', 'name': q,
                    'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in faq_items(text)],
  }
  assert faq['mainEntity'], 'the home page has no Questions the build can read'
  blocks = [app, faq]
  return '\n'.join('<script type="application/ld+json">' + json.dumps(b, ensure_ascii=False) + '</script>'
                   for b in blocks)


def build_page(name, docs):
  text = open(os.path.join(SITE, 'pages', f'{name}.html'), encoding='utf-8').read()
  text = with_nav(text, '' if name == 'index' else './', 's0' if name == 'index' else '')
  head = f'<link rel="canonical" href="{url_of(name)}">\n<meta property="og:locale" content="en_US">'
  if name == 'index':
    head += '\n' + structured_data(text)
  text, n = re.subn(r'<link rel="canonical" href="[^"]*">', lambda m: head, text, count=1)
  assert n == 1, name
  out = os.path.join(docs, f'{name}.html')
  os.makedirs(os.path.dirname(out), exist_ok=True)
  open(out, 'w', encoding='utf-8').write(text)
  return [url_of(name)]


# Body sections take these colour worlds in turn (classes of the guide template). The hero has the
# guide's own, the section with the download is s0 and the closing one s7.
SPACES = ('s3', 's2', 's4', 's5', 's1', 's8')
# A guide's own colour world (its hero and its tile) unless its header sets `space`.
HERO = 's6'
# The longest poster line, in characters.
LINE = 16


def heading_lines(text, ends=False):
  """A heading as poster lines, [(text, bold)], broken between words. The last line is bold; with
  `ends`, the first one too. A heading can set its own breaks with | (and a bold line with *)."""
  if '|' in text:
    parts = text.split('|')
    return marked_lines(parts) if '*' in text else [(l, l is parts[-1]) for l in parts]
  lines, line = [], ''
  for word in text.split():
    if line and len(line) + 1 + len(word) > LINE:
      lines.append(line)
      line = word
    else:
      line = f'{line} {word}'.strip()
  lines.append(line)
  last = len(lines) - 1
  return [(l, i == last or (ends and i == 0)) for i, l in enumerate(lines)]


def marked_lines(lines):
  """Lines a guide lists itself (`h1_lines`): a leading * makes a line bold."""
  return [(l.lstrip('*'), l.startswith('*')) for l in lines]


def stretch(text, bold, alone):
  """The font width for a line, in percent. The page's script sizes every line to the column, so a
  longer or bolder line gets a narrower cut and the lines come out close in height. A heading of
  one line stays wide."""
  room = 1150 if alone else 820 if bold else 1250
  # 50 is the face's narrowest cut. At weight 900 its letters touch, so a bold line stops at 66.
  return max(66 if bold else 50, min(150, round(room / max(len(text), 1))))


# A letter of a title set in braces, `l{o}ve`, is shown as a beating heart with three cursors on it.
# The template draws a cursor with the two pseudo-elements of each span: an element of its own,
# set apart from the line, would read as a break in the word.
HEART = '<i class="heart"><span><span><span>\\1</span></span></span></i>'


def fit(tag, lines, anchor=''):
  # a space between the lines: read as text, the heading is still one sentence
  spans = ' '.join(f'<span class="l" style="--w:{stretch(re.sub(r"[{}]", "", t), bold, len(lines) == 1)};--g:{900 if bold else 300}">'
                   + re.sub(r'\{(.)\}', HEART, t) + '</span>' for t, bold in lines)
  return f'<{tag} class="fit"{anchor and f" id=\"{anchor}\""}>{spans}</{tag}>'


TONES = {'!': ' hot', '~': ' warn', '-': ' dim'}


def tiles(label):
  """A label as two tiles, a small one and a big one. The big one is the part with the number
  ("Oct 22": 22, "+30 days": +30), else the last word."""
  head, _, tail = label.rpartition(' ')
  if not head:
    return f'<b>{html.escape(label)}</b>'
  digit = lambda s: any(c.isdigit() for c in s)
  if digit(head) and not digit(tail):
    return f'<b>{html.escape(head)}</b> <i>{html.escape(tail)}</i>'
  return f'<i>{html.escape(head)}</i> <b>{html.escape(tail)}</b>'


def on_arc(i, n, hot=False):
  """Label i of n on the hero's arc: its angle on the half circle (180 is the left foot) and when
  the line being drawn reaches it, as a share of the draw. The line eases in and out like a sine
  (the template's `draw`), so the share is not the angle's. A label alone sits on top, unless it is
  the date that matters: that one is at the end, as it is among others, so most of the line is
  whole before it."""
  deg = (40 if hot else 90) if n == 1 else 140 - 100 * i / (n - 1)
  return deg, math.acos(1 - 2 * (180 - deg) / 180) / math.pi


def strike(labels):
  """For the arc's wrapper: where on the line the date that matters (!) sits, as a share of its
  length, and when the line gets there. The template breaks the line after that point and dims
  the hero at that moment. Nothing without such a date."""
  for i, label in enumerate(labels):
    if label.startswith('!'):
      deg, at = on_arc(i, len(labels), True)
      return f' style="--cut:{(180 - deg) / 180 * 100:.2f};--hit:{at:.2f}"'
  return ''


def arc(labels):
  """The labels on the hero's arc, left to right. The arc is a half circle of radius 520 in an
  1100 by 550 box (the template's svg), so a point at `deg` is at 50% + 47.27% * cos and
  100% - 94.55% * sin. A leading ! ~ or - sets a label's tone. The line draws itself when the page
  opens, and each label lands as it passes (--t)."""
  if not labels:
    return ''
  pins = []
  for i, label in enumerate(labels):
    deg, at = on_arc(i, len(labels), label.startswith('!'))
    tone = TONES.get(label[0], '')
    if tone:
      label = label[1:]
    left = 50 + 47.27 * math.cos(math.radians(deg))
    top = 100 - 94.55 * math.sin(math.radians(deg))
    pins.append(f'<li class="pin{tone}" style="left:{left:.2f}%;top:{top:.2f}%;--r:{90 - deg:.0f}deg;--t:{at:.2f}">'
                f'{tiles(label)}</li>')
  return '<ol class="pins">' + ''.join(pins) + '</ol>'


def sections(body, cta):
  """The guide's body as one colour world per <h2>: (html, sources, placed). The Sources list is
  returned apart, for the closing section. A section holding <!--cta--> gets the download button
  there (`placed`). A heading that ends in {#name} gets that id."""
  parts = re.split(r'<h2>(.*?)</h2>', body)
  chunks = [(None, parts[0])] + list(zip(parts[1::2], parts[2::2]))
  out, sources, placed, used = [], '', False, 0
  for title, content in chunks:
    content = content.strip()
    if not content:
      continue
    if 'class="sources"' in content:
      sources = f'<h2>{title}</h2>\n{content}'
      continue
    if '<!--cta-->' in content:
      content = content.replace('<!--cta-->', cta)
      colour, placed = 's0', True
    else:
      colour = SPACES[used % len(SPACES)]
      used += 1
    wide = ' wide' if re.search(r'class="(?:timeline|tablewrap|levels)"', content) else ''
    # `<h2>Title {#place}</h2>`: the heading's id, for a link to that part of the page
    anchor = re.search(r'\s*\{#([\w-]+)\}$', title or '')
    if anchor:
      title = title[:anchor.start()]
    head = fit('h2', heading_lines(title), anchor.group(1) if anchor else '') if title else ''
    out.append(f'<section class="space {colour}{wide}"><div class="in">{head}<div class="tx">{content}</div></div></section>')
  return '\n'.join(out), sources, placed


# A guide's tile icon, by the name its header gives as `icon`: one path in a 24 by 24 box. The
# template fills it and draws its edge 2.1 wide in the same colour, so a shape comes out a unit
# bigger on every side with round corners, and a bare line is a bar. It is drawn twice: first as
# its own shadow, 1.4 down and to the right. Keep shapes within 3.5..19 so the shadow fits.
ICONS = {
  # a half sun on the horizon, three rays
  'sunset': 'M6.5 14.6a5.5 5.5 0 0 1 11 0zM4 18.4h15M12 4.4v1.4M5.4 7.4l1.2 1.2M18.6 7.4l-1.2 1.2',
  # a lid and a box with a slot (the inner shape is a hole)
  'box': 'M4.2 4.6h14.6v2.6H4.2zM5.4 10.6h12.2v7.8H5.4zM8.4 12.3h6.2v3.6H8.4z',
  'bolt': 'M13 3.6L5.6 13.2h5.2l-1.2 7 7.8-9.8h-5.3z',
  # a canvas with a round hole, on two legs
  'easel': 'M4.6 5h13.8v8.4H4.6zM8.6 9.2a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0-5.8 0zM7.8 15.2l-1.4 4.4M15.2 15.2l1.4 4.4',
  # an arrow into a door
  'move': 'M3.6 11.5h6.2M7.2 8.2l3.3 3.3-3.3 3.3M14 4.6h3.8a1 1 0 0 1 1 1v11.8a1 1 0 0 1-1 1H14z',
  'windows': 'M5 5h4.2v4.2H5zM14 5h4.2v4.2H14zM5 14h4.2v4.2H5zM14 14h4.2v4.2H14z',
  # three tabs down the side of a page
  'sidebar': 'M4.8 5.6h3.2M4.8 11.5h3.2M4.8 17.4h3.2M13 5.6h5.4v11.8H13z',
  # a prompt: > and _ (the > goes back along itself, so it has no inside to fill)
  'terminal': 'M4.8 6.6l5.8 4.9-5.8 4.9 5.8-4.9zM13 17.4h6',
  # three bars to compare
  'table': 'M4.9 12.4h2.4v6H4.9zM10.5 5.2h2.4v13.2h-2.4zM16.1 9h2.4v9.4h-2.4z',
  'pin': 'M8.6 3.8h6.4l-.9 6 3 3.4H6.5l3-3.4zM11.8 14.6v5.2',
}


def icon(name):
  if not name:
    return ''
  shape = ICONS[name]
  return (f'<svg viewBox="0 0 24 24" aria-hidden="true"><path class="f" transform="translate(1.4 1.4)" d="{shape}"/>'
          f'<path d="{shape}"/></svg>')


# A drawing in the hero, by the name a guide's header gives as `figure`. The template styles each
# by its class.
FIGURES = {
  # four window panes, inside the arc
  'panes': '<i></i><i></i><i></i><i></i>',
}
# What never gets in (the `shield` figure): each flies at the arc and bounces off. Only what the
# privacy page itself says there is none of.
SHIELD = ('Telemetry', 'Accounts', 'Our servers', 'Data sales', 'Tracking')
# What rides along the arc from Arc to Meridian (the `ride` figure).
RIDE = ('Spaces', 'Pinned tabs', 'Folders', 'Logins', 'Passwords', 'History')


# The browsers the comparison sets side by side (the `lanes` figure): ours, then its table's rows.
# Each with its own icon, from the guide's folder.
LANES = (('Meridian', '../icon.png'), ('Zen', '../browsers/zen.svg'), ('Dia', '../browsers/dia.png'),
         ('Ardia', '../browsers/ardia.png'), ('Crest', '../browsers/crest.png'), ('Yab', '../browsers/yab.png'))
# The lanes' script: data-n is the lane under the pointer and the tile's angle (--a) goes to the
# pointer's own, about the arc's centre (where the list is). Both stay when the pointer goes.
# The angle is eased here, a frame at a time, and not by a transition of --a: a transition starts
# again at every move of the pointer, and where that holds it back the tile stands still until the
# pointer rests. While the template's --arm is 0 (the tile just coming up, or no motion wanted)
# the angle is the pointer's at once.
LANES_JS = '''<script>
{
  const fig = document.querySelector('.fig.lanes'), ul = fig.querySelector('ul');
  let at = 0, to = 0, busy = 0;
  const glide = () => {
    at += (to - at) * 0.4;
    if (Math.abs(to - at) < 0.05) at = to;
    ul.style.setProperty('--a', `${at}deg`);
    busy = at === to ? 0 : requestAnimationFrame(glide);
  };
  for (const hit of fig.querySelectorAll('.hit')) hit.addEventListener('pointermove', (e) => {
    const lane = hit.parentNode, o = ul.getBoundingClientRect();
    ul.dataset.n = [...lane.parentNode.children].indexOf(lane);
    to = Math.atan2(e.clientX - o.left, o.top - e.clientY) * 180 / Math.PI;
    if (getComputedStyle(fig).getPropertyValue('--arm') === '0') at = to;
    if (!busy) glide();
  });
}
</script>'''


def lanes():
  """The arc as a track's bend, a lane per browser: the outer lane lies where the arc's rail is
  (its outer edge at radius 537), each lane 17 wide and 4 from the next, so the innermost stays
  clear of the title. Each is a wall, a face and a light that runs along it. Over each lane lie
  an unseen path for the pointer. The names are rows of one tile's window: the script says which
  lane and what angle the pointer is at, and the template puts the tile there."""
  out = ''
  for i in range(len(LANES)):
    r = 528.5 - 21 * i
    d = f'M{550 - r:g} 550a{r:g} {r:g} 0 0 1 {2 * r:g} 0'
    out += (f'<g style="--n:{i}"><path class="w" pathLength="100" d="{d}" transform="translate(0 6)"/>'
            f'<path class="f" pathLength="100" d="{d}"/><path class="run" pathLength="100" d="{d}"/><path class="hit" d="{d}"/></g>')
  names = ''.join(f'<i><em><img src="{src}" alt="" width="96" height="96">{n}</em></i>' for n, src in LANES)
  return f'<svg viewBox="0 0 1100 550" fill="none">{out}</svg><ul><li><span><b>{names}</b></span></li></ul>{LANES_JS}'


def figure(name):
  if not name:
    return ''
  if name == 'ride':
    cars = ''.join(f'<div class="car" style="--n:{i}"><span>{w}</span></div>' for i, w in enumerate(RIDE))
    inner = f'<div class="car end from"><span>Arc</span></div>{cars}<div class="car end to"><span>Meridian</span></div>'
  elif name == 'lanes':
    inner = lanes()
  elif name == 'shield':
    # spread over the top of the arc, 21 degrees apart: a glow on the arc for each, then the tiles
    at = [f'--n:{i};--a:{21 * i - 21 * (len(SHIELD) - 1) // 2}deg' for i in range(len(SHIELD))]
    inner = ''.join(f'<b style="{a}"></b>' for a in at)
    inner += ''.join(f'<div style="{a}"><i><span>{w}</span></i></div>' for a, w in zip(at, SHIELD))
  else:
    inner = FIGURES[name]
  return f'<div class="fig {name}" aria-hidden="true">{inner}</div>'


MODIFIERS = {'⇧': 'shift', '⌘': 'command', '⌥': 'option', '⌃': 'control'}


def chord(m):
  text = m.group(1)
  mac = re.fullmatch(f'([{"".join(MODIFIERS)}]+)(.+)', text)
  if mac:
    keys = ''.join(f'<kbd class="m" title="{MODIFIERS[c]}">{c}</kbd>' for c in mac.group(1)) + f'<kbd>{mac.group(2)}</kbd>'
  else:
    parts = re.split(r'\+(?=.)', text)
    if len(parts) < 2:
      return m.group(0)
    keys = '<i>+</i>'.join(f'<kbd>{p}</kbd>' for p in parts)
  return f'<kbd class="chord">{keys}</kbd>'


# A shortcut becomes a key per press, nested in its <kbd>. The text stays the same, pluses and all.
def chords(body):
  return re.sub(r'<kbd>([^<]+)</kbd>', chord, body)


def read_guide(path):
  text = open(path, encoding='utf-8').read()
  m = re.match(r'\s*<!--(.*?)-->\s*', text, re.S)
  return json.loads(m.group(1)), text[m.end():]


def guide_url(slug):
  return f'{BASE}{slug}/'


def build_guide(slug, template, guides, docs, root=False):
  """A guide, site/guides/<slug>.html, as docs/<slug>/index.html. With `root`, a page of the site's
  root written as a guide (the privacy page): site/pages/<slug>.html as docs/<slug>.html, where
  the template's ways up (../) are ways across (./). It is no guide and gets no tile."""
  folder, up = ('pages', './') if root else ('guides', '../')
  meta, body = read_guide(os.path.join(SITE, folder, slug + '.html'))
  url = url_of(slug) if root else guide_url(slug)
  related = '\n'.join(f'<li><a class="tile {g.get("space", HERO)}" href="{up}{g["slug"]}/">{icon(g.get("icon"))}'
                      f'{html.escape(g["nav"])}</a></li>' for g in guides if g['slug'] != slug)
  space = {g['slug']: g.get('space', HERO) for g in guides}.get(slug, meta.get('space', HERO))
  # The template's download button, between its marks. A body that marks a place for it gets it
  # there, and the template's section for it is dropped.
  cta = re.search(r'<!--cta-->(.*?)<!--/cta-->', template, re.S)
  assert cta, slug
  # `<!--part:name-->` in a guide's body: the contents of site/parts/name.html, a piece kept in a
  # file of its own
  # (before the parts go in: a preview draws its own keys)
  body = chords(body)
  body = re.sub(r'<!--part:([\w-]+)-->',
                lambda m: open(os.path.join(SITE, 'parts', m.group(1) + '.html'), encoding='utf-8').read().strip(), body)
  body, sources, placed = sections(body, cta.group(1))
  page = with_nav(template, up, '{{space}}').replace('"../', f'"{up}')
  if placed:
    page = re.sub(r'<!--band-->.*?<!--/band-->\n', '', page, flags=re.S)
  page = re.sub(r'<!--/?(?:band|cta)-->', '', page)
  values = {
    'title': html.escape(meta['title']),
    'description': html.escape(meta['description'], quote=True),
    'og_image': BASE + meta.get('og_image', 'screenshot.jpg'),
    'url': url,
    'h1': fit('h1', marked_lines(meta['h1_lines']) if 'h1_lines' in meta else heading_lines(meta['h1'], ends=True)),
    'lede': meta.get('lede', ''),
    'space': space,
    'arc': arc(meta.get('arc', [])),
    'strike': strike(meta.get('arc', [])),
    'figure': figure(meta.get('figure')),
    'sections': body,
    'sources': sources,
    'related': related,
    'updated': meta.get('updated', ''),
  }
  for k, v in values.items():
    page = page.replace('{{' + k + '}}', v)
  assert '{{' not in page, slug
  out = os.path.join(docs, slug + '.html' if root else os.path.join(slug, 'index.html'))
  os.makedirs(os.path.dirname(out), exist_ok=True)
  open(out, 'w', encoding='utf-8').write(page)
  return url


def main(argv=None):
  parser = argparse.ArgumentParser(description='Builds the site from site/.')
  parser.add_argument('--out', help='the folder to build into (default: docs/)')
  # DOCS is read at call time: tests patch it.
  docs = parser.parse_args(argv).out or DOCS
  urls = []
  for name in ('index', 'changelog'):
    urls += build_page(name, docs)
  guides_dir = os.path.join(SITE, 'guides')
  template = open(os.path.join(SITE, 'guide_template.html'), encoding='utf-8').read()
  guides = []
  for p in sorted(p for p in os.listdir(guides_dir) if p.endswith('.html')):
    slug = os.path.splitext(p)[0]
    meta, _ = read_guide(os.path.join(guides_dir, p))
    guides.append({'slug': slug, 'nav': meta.get('nav', meta['h1']), 'order': meta.get('order', 99),
                   'space': meta.get('space', HERO), 'icon': meta.get('icon')})
  guides.sort(key=lambda g: g['order'])
  for g in guides:
    urls.append(build_guide(g['slug'], template, guides, docs))
  urls.append(build_guide('privacy', template, guides, docs, root=True))
  sitemap = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
  sitemap += [f'  <url><loc>{u}</loc></url>' for u in urls]
  sitemap.append('</urlset>')
  open(os.path.join(docs, 'sitemap.xml'), 'w').write('\n'.join(sitemap) + '\n')
  print('\n'.join(urls))


if __name__ == '__main__':
  main()
