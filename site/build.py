#!/usr/bin/env python3
"""Builds the site in docs/ (GitHub Pages, meridianbrowser.app) from site/.

  python3 site/build.py [--out DIR]

- site/pages/<name>.html become docs/<name>.html, with the header (site/nav/) and a canonical link.
  changelog.html holds both languages, <span lang="en">…</span><span lang="ru">…</span>: it becomes
  docs/changelog.html and docs/ru/changelog.html, with hreflang links and the header's language switch.
  The home page is English only.
- site/guides/<slug>.html are pages with a JSON header in a leading comment; each becomes
  docs/<slug>/index.html in the guide template. A Russian version, site/guides/ru/<slug>.html,
  becomes docs/ru/<slug>/index.html, and the two link to each other.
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
from html.parser import HTMLParser
from urllib.parse import urljoin

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, 'site')
DOCS = os.path.join(ROOT, 'docs')
BASE = 'https://meridianbrowser.app/'


# The head of the Russian changelog (the English one is in the page itself).
RU_META = {
  'title': 'Что нового в Meridian',
  'description': 'Что нового в каждой версии Meridian, браузера с открытым кодом на замену Arc.',
  'og_title': 'Что нового в Meridian',
  'og_description': 'Все релизы Meridian: новые функции с картинками и исправления.',
}


def url_of(name, lang='en'):
  """The page's address: index is the folder itself."""
  return BASE + ('ru/' if lang == 'ru' else '') + ('' if name == 'index' else f'{name}.html')


def strip_lang(text, keep):
  """Keeps one language: drops <span lang="other">…</span> (nested spans and all) and unwraps
  <span lang="keep">…</span>."""
  out = []
  i = 0
  opener = re.compile(r'<span lang="(en|ru)">')
  tags = re.compile(r'<span\b[^>]*>|</span>')
  while True:
    m = opener.search(text, i)
    if not m:
      out.append(text[i:])
      break
    out.append(text[i:m.start()])
    # its closing tag: count the spans opened inside
    depth, j = 1, m.end()
    while depth:
      t = tags.search(text, j)
      if not t:
        raise ValueError(f'unclosed <span lang> at {m.start()}')
      depth += -1 if t.group() == '</span>' else 1
      j = t.end()
    if m.group(1) == keep:
      out.append(strip_lang(text[m.end():t.start()], keep))
    i = j
  return ''.join(out)


def relocate(text, siblings, up):
  """A Russian page's links, written as if it were the English one: they lead to the English
  pages, one folder up, save those to the Russian pages next to it (`siblings`, a pattern for the
  link's value). `up` is the English page's way up ('../' in a guide, '' at the root); links that
  already go further up stay."""
  def fix(m):
    attr, value = m.group(1), m.group(2)
    if not value.startswith(up):
      return m.group(0)
    rest = value[len(up):]
    # at the root, a fragment or nothing is the page itself; in a guide, after ../, the home page's
    if (rest.startswith('../') or re.match(r'[a-z][a-z0-9+.-]*:|/', rest) or siblings.match(rest)
        or not up and rest[:1] in ('#', '')):
      return m.group(0)
    rest = '' if rest in ('./', '.') else rest.removeprefix('./')
    return f'{attr}="{up}../{rest}"'
  return re.sub(r'\b(href|src)="([^"]*)"', fix, text)


def siblings(slugs):
  """The pages a Russian page links to in Russian: the changelog and the guides with a Russian version."""
  return re.compile(r'^(?:changelog\.html|(?:' + '|'.join(map(re.escape, slugs)) + r')/)(?:#.*)?$')


# The header's words.
NAV_WORDS = {
  'en': {'main': 'Main', 'install': 'Install', 'faq': 'Questions', 'go': 'Download'},
  'ru': {'main': 'Главное', 'install': 'Установка', 'faq': 'Вопросы', 'go': 'Скачать'},
}


def with_nav(text, home, space='', lang='en', other=''):
  """The page with the header (site/nav/) in place of its two marks: /*nav*/ in a style sheet and
  <!--nav--> in the body. `home` is the way to the landing page ('' on it), `space` the colour
  class the header starts with, `lang` the page's language and `other` the address of the page in
  the other language, if there is one: the header links to it."""
  folder = os.path.join(ROOT, 'site', 'nav')
  markup = open(os.path.join(folder, 'nav.html'), encoding='utf-8').read().strip()
  to = 'en' if lang == 'ru' else 'ru'
  switch = other and (f'\n    <a class="lang-link" href="{other}" hreflang="{to}">'
                      f'{"English" if to == "en" else "Русский"}</a>')
  values = dict(NAV_WORDS[lang], home=home, top=home or '#top', far=home and ' far', switch=switch,
                **{'class': ('nav ' + space).strip()})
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


