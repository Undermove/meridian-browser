import json
import re
import runpy
import sys

import pytest

from conftest import ROOT

BASE = 'https://meridianbrowser.app/'


INDEX = '''<!doctype html>
<html lang="en">
<head>
<title>Home</title>
<meta name="description" content="Home &amp; more">
<link rel="canonical" href="https://meridianbrowser.app/">
</head>
<style>/*nav*/</style>
<body>
<!--nav-->
<a href="changelog.html">c</a><img src="icon.png">
<div class="qa">
<article class="q"><h3>Is it <b>free</b>?</h3><p>Yes &amp; open.</p></article>
<article><h3>Mac?</h3><p>And <a href="windows/">Windows</a>.</p></article>
</div>
</body>
</html>
'''

CHANGELOG = '''<!doctype html>
<html lang="en">
<head>
<title>What's new</title>
<meta name="description" content="en desc">
<link rel="canonical" href="https://meridianbrowser.app/changelog.html">
</head>
<body>
<!--nav-->
<h1>New</h1>
<a href="windows/">w</a><a href="./">home</a><img src="changelog-images/a.png">
</body>
</html>
'''


def guide(meta, body='<p>Body</p>\n'):
  return '<!--' + json.dumps(meta) + '-->\n' + body


def make_site(tmp_path):
  site = tmp_path / 'site'
  (site / 'pages').mkdir(parents=True)
  (site / 'guides').mkdir(parents=True)
  (site / 'pages' / 'index.html').write_text(INDEX, encoding='utf-8')
  (site / 'pages' / 'changelog.html').write_text(CHANGELOG, encoding='utf-8')
  # the privacy page is written as a guide, and built at the site's root
  (site / 'pages' / 'privacy.html').write_text(guide({'title': 'Privacy', 'description': 'd', 'h1': 'Privacy', 'space': 's5', 'figure': 'shield'},
                                                     '<p>Body</p>\n<a href="./">home</a>\n'), encoding='utf-8')
  (site / 'guide_template.html').write_text((ROOT / 'site' / 'guide_template.html').read_text(encoding='utf-8'),
                                            encoding='utf-8')
  # Above the default 99, so `order` and name order disagree.
  full = {'order': 100, 'title': 'A & B', 'description': 'Say "hi"', 'og_image': 'a.png',
          'h1': 'Alpha', 'lede': 'Lede', 'updated': 'Today'}
  (site / 'guides' / 'alpha.html').write_text(guide(full), encoding='utf-8')
  # No og_image, lede, updated or order: the defaults apply.
  (site / 'guides' / 'beta.html').write_text(guide({'title': 'Beta', 'description': 'd', 'h1': 'Beta', 'space': 's4', 'icon': 'box'}),
                                             encoding='utf-8')
  (site / 'guides' / 'notes.txt').write_text('not a guide', encoding='utf-8')
  return site


@pytest.fixture
def site(build, tmp_path, monkeypatch):
  s = make_site(tmp_path)
  monkeypatch.setattr(build, 'SITE', str(s))
  return s


def test_url_of(build):
  assert build.url_of('index') == BASE
  assert build.url_of('changelog') == BASE + 'changelog.html'


def test_guide_url(build):
  assert build.guide_url('windows') == BASE + 'windows/'


def test_faq_items(build):
  assert build.faq_items(INDEX) == [('Is it free?', 'Yes & open.'), ('Mac?', 'And Windows.')]


def test_faq_items_ignores_articles_before_the_questions(build):
  text = '<article><h3>no</h3><p>no</p></article><div class="qa"><article><h3>Q</h3><p>A</p></article>'
  assert build.faq_items(text) == [('Q', 'A')]


def test_faq_items_without_questions_block(build):
  with pytest.raises(ValueError):
    build.faq_items('<p>nothing</p>')


