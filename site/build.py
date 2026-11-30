#!/usr/bin/env python3
"""Builds the site in docs/ (GitHub Pages, meridianbrowser.app) from site/.

  python3 site/build.py [--out DIR]

- site/pages/changelog.html holds both languages (the home page, index.html, is English only): <span lang="en">…</span><span lang="ru">…</span>.
  Each becomes an English page (docs/<name>.html) and a Russian one (docs/ru/<name>.html),
  with hreflang alternates, x-default, canonical links and the language switch as a link.
- site/guides/<slug>.html are English pages with a JSON header in a leading comment; each becomes
  docs/<slug>/index.html in the guide template. site/guides/ru/<slug>.html, when present, becomes
  docs/ru/<slug>/index.html, and the two link to each other with hreflang.
- docs/sitemap.xml lists every page built and docs/privacy.html.
- The home page gets its structured data: SoftwareApplication, and FAQPage from its Questions.

Edit site/, never the built pages in docs/ (the build overwrites them). docs/privacy.html,
images and install.sh stay hand-written in docs/.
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
LANGS = ('en', 'ru')
# Pages with no Russian version: the Russian pages link to the English one.
ENGLISH_ONLY = ('index', 'privacy')

# The head of each bilingual page, per language (the English one is in the page itself).
RU_META = {
  'changelog': {
    'title': 'Что нового в Meridian',
    'description': 'Что нового в каждой версии Meridian, браузера с открытым кодом на замену Arc.',
    'og_title': 'Что нового в Meridian',
    'og_description': 'Все релизы Meridian: новые функции с картинками и исправления.',
  },
}


def url_of(name, lang):
  """The page's address: index is the folder itself."""
  path = '' if name == 'index' else f'{name}.html'
  return BASE + ('ru/' if lang == 'ru' else '') + path


def strip_lang(text, keep):
  """Keeps one language: drops <span lang="other">…</span> (nested spans and all) and unwraps
  <span lang="keep">…</span>."""
  out = []
  i = 0
  opener = re.compile(r'<span lang="(en|ru)">')
  while True:
    m = opener.search(text, i)
    if not m:
      out.append(text[i:])
      break
    out.append(text[i:m.start()])
    # Its closing tag: count the spans opened inside.
    depth, j = 1, m.end()
    tags = re.compile(r'<span\b[^>]*>|</span>')
    while depth:
      t = tags.search(text, j)
      if not t:
        raise ValueError(f'unclosed <span lang> at {m.start()}')
      depth += -1 if t.group() == '</span>' else 1
      j = t.end()
    inner = text[m.end():t.start()]
    if m.group(1) == keep:
      out.append(strip_lang(inner, keep))
    i = j
  return ''.join(out)


# The bilingual pages: a Russian page links to their Russian versions, next to it. The home page
# is not one of them, so a Russian page's link to it goes up to the site root.
SIBLINGS = re.compile(r'^(?:changelog\.html|(?:arc-shutdown|import-from-arc|windows|developers|arc-alternatives)/)(?:#.*)?$')


def relocate(text, depth, siblings=False):
  """Relative links and sources for a page `depth` folders down (`siblings`: links to the other
  bilingual pages stay next to it)."""
  if not depth:
    return text
  up = '../' * depth
  def fix(m):
    attr, quote, value = m.group(1), m.group(2), m.group(3)
    if re.match(r'^(?:[a-z][a-z0-9+.-]*:|#|/|\.\./)', value) or value == '':
      return m.group(0)
    if '${' in value:
      return m.group(0)
    if siblings and attr == 'href' and SIBLINGS.match(value):
      return m.group(0)
    if value in ('./', '.'):
      value = ''
    elif value.startswith('./'):
      value = value[2:]
    return f'{attr}={quote}{up}{value}{quote}'
  return re.sub(r'\b(href|src)=(["\'])([^"\']*)\2', fix, text)


# The header's words.
NAV_WORDS = {
  'en': {'main': 'Main', 'install': 'Install', 'faq': 'Questions', 'go': 'Download'},
  'ru': {'main': 'Главное', 'install': 'Установка', 'faq': 'Вопросы', 'go': 'Скачать'},
}