def set_meta(text, key, name, content):
  pattern = re.compile(rf'(<meta {key}="{re.escape(name)}" content=")[^"]*(">)')
  assert pattern.search(text), name
  return pattern.sub(lambda m: m.group(1) + html.escape(content, quote=True) + m.group(2), text, count=1)


def alternates(en, ru):
  return (f'\n<link rel="alternate" hreflang="en" href="{en}">'
          f'\n<link rel="alternate" hreflang="ru" href="{ru}">'
          f'\n<link rel="alternate" hreflang="x-default" href="{en}">')


def build_page(name, docs, slugs=()):
  """docs/<name>.html, and docs/ru/<name>.html when the page holds Russian (the changelog).
  `slugs` are the guides with a Russian version, which the Russian page links to in Russian."""
  source = open(os.path.join(SITE, 'pages', f'{name}.html'), encoding='utf-8').read()
  both = name != 'index'
  built = []
  for lang in ('en', 'ru') if both else ('en',):
    text = strip_lang(source, lang)
    other = url_of(name, 'en' if lang == 'ru' else 'ru') if both else ''
    text = with_nav(text, '' if name == 'index' else './', 's0' if name == 'index' else '', lang, other)
    head = f'<link rel="canonical" href="{url_of(name, lang)}">'
    if both:
      head += alternates(url_of(name), url_of(name, 'ru'))
    head += f'\n<meta property="og:locale" content="{"ru_RU" if lang == "ru" else "en_US"}">'
    if name == 'index':
      head += '\n' + structured_data(text)
    text, n = re.subn(r'<link rel="canonical" href="[^"]*">', lambda m: head, text, count=1)
    assert n == 1, name
    if lang == 'ru':
      text = text.replace('<html lang="en">', '<html lang="ru">', 1)
      assert FONTS['en'] in text, name
      text = text.replace(FONTS['en'], FONTS['ru'])
      text = re.sub(r'<title>[^<]*</title>', f'<title>{html.escape(RU_META["title"])}</title>', text, count=1)
      text = set_meta(text, 'name', 'description', RU_META['description'])
      text = set_meta(text, 'property', 'og:title', RU_META['og_title'])
      text = set_meta(text, 'property', 'og:description', RU_META['og_description'])
      text = relocate(text, siblings(slugs), '')
    out = os.path.join(docs, 'ru' if lang == 'ru' else '', f'{name}.html')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, 'w', encoding='utf-8').write(text)
    built.append(url_of(name, lang))
  return built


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
  # two panes side by side, a prompt in the left one
  'split': 'M4.2 5.2h14.6v13H4.2zM11.5 5.2v13M6.3 9.4l2.2 2-2.2 2',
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
# What rides along the arc from Arc to Meridian (the `ride` figure), in each language.
RIDE = {'en': ('Spaces', 'Pinned tabs', 'Folders', 'Logins', 'Passwords', 'History'),
        'ru': ('Спейсы', 'Вкладки', 'Папки', 'Логины', 'Пароли', 'История')}


# The browsers the comparison sets side by side (the `lanes` figure): ours, then its table's rows.
# Each with its own icon, from the guide's folder.
LANES = (('Meridian', '../icon.png'), ('Zen', '../browsers/zen.svg'), ('Dia', '../browsers/dia.png'),
         ('Ardia', '../browsers/ardia.png'), ('Crest', '../browsers/crest.png'), ('Yab', '../browsers/yab.png'))