def test_structured_data(build):
  out = build.structured_data(INDEX)
  blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', out)
  assert len(blocks) == 2 and out.count('\n') == 1
  app, faq = (json.loads(b) for b in blocks)
  assert app['@type'] == 'SoftwareApplication'
  assert app['url'] == BASE
  assert app['description'] == 'Home &amp; more'
  assert app['image'] == BASE + 'screenshot.jpg'
  assert faq['@type'] == 'FAQPage' and faq['inLanguage'] == 'en'
  assert faq['mainEntity'][0] == {'@type': 'Question', 'name': 'Is it free?',
                                  'acceptedAnswer': {'@type': 'Answer', 'text': 'Yes & open.'}}


def test_structured_data_keeps_non_ascii(build):
  text = INDEX.replace('Mac?', 'Café?')
  assert 'Café?' in build.structured_data(text)


def test_structured_data_with_no_questions_asserts(build):
  text = '<meta name="description" content="d"><div class="qa"></div>'
  with pytest.raises(AssertionError, match='no Questions'):
    build.structured_data(text)


def test_build_page_the_home_page(build, site, tmp_path):
  docs = tmp_path / 'out'
  assert build.build_page('index', str(docs)) == [BASE]
  assert sorted(p.relative_to(docs).as_posix() for p in docs.rglob('*') if p.is_file()) == ['index.html']
  text = (docs / 'index.html').read_text(encoding='utf-8')
  assert f'<link rel="canonical" href="{BASE}">\n<meta property="og:locale" content="en_US">\n<script' in text
  assert 'hreflang' not in text
  assert '"@type": "FAQPage"' in text
  assert '<a href="changelog.html">c</a><img src="icon.png">' in text
  # its header stays on the page and starts in the first space's colours
  assert '<header class="nav s0">\n  <a class="brand" href="#top">' in text


def test_build_page_another_page(build, site, tmp_path):
  docs = tmp_path / 'out'
  assert build.build_page('changelog', str(docs)) == [BASE + 'changelog.html']
  assert sorted(p.relative_to(docs).as_posix() for p in docs.rglob('*') if p.is_file()) == ['changelog.html']
  page = (docs / 'changelog.html').read_text(encoding='utf-8')
  assert f'<link rel="canonical" href="{BASE}changelog.html">\n<meta property="og:locale" content="en_US">\n</head>' in page
  assert 'application/ld+json' not in page and 'hreflang' not in page
  # the header, with the way back to the landing page
  assert '<header class="nav">\n  <a class="brand" href="./">' in page
  assert '<a class="ni" href="./#install">Install</a>' in page and '<a href="./#faq">Questions</a>' in page
  assert '<a class="go far" id="nav-go" href="./#install">' in page and '<b>Download</b>' in page
  assert '</header>\n<h1>New</h1>' in page
  assert '<a href="windows/">w</a><a href="./">home</a><img src="changelog-images/a.png">' in page


def test_with_nav_on_the_landing_page(build):
  out = build.with_nav('<style>a{}\n/*nav*/\nb{}</style><body><!--nav--><main>', '', 's0')
  styles, body = out.split('</style>')
  assert styles.startswith('<style>a{}\n/* The header of every page') and styles.endswith('}\nb{}')
  assert '.nav{' in styles and '<header' not in styles
  # its links stay on the page, the button is not marked as far from it, and nothing is left to fill in
  assert body.startswith('<body><header class="nav s0">\n  <a class="brand" href="#top">')
  assert body.endswith('</header><main>')
  assert '<a class="ni" href="#install">Install</a>' in body and '<a href="#faq">Questions</a>' in body
  assert '<a class="go" id="nav-go" href="#install">' in body
  assert 'Discord</a>\n  </nav>' in body
  assert '{{' not in out


def test_with_nav_away_from_the_landing_page(build):
  out = build.with_nav('<!--nav-->', '../')
  assert out.startswith('<header class="nav">\n  <a class="brand" href="../">')
  assert '<nav aria-label="Main">' in out and '<a class="ni" href="../#install">Install</a>' in out
  assert '<a class="go far" id="nav-go" href="../#install">' in out and '<b>Download</b>' in out