def with_nav(text, lang, home, switch='', space=''):
  """The page with the header (site/nav/) in place of its two marks: /*nav*/ in a style sheet and
  <!--nav--> in the body. `home` is the way to the landing page ('' on it), `switch` a link to the
  page in the other language, `space` the colour class the header starts with."""
  folder = os.path.join(ROOT, 'site', 'nav')
  markup = open(os.path.join(folder, 'nav.html'), encoding='utf-8').read().strip()
  values = dict(NAV_WORDS[lang], home=home, top=home or '#top', far=home and ' far', switch=switch and '\n    ' + switch)
  values['class'] = ('nav ' + space).strip()
  for k, v in values.items():
    markup = markup.replace('{{' + k + '}}', v)
  styles = open(os.path.join(folder, 'nav.css'), encoding='utf-8').read().strip()
  return text.replace('/*nav*/', styles).replace('<!--nav-->', markup)


def alternates(name):
  return (f'<link rel="alternate" hreflang="en" href="{url_of(name, "en")}">\n'
          f'<link rel="alternate" hreflang="ru" href="{url_of(name, "ru")}">\n'
          f'<link rel="alternate" hreflang="x-default" href="{url_of(name, "en")}">')


def set_meta(text, name, content, prop=False):
  key = 'property' if prop else 'name'
  pattern = re.compile(rf'(<meta {key}="{re.escape(name)}" content=")[^"]*(">)')
  assert pattern.search(text), name
  return pattern.sub(lambda m: m.group(1) + html.escape(content, quote=True) + m.group(2), text, count=1)


def faq_items(text):
  """(question, answer) from the page's Questions, as plain text."""
  items = []
  qa = text[text.index('<div class="qa">'):]
  for m in re.finditer(r'<article[^>]*><h3>(.*?)</h3><p>(.*?)</p></article>', qa, re.S):
    plain = lambda s: html.unescape(re.sub(r'<[^>]+>', '', s)).strip()
    items.append((plain(m.group(1)), plain(m.group(2))))
  return items


def structured_data(text, lang):
  app = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    'name': 'Meridian',
    'url': url_of('index', lang),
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
    'inLanguage': lang,
    'mainEntity': [{'@type': 'Question', 'name': q,
                    'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in faq_items(text)],
  }
  assert faq['mainEntity'], 'the home page has no Questions the build can read'
  blocks = [app, faq]
  return '\n'.join('<script type="application/ld+json">' + json.dumps(b, ensure_ascii=False) + '</script>'
                   for b in blocks)


def build_page(name, docs):
  source = open(os.path.join(SITE, 'pages', f'{name}.html'), encoding='utf-8').read()
  built = []
  one = name in ENGLISH_ONLY
  for lang in ('en',) if one else LANGS:
    text = strip_lang(source, lang)
    other = 'ru' if lang == 'en' else 'en'
    text = re.sub(r'<html lang="[a-z]+">', f'<html lang="{lang}">', text, count=1)
    text = re.sub(r'<body data-lang="[a-z]+"', f'<body data-lang="{lang}"', text, count=1)
    # The switch: a link to the same page in the other language.
    switch = '' if one else (f'<a class="lang-link" href="{url_of(name, other)}" hreflang="{other}">'
                             f'{"Русский" if other == "ru" else "English"}</a>')
    text = with_nav(text, lang, '' if name == 'index' else './', switch, 's0' if name == 'index' else '')
    if not one:
      # the source's language buttons: the header's link does their job
      text, n = re.subn(r'<div class="lang"[^>]*>.*?</div>\n?', '', text, count=1, flags=re.S)
      assert n == 1, name
    # The scripts take the page's language.
    text = re.sub(r"let lang = '[a-z]*';\n\s*try \{ lang = localStorage\.getItem\('lang'\) \|\| ''; \} catch \{\}\n\s*if \([^\n]*\) lang = [^\n]*\n",
                  "let lang = document.documentElement.lang === 'ru' ? 'ru' : 'en';\n", text, count=1)
    if lang == 'ru':
      meta = RU_META[name]
      text = re.sub(r'<title>[^<]*</title>', f'<title>{html.escape(meta["title"])}</title>', text, count=1)
      text = set_meta(text, 'description', meta['description'])
      text = set_meta(text, 'og:title', meta['og_title'], prop=True)
      text = set_meta(text, 'og:description', meta['og_description'], prop=True)
    head = f'<link rel="canonical" href="{url_of(name, lang)}">' + ('' if one else '\n' + alternates(name))
    if lang == 'ru':
      head += '\n<meta property="og:locale" content="ru_RU">'
    else:
      head += '\n<meta property="og:locale" content="en_US">'
    if name == 'index':
      head += '\n' + structured_data(text, lang)
    text, n = re.subn(r'<link rel="canonical" href="[^"]*">', lambda m: head, text, count=1)
    assert n == 1, name
    depth = 1 if lang == 'ru' else 0
    text = relocate(text, depth, siblings=lang == 'ru')
    out = os.path.join(docs, 'ru' if lang == 'ru' else '', f'{name}.html')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, 'w', encoding='utf-8').write(text)
    built.append(url_of(name, lang))
  return built