# The lanes' script: data-n is the lane under the pointer and the tile's angle (--a) goes to the
# pointer's own, about the arc's centre (where the list is). Both stay when the pointer goes.
# The angle is eased here, a frame at a time, and not by a transition of --a: a transition starts
# again at every move of the pointer, and where that holds it back the tile stands still until the
# pointer rests. While the template's --arm is 0 (the tile just coming up, or no motion wanted)
# the angle is the pointer's at once. The easing goes by the clock, not by the frame: 0.4 of the
# gap per 60th of a second, so on a slow machine (or a fast screen) the tile trails for as long as
# anywhere else, and is in place with the lane's spring (a transition, so timed by the clock too).
LANES_JS = '''<script>
{
  const fig = document.querySelector('.fig.lanes'), ul = fig.querySelector('ul');
  let at = 0, to = 0, busy = 0, then = 0;
  const glide = (now) => {
    at += (to - at) * (1 - 0.6 ** (Math.max(0, now - then) / 16.7));
    then = now;
    if (Math.abs(to - at) < 0.05) at = to;
    ul.style.setProperty('--a', `${at}deg`);
    busy = at === to ? 0 : requestAnimationFrame(glide);
  };
  for (const hit of fig.querySelectorAll('.hit')) hit.addEventListener('pointermove', (e) => {
    const lane = hit.parentNode, o = ul.getBoundingClientRect();
    ul.dataset.n = [...lane.parentNode.children].indexOf(lane);
    to = Math.atan2(e.clientX - o.left, o.top - e.clientY) * 180 / Math.PI;
    if (getComputedStyle(fig).getPropertyValue('--arm') === '0') at = to;
    if (!busy) { then = performance.now() - 16.7; glide(then + 16.7); }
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


def figure(name, lang='en'):
  if not name:
    return ''
  if name == 'ride':
    cars = ''.join(f'<div class="car" style="--n:{i}"><span>{w}</span></div>' for i, w in enumerate(RIDE[lang]))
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


def guide_url(slug, lang='en'):
  return f'{BASE}{"ru/" if lang == "ru" else ""}{slug}/'


# The faces the pages load. Anybody, Instrument Sans and DM Mono have no Cyrillic: the Russian
# pages load Roboto Flex in their place, and DM Mono for the Latin labels.
FONTS = {'en': 'family=Anybody:wdth,wght@50..150,100..900&family=DM+Mono:wght@400;500&family=Instrument+Sans:wdth,wght@75..100,400..700&display=swap',
         'ru': 'family=DM+Mono:wght@400;500&family=Roboto+Flex:wdth,wght@25..151,100..1000&display=swap'}
# The guide template's own words in Russian (the parts keep the browser's own words: it is in
# English).
GUIDE_RU = (
  ('<html lang="en">', '<html lang="ru">'),
  ('content="en_US"', 'content="ru_RU"'),
  (FONTS['en'], FONTS['ru']),
  ('>Skip to the guide<', '>К гайду<'),
  ('<p>Meridian brings your Arc sidebar over in one click.</p>', '<p>Meridian переносит ваш сайдбар из Arc в один клик.</p>'),
  ('Download Meridian<small>Free and open source · macOS and Windows</small>',
   'Скачать Meridian<small>Бесплатно и с открытым кодом · macOS и Windows</small>'),
  ('>More guides<', '>Другие гайды<'),
  ('aria-label="More guides"', 'aria-label="Другие гайды"'),
  ('<p>Not affiliated with The Browser Company; "Arc" is their trademark and is used here only to describe compatibility.</p>',
   '<p>Проект не связан с The Browser Company. «Arc» их товарный знак, здесь он нужен только чтобы описать совместимость.</p>'),
  ('>Copy page<', '>Скопировать страницу<'),
  ('data-done="Copied"', 'data-done="Скопировано"'),
  ('>Releases<', '>Релизы<'),
  ('>Privacy<', '>Конфиденциальность<'),
  ('>Report a problem<', '>Сообщить о проблеме<'),
)


# A guide's Markdown version (docs/<slug>/index.md): its source body, run through this small
# converter. A tag it doesn't know is transparent: its text stays, its markup goes.
SKIP = ('svg', 'style', 'script', 'figure')
# What a skipped figure (a mockup to try, which needs the page) is replaced with.
DEMO = {'en': '*An interactive demo is on the web page.*', 'ru': '*Интерактивный пример есть на странице.*'}
# Blocks that end a line of text, and the marks that wrap one.
BLOCKS = ('p', 'h2', 'dt', 'dd', 'dl', 'figcaption', 'summary', 'blockquote', 'figure', 'details', 'li', 'ul', 'ol')
WRAP = {'b': '**', 'strong': '**', 'code': '`', 'kbd': '`'}
# A card's title and its words are two elements, and so need a space between them.
LOOSE = ('span', 'small', 'i', 'em', 'u', 'div', 'label', 'cite')


class Markdown(HTMLParser):
  """The converter: feed it a guide's HTML and read `.text()`. `base` is the page's address; its
  links and images are resolved against it."""

  def __init__(self, base, lang='en'):
    super().__init__()
    self.base = base
    self.lang = lang
    self.serial = 0     # which top-level list the items belong to
    self.blocks = []    # (kind, text): the items of a list stand next to each other, the rest apart
    self.buf = []       # the inline text being gathered; '' at its end means a mark just closed
    self.marks = []     # the marks open: (tag, where it began in buf, its href)
    self.skip = 0       # inside what is not text (a drawing)
    self.lists = []     # [tag, items so far], one per list open
    self.bullet = None  # what the next item starts with
    self.quotes = 0
    self.term = ''      # a dl's last dt
    self.pre = None     # the lines of a code block
    self.table = None   # the rows of a table, and the cells of the row, while inside
    self.row = None
    self.page = None    # the text outside a table cell, while inside one

  def handle_starttag(self, tag, attrs):
    if tag == 'figure' and not self.skip:
      self.flush()
      self.blocks.append(('p', DEMO[self.lang]))
    if tag in SKIP:
      self.skip += 1
    if self.skip:
      return
    if tag == 'br':
      self.buf.append(' ' if self.page is not None else '\n')
    elif tag == 'img':
      alt = dict(attrs).get('alt', '').strip()
      if alt:
        self.space()
        self.buf.append(f'![{alt}]({urljoin(self.base, dict(attrs)["src"])})')
    elif tag in BLOCKS:
      self.flush()
      self.serial += tag in ('ul', 'ol', 'dl') and not self.lists and self.page is None
      if tag in ('ul', 'ol'):
        self.lists.append([tag, 0])
      elif tag == 'li' and self.page is None:
        self.lists[-1][1] += 1
        self.bullet = '  ' * (len(self.lists) - 1) + (f'{self.lists[-1][1]}. ' if self.lists[-1][0] == 'ol' else '- ')
      self.quotes += tag == 'blockquote'
    elif tag == 'pre':
      self.flush()
      self.pre = []
    elif tag == 'table':
      self.flush()
      self.table = []
    elif tag == 'tr':
      self.row = []
    elif tag in ('td', 'th'):
      self.page, self.buf = self.buf, []
    elif tag in WRAP or tag == 'a':
      if self.buf and self.buf[-1] == '':
        self.buf.append(' ')
      self.marks.append((tag, len(self.buf), dict(attrs).get('href')))
    elif tag in LOOSE:
      self.space()

  def handle_endtag(self, tag):
    if tag in SKIP:
      self.skip -= 1
    if self.skip:
      return
    if tag in BLOCKS:
      if tag == 'dt':
        self.term = ' '.join(''.join(self.buf).split())
        if self.page is None:
          self.buf.clear()
        else:
          self.buf.append(': ')
      else:
        self.flush(tag)
      if tag in ('ul', 'ol'):
        self.lists.pop()
      self.quotes -= tag == 'blockquote'
    elif tag == 'pre':
      self.blocks.append(('p', '```\n' + ''.join(self.pre).strip('\n') + '\n```'))
      self.pre = None
    elif tag in ('td', 'th'):
      cell = ' '.join(''.join(self.buf).split()).removesuffix(';').rstrip()
      self.row.append(cell.replace('|', '\\|'))
      self.buf, self.page = self.page, None
    elif tag == 'tr':
      self.table.append(self.row)
    elif tag == 'table':
      self.blocks.append(('p', self.grid()))
    elif tag in WRAP or tag == 'a':
      self.close(tag)

  def handle_data(self, data):
    if self.skip:
      return
    if self.pre is not None:
      self.pre.append(data)
      return
    data = re.sub(r'\s+', ' ', data)
    # a word straight after a closed mark would stick to it, and the mark would not hold
    if self.buf and self.buf[-1] == '' and data[0].isalnum():
      data = ' ' + data
    self.buf.append(data)

  def space(self):
    if self.buf and not self.buf[-1].endswith((' ', '\n')):
      self.buf.append(' ')

  def close(self, tag):
    opened = [i for i, m in enumerate(self.marks) if m[0] == tag]
    if not opened:
      return
    i = opened[-1]
    _, at, href = self.marks[i]
    del self.marks[i:]
    inside = ''.join(self.buf[at:]).strip()
    del self.buf[at:]
    # the same mark inside itself (a key of a chord, in its <kbd>) is set once
    if not inside or tag != 'a' and any(m[0] == tag for m in self.marks):
      out = inside
    elif tag == 'a':
      out = f'[{inside}]({urljoin(self.base, href)})'
    else:
      out = WRAP[tag] + inside + WRAP[tag]
    if out:
      self.buf += [out, '']

  def flush(self, closing=None):
    if self.page is not None:
      # inside a table cell everything runs on: items are told apart by a semicolon
      self.buf.append('; ' if closing in ('li', 'dd') else ' ')
      return
    text = '\n'.join(' '.join(line.split()) for line in ''.join(self.buf).split('\n')).strip()
    self.buf.clear()
    if closing == 'dd' and text:
      text = f'**{self.term}**: {text}'
      self.bullet = '  ' * len(self.lists) + '- '
    elif closing == 'h2' and text:
      text = '## ' + text
    if not text:
      self.bullet = None if closing == 'li' else self.bullet
      return
    pad = ' ' * len(self.bullet or '')
    lines = [(self.bullet or '') + text.replace('\n', '  \n' + pad)]
    if self.quotes:
      lines = ['> ' + l for l in lines[0].split('\n')]
    self.blocks.append((('li', self.serial) if self.bullet else 'q' if self.quotes else 'p', '\n'.join(lines)))
    self.bullet = None

  def grid(self):
    width = max(map(len, self.table))
    rows = [r + [''] * (width - len(r)) for r in self.table]
    return '\n'.join(['| ' + ' | '.join(rows[0]) + ' |', '|' + ' --- |' * width]
                     + ['| ' + ' | '.join(r) + ' |' for r in rows[1:]])

  def text(self):
    self.flush()
    out = ''
    for i, (kind, text) in enumerate(self.blocks):
      # the items of a list, and the parts of a quote, stand together
      together = '\n>\n' if kind == 'q' else '\n'
      out += (together if kind != 'p' and kind == self.blocks[i - 1][0] else '\n\n') * (i > 0) + text
    return out


def h2_text(title):
  """A heading's words, without its {#id} and its | and * marks."""
  title = re.sub(r'\s*\{#[\w-]+\}$', '', title)
  return ' '.join(p.lstrip('*') for p in title.split('|'))


def to_markdown(meta, body, url, lang='en'):
  """A guide as Markdown: its h1, its lede, the body and the "updated" line. `body` is the
  source's own, with its parts in place; its links are as they are written at `url`."""
  lede, main = Markdown(url, lang), Markdown(url, lang)
  lede.feed(f'<p>{meta.get("lede", "")}</p>')
  body = re.sub(r'<h2>(.*?)</h2>', lambda m: f'<h2>{h2_text(m.group(1))}</h2>', body)
  # the tags of a table's cell are a list: <i>Spaces</i><i>Folders</i>
  main.feed(body.replace('</i><i>', '</i>, <i>'))
  return '\n\n'.join(p for p in (f'# {meta["h1"]}', lede.text(), main.text(), meta.get('updated', '')) if p) + '\n'


def part(name, lang):
  """site/parts/<name>.html, or its Russian version in site/parts/ru/ for a Russian guide."""
  path = os.path.join(SITE, 'parts', 'ru', name + '.html')
  if lang != 'ru' or not os.path.exists(path):
    path = os.path.join(SITE, 'parts', name + '.html')
  return open(path, encoding='utf-8').read().strip()


def build_guide(slug, template, guides, docs, root=False, lang='en'):
  """A guide, site/guides/<slug>.html, as docs/<slug>/index.html, or its Russian version,
  site/guides/ru/<slug>.html, as docs/ru/<slug>/index.html. With `root`, a page of the site's
  root written as a guide (the privacy page): site/pages/<slug>.html as docs/<slug>.html, where
  the template's ways up (../) are ways across (./). It is no guide and gets no tile."""
  folder, up = ('pages', './') if root else ('guides', '../')
  if lang == 'ru':
    folder = os.path.join(folder, 'ru')
  meta, body = read_guide(os.path.join(SITE, folder, slug + '.html'))
  url = url_of(slug) if root else guide_url(slug, lang)
  ru = [g['slug'] for g in guides if g.get('nav_ru')]
  nav = 'nav_ru' if lang == 'ru' else 'nav'
  related = '\n'.join(f'<li><a class="tile {g.get("space", HERO)}" href="{up}{g["slug"]}/">{icon(g.get("icon"))}'
                      f'{html.escape(g[nav])}</a></li>' for g in guides if g['slug'] != slug and g.get(nav))
  # the same guide in the other language, when there is one
  both = not root and slug in ru
  other = guide_url(slug, 'en' if lang == 'ru' else 'ru') if both else ''
  space = {g['slug']: g.get('space', HERO) for g in guides}.get(slug, meta.get('space', HERO))
  if lang == 'ru':
    # the template's own words, before the body goes in: the body is Russian already
    for en, ru_words in GUIDE_RU:
      assert en in template, en
      template = template.replace(en, ru_words)
  # The template's download button, between its marks. A body that marks a place for it gets it
  # there, and the template's section for it is dropped.
  cta = re.search(r'<!--cta-->(.*?)<!--/cta-->', template, re.S)
  assert cta, slug
  # `<!--part:name-->` in a guide's body: the contents of site/parts/name.html, a piece kept in a
  # file of its own
  # (before the parts go in: a preview draws its own keys)
  expand = lambda text: re.sub(r'<!--part:([\w-]+)-->', lambda m: part(m.group(1), lang), text)
  # the Markdown version is made from the source, before the keys are drawn; a Russian guide's
  # links lead where the built page's do
  source = expand(body)
  if lang == 'ru':
    source = relocate(source, siblings(ru), up)
  markdown = to_markdown(meta, source, url, lang)
  body = expand(chords(body))
  body, sources, placed = sections(body, cta.group(1))
  page = with_nav(template, up, '{{space}}', lang, other).replace('"../', f'"{up}')
  if placed:
    page = re.sub(r'<!--band-->.*?<!--/band-->\n', '', page, flags=re.S)
  page = re.sub(r'<!--/?(?:band|cta)-->', '', page)
  values = {
    'title': html.escape(meta['title']),
    'description': html.escape(meta['description'], quote=True),
    'og_image': BASE + meta.get('og_image', 'screenshot.jpg'),
    'url': url,
    'alternates': alternates(guide_url(slug), guide_url(slug, 'ru')) if both else '',
    'markdown': f'{slug}.md' if root else 'index.md',
    'h1': fit('h1', marked_lines(meta['h1_lines']) if 'h1_lines' in meta else heading_lines(meta['h1'], ends=True)),
    'lede': meta.get('lede', ''),
    'space': space,
    'arc': arc(meta.get('arc', [])),
    'strike': strike(meta.get('arc', [])),
    'figure': figure(meta.get('figure'), lang),
    'sections': body,
    'sources': sources,
    'related': related,
    'updated': meta.get('updated', ''),
  }
  for k, v in values.items():
    page = page.replace('{{' + k + '}}', v)
  assert '{{' not in page, slug
  if lang == 'ru':
    page = relocate(page, siblings(ru), up)
  out = os.path.join(docs, slug + '.html' if root else os.path.join('ru' if lang == 'ru' else '', slug, 'index.html'))
  os.makedirs(os.path.dirname(out), exist_ok=True)
  open(out, 'w', encoding='utf-8').write(page)
  open(os.path.splitext(out)[0] + '.md', 'w', encoding='utf-8').write(markdown)
  return url


def main(argv=None):
  parser = argparse.ArgumentParser(description='Builds the site from site/.')
  parser.add_argument('--out', help='the folder to build into (default: docs/)')
  # DOCS is read at call time: tests patch it.
  docs = parser.parse_args(argv).out or DOCS
  guides_dir = os.path.join(SITE, 'guides')
  template = open(os.path.join(SITE, 'guide_template.html'), encoding='utf-8').read()
  guides = []
  for p in sorted(p for p in os.listdir(guides_dir) if p.endswith('.html')):
    slug = os.path.splitext(p)[0]
    meta, _ = read_guide(os.path.join(guides_dir, p))
    ru_path = os.path.join(guides_dir, 'ru', p)
    ru = read_guide(ru_path)[0] if os.path.exists(ru_path) else None
    guides.append({'slug': slug, 'nav': meta.get('nav', meta['h1']), 'order': meta.get('order', 99),
                   'space': meta.get('space', HERO), 'icon': meta.get('icon'),
                   'nav_ru': ru and ru.get('nav', ru['h1'])})
  guides.sort(key=lambda g: g['order'])
  urls = []
  for name in ('index', 'changelog'):
    urls += build_page(name, docs, [g['slug'] for g in guides if g['nav_ru']])
  for g in guides:
    urls.append(build_guide(g['slug'], template, guides, docs))
    if g['nav_ru']:
      urls.append(build_guide(g['slug'], template, guides, docs, lang='ru'))
  urls.append(build_guide('privacy', template, guides, docs, root=True))
  sitemap = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
  sitemap += [f'  <url><loc>{u}</loc></url>' for u in urls]
  sitemap.append('</urlset>')
  open(os.path.join(docs, 'sitemap.xml'), 'w').write('\n'.join(sitemap) + '\n')
  print('\n'.join(urls))


if __name__ == '__main__':
  main()