def test_with_nav_leaves_a_page_without_the_marks_alone(build):
  assert build.with_nav('<p>x</p>', './') == '<p>x</p>'


def test_build_page_without_canonical_asserts(build, site, tmp_path):
  page = site / 'pages' / 'index.html'
  page.write_text(INDEX.replace('<link rel="canonical" href="https://meridianbrowser.app/">', ''), encoding='utf-8')
  with pytest.raises(AssertionError, match='index'):
    build.build_page('index', str(tmp_path / 'out'))


def test_read_guide(build, tmp_path):
  p = tmp_path / 'g.html'
  p.write_text('\n  <!--{"nav": "N"}-->\n\n<p>x</p>\n', encoding='utf-8')
  assert build.read_guide(str(p)) == ({'nav': 'N'}, '<p>x</p>\n')


GUIDES = [
  {'slug': 'alpha', 'nav': 'Alpha', 'order': 2, 'space': 's2'},
  {'slug': 'beta', 'nav': 'B & b', 'order': 99},
  {'slug': 'gamma', 'nav': 'Gamma <3', 'order': 3, 'space': 's1', 'icon': 'pin'},
]


def test_build_guide(build, site, tmp_path):
  docs = tmp_path / 'out'
  template = (site / 'guide_template.html').read_text(encoding='utf-8')
  assert build.build_guide('alpha', template, GUIDES, str(docs)) == BASE + 'alpha/'
  page = (docs / 'alpha' / 'index.html').read_text(encoding='utf-8')
  assert '<title>A &amp; B</title>' in page
  assert '<meta name="description" content="Say &quot;hi&quot;">' in page
  assert f'<meta property="og:image" content="{BASE}a.png">' in page
  assert f'<link rel="canonical" href="{BASE}alpha/">' in page and 'hreflang' not in page
  # the header starts in the guide's own colours and leads back to the landing page
  assert '<header class="nav s2">\n  <a class="brand" href="../">' in page
  assert '<a class="go far" id="nav-go" href="../#install">' in page
  assert '<p class="lede">Lede</p>' in page and '<p class="updated mono">Today</p>' in page
  # the other guides, each a tile in its colour, with its icon if it has one
  assert ('<li><a class="tile s6" href="../beta/">B &amp; b</a></li>\n'
          f'<li><a class="tile s1" href="../gamma/">{build.icon("pin")}Gamma &lt;3</a></li>\n') in page
  assert '../alpha/' not in page


def test_build_guide_defaults(build, site, tmp_path):
  docs = tmp_path / 'out'
  template = (site / 'guide_template.html').read_text(encoding='utf-8')
  assert build.build_guide('beta', template, GUIDES, str(docs)) == BASE + 'beta/'
  page = (docs / 'beta' / 'index.html').read_text(encoding='utf-8')
  assert f'<meta property="og:image" content="{BASE}screenshot.jpg">' in page
  assert '<p class="lede"></p>' in page and '<p class="updated mono"></p>' in page
  # GUIDES gives it no colour: the default
  assert '<section class="space hero s6">' in page


def test_build_guide_arc_title_lines_sources_and_a_marked_download(build, site, tmp_path):
  meta = {'title': 'Delta', 'description': 'd', 'h1': 'Delta one two',
          'h1_lines': ['*Delta', 'one two'], 'arc': ['Dec 15', '!Dec 22']}
  body = '<h2>Move</h2>\n<p>x</p>\n<!--cta-->\n<h2>Sources</h2>\n<ul class="sources"><li>s</li></ul>\n'
  (site / 'guides' / 'delta.html').write_text(guide(meta, body), encoding='utf-8')
  docs = tmp_path / 'out'
  template = (site / 'guide_template.html').read_text(encoding='utf-8')
  build.build_guide('delta', template, GUIDES, str(docs))
  page = (docs / 'delta' / 'index.html').read_text(encoding='utf-8')
  assert ('<h1 class="fit"><span class="l" style="--w:150;--g:900">Delta</span> '
          '<span class="l" style="--w:150;--g:300">one two</span></h1>') in page
  assert '<li class="pin hot" style="left:86.21%;top:39.22%;--r:50deg;--t:0.69"><i>Dec</i> <b>22</b></li></ol>' in page
  assert '<div class="src"><h2>Sources</h2>\n<ul class="sources"><li>s</li></ul></div>' in page
  # the download sits in the marked section, and the section of its own is gone
  assert page.count('class="cta"') == 1 and 'band' not in page.split('</style>')[1]
  assert '<section class="space s0"><div class="in"><h2 class="fit">' in page
  assert '<!--' not in page