# The guide template's own words in Russian.
GUIDE_RU = [
  ('<html lang="en">', '<html lang="ru">'),
  ('content="en_US"', 'content="ru_RU"'),
  # The English faces have no Cyrillic.
  ('family=Anybody:wdth,wght@50..150,100..900&family=DM+Mono:wght@400;500&family=Instrument+Sans:wdth,wght@75..100,400..700&display=swap',
   'family=Roboto+Flex:wdth,wght@25..151,100..1000&display=swap'),
  ('>Skip to the guide</a>', '>Перейти к гайду</a>'),
  ('<p>Meridian brings your Arc sidebar over in one click.</p>',
   '<p>Meridian переносит ваш сайдбар из Arc в один клик.</p>'),
  ('Download Meridian<small>Free and open source · macOS and Windows</small>',
   'Скачать Meridian<small>Бесплатно, с открытым кодом · macOS и Windows</small>'),
  ('aria-label="More guides"', 'aria-label="Другие гайды"'),
  ('>More guides</span>', '>Другие гайды</span>'),
  ('<p>Not affiliated with The Browser Company; "Arc" is their trademark and is used here only to describe compatibility.</p>',
   '<p>Проект не связан с The Browser Company. «Arc» это их товарный знак, здесь он используется только для описания совместимости.</p>'),
  ('>Releases</a>', '>Релизы</a>'),
  ('>Privacy</a>', '>Конфиденциальность</a>'),
  ('>Report a problem</a>', '>Сообщить о проблеме</a>'),
]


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
    wide = ' wide' if 'class="timeline"' in content or 'class="tablewrap"' in content else ''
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
# What rides along the arc from Arc to Meridian (the `ride` figure), in each language.
RIDE = {
  'en': ('Spaces', 'Pinned tabs', 'Folders', 'Logins', 'Passwords', 'History'),
  'ru': ('Спейсы', 'Вкладки', 'Папки', 'Логины', 'Пароли', 'История'),
}


def figure(name, lang='en'):
  if not name:
    return ''
  if name == 'ride':
    cars = ''.join(f'<div class="car" style="--n:{i}"><span>{w}</span></div>' for i, w in enumerate(RIDE[lang]))
    inner = f'<div class="car end from"><span>Arc</span></div>{cars}<div class="car end to"><span>Meridian</span></div>'
  elif name == 'hearts':
    # little hearts that rise inside the arc: where each starts (--x), its size (--s), how long it
    # takes (--d) and how far along it is at the start (--t)
    spots = ((6, 3.2, 7), (14, 2.2, 9), (21, 4.4, 8), (29, 2.6, 11), (36, 3.4, 7.5), (43, 2, 10), (50, 4, 9),
             (57, 2.4, 8.5), (64, 3.6, 10.5), (71, 2.2, 7), (78, 4.2, 9.5), (85, 2.8, 8), (92, 3.4, 11), (97, 2, 9))
    inner = ''.join(f'<i style="--x:{x}%;--s:{s};--d:{d}s;--t:-{i * 1.7 % d:.1f}s"></i>' for i, (x, s, d) in enumerate(spots))
  else:
    inner = FIGURES[name]
  return f'<div class="fig {name}" aria-hidden="true">{inner}</div>'


def read_guide(path):
  text = open(path, encoding='utf-8').read()
  m = re.match(r'\s*<!--(.*?)-->\s*', text, re.S)
  return json.loads(m.group(1)), text[m.end():]