def test_build_guide_leftover_placeholder_asserts(build, site, tmp_path):
  with pytest.raises(AssertionError, match='alpha'):
    build.build_guide('alpha', '{{title}} {{unknown}} <!--cta-->x<!--/cta-->', GUIDES, str(tmp_path / 'out'))


def test_build_guide_template_without_a_download_asserts(build, site, tmp_path):
  with pytest.raises(AssertionError, match='alpha'):
    build.build_guide('alpha', '{{title}}', GUIDES, str(tmp_path / 'out'))


EXPECTED = [BASE, BASE + 'changelog.html', BASE + 'beta/', BASE + 'alpha/', BASE + 'privacy.html']


def files(root):
  return sorted(p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file())


def test_main_out(build, site, tmp_path, capsys):
  docs = tmp_path / 'out'
  build.main(['--out', str(docs)])
  assert capsys.readouterr().out == '\n'.join(EXPECTED) + '\n'
  assert files(docs) == ['alpha/index.html', 'beta/index.html', 'changelog.html', 'index.html', 'privacy.html', 'sitemap.xml']
  assert (docs / 'sitemap.xml').read_text() == (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + ''.join(f'  <url><loc>{u}</loc></url>\n' for u in EXPECTED) + '</urlset>\n')
  alpha = (docs / 'alpha' / 'index.html').read_text(encoding='utf-8')
  # each guide's tile has that guide's colour and icon (beta sets both, alpha takes the default and has none)
  assert f'<li><a class="tile s4" href="../beta/">{build.icon("box")}Beta</a></li>' in alpha
  assert '<li><a class="tile s6" href="../alpha/">Alpha</a></li>' in (docs / 'beta' / 'index.html').read_text(encoding='utf-8')


def test_the_privacy_page_is_a_guide_at_the_root(build, site, tmp_path):
  docs = tmp_path / 'out'
  build.main(['--out', str(docs)])
  page = (docs / 'privacy.html').read_text(encoding='utf-8')
  assert f'<link rel="canonical" href="{BASE}privacy.html">' in page
  # the guides' design, in its own colour, with its figure
  assert '<section class="space hero s5">' in page and '<div class="fig shield" aria-hidden="true">' in page
  # every way up from a guide's folder is a way across here: the icon, the home page, the other guides
  assert '"../' not in page
  assert 'href="./icon.png"' in page and '<a href="./privacy.html">Privacy</a>' in page
  assert f'<li><a class="tile s4" href="./beta/">{build.icon("box")}Beta</a></li>' in page
  assert '<a class="tile s6" href="./alpha/">Alpha</a>' in page
  # it is no guide: the guides have no tile for it
  assert 'privacy/' not in (docs / 'alpha' / 'index.html').read_text(encoding='utf-8')
  assert not (docs / 'privacy').exists()


def test_figure_shield_is_what_never_gets_in_set_round_the_arc(build):
  fig = build.figure('shield')
  # a glow on the arc for each, where it hits; then the tiles on their spokes
  assert fig.startswith('<div class="fig shield" aria-hidden="true"><b style="--n:0;--a:-42deg"></b><b style="--n:1;--a:-21deg"></b>')
  assert fig.count('<b style=') == 5 and '</b><div style="--n:0;--a:-42deg"><i><span>Telemetry</span></i></div>' in fig
  assert fig.count('<i><span>') == 5 and '<div style="--n:4;--a:42deg">' in fig and '<div style="--n:2;--a:0deg">' in fig