def guide_url(slug, lang):
  return f'{BASE}{"ru/" if lang == "ru" else ""}{slug}/'


def to_root(text):
  """A Russian guide sits one folder deeper. Links to other guides and the changelog stay inside
  /ru/; shared files (icons, images, privacy) and the home page, which is English only, go up to
  the site root."""
  return re.sub(r'\b(href|src)="\.\./(icon\.png|favicon\.svg|privacy\.html|changelog-images/[^"]*|screenshot[^"]*|#[^"]*|)"',
                r'\1="../../\2"', text)


def build_guide(slug, lang, template, guides, docs):
  folder = os.path.join(SITE, 'guides', 'ru') if lang == 'ru' else os.path.join(SITE, 'guides')
  meta, body = read_guide(os.path.join(folder, slug + '.html'))
  url = guide_url(slug, lang)
  has_ru = os.path.exists(os.path.join(SITE, 'guides', 'ru', slug + '.html'))
  listed = [g for g in guides if g['slug'] != slug and (lang == 'en' or g.get('nav_ru'))]
  related = '\n'.join(f'<li><a class="tile {g.get("space", HERO)}" href="../{g["slug"]}/">{icon(g.get("icon"))}'
                      f'{html.escape(g["nav_ru"] if lang == "ru" else g["nav"])}</a></li>' for g in listed)
  space = {g['slug']: g.get('space', HERO) for g in guides}.get(slug, HERO)
  if lang == 'ru':
    # The template's own words, before the body goes in: the body is Russian already.
    for en, ru in GUIDE_RU:
      assert en in template, en
      template = template.replace(en, ru)
  # The template's download button, between its marks. A body that marks a place for it gets it
  # there, and the template's section for it is dropped.
  cta = re.search(r'<!--cta-->(.*?)<!--/cta-->', template, re.S)
  assert cta, slug
  body, sources, placed = sections(body, cta.group(1))
  alternates_html = ''
  switch = ''
  if has_ru:
    alternates_html = (f'<link rel="alternate" hreflang="en" href="{guide_url(slug, "en")}">\n'
                       f'<link rel="alternate" hreflang="ru" href="{guide_url(slug, "ru")}">\n'
                       f'<link rel="alternate" hreflang="x-default" href="{guide_url(slug, "en")}">')
    other = 'en' if lang == 'ru' else 'ru'
    switch = (f'<a class="lang-link" href="{guide_url(slug, other)}" hreflang="{other}">'
              f'{"English" if other == "en" else "Русский"}</a>')
  page = with_nav(template, lang, '../', switch, '{{space}}')
  if placed:
    page = re.sub(r'<!--band-->.*?<!--/band-->\n', '', page, flags=re.S)
  page = re.sub(r'<!--/?(?:band|cta)-->', '', page)
  values = {
    'title': html.escape(meta['title']),
    'description': html.escape(meta['description'], quote=True),
    'og_image': BASE + meta.get('og_image', 'screenshot.jpg'),
    'url': url,
    'alternates': alternates_html,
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
    page = to_root(page)
  out = os.path.join(docs, 'ru' if lang == 'ru' else '', slug, 'index.html')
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
    ru_path = os.path.join(guides_dir, 'ru', p)
    nav_ru = read_guide(ru_path)[0]['nav'] if os.path.exists(ru_path) else None
    guides.append({'slug': slug, 'nav': meta['nav'], 'nav_ru': nav_ru, 'order': meta.get('order', 99),
                   'space': meta.get('space', HERO), 'icon': meta.get('icon')})
  guides.sort(key=lambda g: g['order'])
  for g in guides:
    urls.append(build_guide(g['slug'], 'en', template, guides, docs))
    if g['nav_ru']:
      urls.append(build_guide(g['slug'], 'ru', template, guides, docs))
  urls += build_page('privacy', docs)
  sitemap = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
  sitemap += [f'  <url><loc>{u}</loc></url>' for u in urls]
  sitemap.append('</urlset>')
  open(os.path.join(docs, 'sitemap.xml'), 'w').write('\n'.join(sitemap) + '\n')
  print('\n'.join(urls))


if __name__ == '__main__':
  main()