def test_main_defaults_to_docs(build, site, tmp_path, monkeypatch, capsys):
  docs = tmp_path / 'default'
  docs.mkdir()
  monkeypatch.setattr(build, 'DOCS', str(docs))
  build.main([])
  assert capsys.readouterr().out.splitlines() == EXPECTED
  assert 'sitemap.xml' in files(docs)


def test_main_rejects_unknown_arguments(build, site, tmp_path):
  with pytest.raises(SystemExit):
    build.main(['--nope'])


def test_script_entry_point(tmp_path, monkeypatch, capsys):
  docs = tmp_path / 'out'
  monkeypatch.setattr(sys, 'argv', ['build.py', '--out', str(docs)])
  runpy.run_path(str(ROOT / 'site' / 'build.py'), run_name='__main__')
  assert capsys.readouterr().out.splitlines()[-1] == BASE + 'privacy.html'
  assert (docs / 'sitemap.xml').is_file()


def test_build_guide_puts_a_part_in_place_of_its_mark(build, site, tmp_path):
  (site / 'parts').mkdir()
  (site / 'parts' / 'demo-x.html').write_text('<figure class="demo">hi</figure>\n', encoding='utf-8')
  (site / 'guides' / 'beta.html').write_text(guide({'title': 'Beta', 'description': 'd', 'h1': 'Beta'},
                                                    '<h2>One</h2>\n<p>a</p>\n<!--part:demo-x-->\n'), encoding='utf-8')
  template = (site / 'guide_template.html').read_text(encoding='utf-8')
  build.build_guide('beta', template, GUIDES, str(tmp_path / 'out'))
  page = (tmp_path / 'out' / 'beta' / 'index.html').read_text(encoding='utf-8')
  assert '<p>a</p>\n<figure class="demo">hi</figure></div>' in page and '<!--part' not in page


def test_build_guide_a_part_that_is_not_there_fails_the_build(build, site, tmp_path):
  (site / 'guides' / 'beta.html').write_text(guide({'title': 'Beta', 'description': 'd', 'h1': 'Beta'},
                                                    '<p>a</p>\n<!--part:nope-->\n'), encoding='utf-8')
  template = (site / 'guide_template.html').read_text(encoding='utf-8')
  with pytest.raises(FileNotFoundError):
    build.build_guide('beta', template, GUIDES, str(tmp_path / 'out'))


def test_chords_a_mac_shortcut_is_a_key_per_press_with_the_modifiers_named(build):
  assert build.chords('<kbd>⇧⌘E</kbd>') == ('<kbd class="chord"><kbd class="m" title="shift">⇧</kbd>'
                                            '<kbd class="m" title="command">⌘</kbd><kbd>E</kbd></kbd>')
  assert build.chords('a <kbd>⌥⌃T</kbd> b') == ('a <kbd class="chord"><kbd class="m" title="option">⌥</kbd>'
                                                '<kbd class="m" title="control">⌃</kbd><kbd>T</kbd></kbd> b')


def test_chords_a_windows_shortcut_splits_at_its_pluses_and_keeps_them_in_the_text(build):
  assert build.chords('<kbd>Ctrl+Shift+=</kbd>') == ('<kbd class="chord"><kbd>Ctrl</kbd><i>+</i><kbd>Shift</kbd>'
                                                     '<i>+</i><kbd>=</kbd></kbd>')
  assert build.chords('<kbd>Ctrl++</kbd>') == '<kbd class="chord"><kbd>Ctrl</kbd><i>+</i><kbd>+</kbd></kbd>'


def test_chords_leaves_a_single_key_or_a_menu_item_alone(build):
  for one in ('<kbd>Settings…</kbd>', '<kbd>Export Data</kbd>', '<kbd>⌘</kbd>', '<kbd>+</kbd>'):
    assert build.chords(one) == one


def test_build_guide_draws_the_shortcuts_of_the_body_but_not_of_a_part(build, site, tmp_path):
  (site / 'parts').mkdir()
  (site / 'parts' / 'demo-x.html').write_text('<figure class="demo"><kbd>⇧⌘M</kbd></figure>\n', encoding='utf-8')
  (site / 'guides' / 'beta.html').write_text(guide({'title': 'Beta', 'description': 'd', 'h1': 'Beta'},
                                                    '<h2>One</h2>\n<p><kbd>⌘T</kbd></p>\n<!--part:demo-x-->\n'), encoding='utf-8')
  template = (site / 'guide_template.html').read_text(encoding='utf-8')
  build.build_guide('beta', template, GUIDES, str(tmp_path / 'out'))
  page = (tmp_path / 'out' / 'beta' / 'index.html').read_text(encoding='utf-8')
  assert '<p><kbd class="chord"><kbd class="m" title="command">⌘</kbd><kbd>T</kbd></kbd></p>' in page
  assert '<figure class="demo"><kbd>⇧⌘M</kbd></figure>' in page


def test_main_a_guides_tile_carries_the_title_on_its_page(build, site, tmp_path):
  (site / 'guides' / 'beta.html').write_text(guide({'title': 'Beta', 'description': 'd', 'h1': 'How to <b>', 'h1_lines': ['How', '*to <b>']}),
                                             encoding='utf-8')
  build.main(['--out', str(tmp_path / 'out')])
  assert '<li><a class="tile s6" href="../beta/">How to &lt;b&gt;</a></li>' in (tmp_path / 'out' / 'alpha' / 'index.html').read_text(encoding='utf-8')


def test_main_a_guides_tile_takes_its_own_name_when_the_guide_gives_one(build, site, tmp_path):
  (site / 'guides' / 'beta.html').write_text(guide({'nav': 'Catchy & short', 'title': 'Beta', 'description': 'd', 'h1': 'How to beta'}),
                                             encoding='utf-8')
  build.main(['--out', str(tmp_path / 'out')])
  assert '<li><a class="tile s6" href="../beta/">Catchy &amp; short</a></li>' in (tmp_path / 'out' / 'alpha' / 'index.html').read_text(encoding='utf-8')


def test_figure_lanes_is_a_lane_per_browser_to_point_at_and_one_tile_of_names(build):
  fig = build.figure('lanes')
  assert fig.startswith('<div class="fig lanes" aria-hidden="true"><svg viewBox="0 0 1100 550" fill="none">') and fig.endswith('</script></div>')
  # six lanes, the outer one where the arc's rail is, each a wall, a face and a light
  assert fig.count('<g style="--n:') == 6
  assert '<g style="--n:0"><path class="w" pathLength="100" d="M21.5 550a528.5 528.5 0 0 1 1057 0" transform="translate(0 6)"/>' in fig
  assert '<path class="f" pathLength="100" d="M126.5 550a423.5 423.5 0 0 1 847 0"/><path class="run" pathLength="100" d="M126.5 550a423.5 423.5 0 0 1 847 0"/>' in fig
  # over each lane an unseen path the pointer can be on, from foot to foot
  assert fig.count('class="hit"') == 6
  assert '<path class="hit" d="M21.5 550a528.5 528.5 0 0 1 1057 0"/></g><g style="--n:1">' in fig
  assert '<path class="hit" d="M126.5 550a423.5 423.5 0 0 1 847 0"/></g></svg>' in fig
  # one tile for all the names: a window with a row a browser, its own icon and then its name
  assert fig.split('<ul>')[1].startswith('<li><span><b><i><em><img src="../icon.png" alt="" width="96" height="96">Meridian</em></i>'
                                         '<i><em><img src="../browsers/zen.svg" alt="" width="96" height="96">Zen</em></i>')
  assert '<i><em><img src="../browsers/yab.png" alt="" width="96" height="96">Yab</em></i></b></span></li></ul><script>' in fig
  # its script says where the pointer is: the lane under it and its angle about the arc's centre
  assert "addEventListener('pointermove'" in fig and 'ul.dataset.n = ' in fig and "ul.style.setProperty('--a'" in fig
  assert fig.count('<li>') == 1 and fig.count('<i><em>') == 6
