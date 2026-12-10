BASE = 'https://meridianbrowser.app/'
URL = BASE + 'guide/'


def md(build, html, url=URL, lang='en'):
  parser = build.Markdown(url, lang)
  parser.feed(html)
  return parser.text()


def test_paragraphs_and_headings(build):
  assert md(build, '<p>One</p>\n<p>Two <br>lines</p>') == 'One\n\nTwo  \nlines'


def test_h2_text_drops_its_id_and_line_marks(build):
  assert build.h2_text('Title {#place}') == 'Title'
  assert build.h2_text('What you|*lose') == 'What you lose'
  assert build.h2_text('Plain') == 'Plain'


def test_to_markdown_is_h1_lede_body_and_updated(build):
  meta = {'h1': 'Alpha', 'lede': 'First.<br>Second <a href="../b/">b</a>.', 'updated': 'Updated today.'}
  body = '<h2>Part {#x}</h2>\n<p>Text</p>\n<h2>Last|*one</h2>\n<p>More</p>\n'
  assert build.to_markdown(meta, body, URL) == (
    '# Alpha\n\nFirst.  \nSecond [b](https://meridianbrowser.app/b/).\n\n## Part\n\nText\n\n## Last one\n\nMore\n\nUpdated today.\n')


def test_to_markdown_without_lede_or_updated(build):
  assert build.to_markdown({'h1': 'Alpha'}, '<p>x</p>', URL) == '# Alpha\n\nx\n'


def test_cards_are_list_items_with_a_space_between_their_parts(build):
  html = '<ul class="feats"><li><b>Spaces</b><span>Each has a color.</span><span class="keys"><kbd>Alt+1</kbd><kbd>Alt+2</kbd></span></li><li><b>Pins</b>words</li></ul>'
  assert md(build, html) == '- **Spaces** Each has a color. `Alt+1` `Alt+2`\n- **Pins** words'


def test_a_word_after_a_mark_is_set_apart_and_punctuation_is_not(build):
  assert md(build, '<p><b>Name</b>text and <code>x</code>.</p>') == '**Name** text and `x`.'


def test_empty_marks_vanish_and_nested_ones_are_set_once(build):
  assert md(build, '<p>a <b></b>b <b>c <b>d</b> e</b> <strong>s</strong></p>') == 'a b **c d e** **s**'


def test_links_are_absolute_as_the_page_resolves_them(build):
  html = '<p><a href="../x/#y">x</a> <a href="#top">t</a> <a href="https://e.com/a">e</a> <a href="./">h</a></p>'
  assert md(build, html, BASE + 'g/') == f'[x]({BASE}x/#y) [t]({BASE}g/#top) [e](https://e.com/a) [h]({BASE}g/)'
  assert md(build, '<p><a href="./">home</a></p>', BASE + 'privacy.html') == f'[home]({BASE})'


def test_a_link_with_no_words_is_dropped(build):
  assert md(build, '<p>a<a href="../x/"><img src="i.png" alt=""></a>b</p>') == 'ab'


def test_images_only_with_alt_text(build):
  html = '<p><img class="logo" src="../icon.png" alt="" width="96">Meridian <img src="../a.png" alt="A shot"></p>'
  assert md(build, html, BASE + 'g/') == f'Meridian ![A shot]({BASE}a.png)'


def test_decorative_drawings_and_inputs_are_dropped_and_their_text_kept(build):
  html = '<ol class="steps"><li><label><input type="checkbox"><span>Quit <b>Arc</b></span></label></li><li><span class="os"><svg viewBox="0 0 1 1"><path d="M0"/><title>x</title></svg>macOS</span></li></ol>'
  assert md(build, html) == '1. Quit **Arc**\n2. macOS'


def test_nested_drawings_stay_dropped_until_the_outer_one_ends(build):
  assert md(build, '<p>a<svg><svg><path d="x"/></svg>hidden</svg>b</p>') == 'ab'


def test_lists_nest_and_numbers_count_per_list(build):
  html = '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol><li>one</li><li>two</li></ol>'
  assert md(build, html) == '- a\n  - b\n- c\n\n1. one\n2. two'


def test_an_item_with_no_words_is_not_written_and_leaves_no_bullet(build):
  assert md(build, '<ul><li><svg></svg></li></ul><p>after</p>') == 'after'


def test_dl_is_term_and_definition(build):
  html = '<dl class="who"><dt>Dia</dt><dd>its answer</dd><dt>Zen</dt><dd>other</dd></dl><ul><li><b>Card</b><dl><dt>Mac</dt><dd>yes</dd></dl></li></ul>'
  assert md(build, html) == '- **Dia**: its answer\n- **Zen**: other\n\n- **Card**\n  - **Mac**: yes'


def test_a_definition_with_no_words_is_dropped(build):
  assert md(build, '<dl><dt>a</dt><dd></dd></dl>') == ''


def test_tables(build):
  html = ('<div class="tablewrap"><table><tr><th>Browser</th><th>Desktop</th><th>Price</th></tr>'
          '<tr><td><a href="https://z.app/">Zen</a><br><small>note</small></td>'
          '<td><dl class="sys"><dt>Mac</dt><dd><b class="yes">Yes</b> <small>M1</small></dd><dt>Win</dt><dd>No</dd></dl></td></tr>'
          '<tr><td>a | b</td><td><ul><li>x</li><li>y</li></ul></td><td><p>p</p><p>q</p></td></tr></table></div><p>after</p>')
  assert md(build, html) == (
    '| Browser | Desktop | Price |\n| --- | --- | --- |\n'
    '| [Zen](https://z.app/) note | Mac: **Yes** M1; Win: No |  |\n'
    '| a \\| b | x; y | p q |\n\nafter')


def test_the_tags_of_a_cell_are_a_comma_list(build):
  meta = {'h1': 'T'}
  body = '<table><tr><th>a</th></tr><tr><td><span class="tags"><i>Spaces</i><i>Folders</i></span></td></tr></table>'
  assert build.to_markdown(meta, body, URL).endswith('| Spaces, Folders |\n')


def test_a_quote_is_one_blockquote(build):
  html = '<blockquote class="quote"><b>Can I?</b><p>No.</p><cite>Help</cite></blockquote><p>after</p>'
  assert md(build, html) == '> **Can I?**\n>\n> No.\n>\n> Help\n\nafter'


def test_code_blocks_keep_their_lines(build):
  assert md(build, '<p>x</p><pre class="c">a\n  b</pre>') == 'x\n\n```\na\n  b\n```'


def test_a_figure_is_a_note_in_the_page_s_language(build):
  html = '<p>a</p><figure aria-label="Mock"><div><pre>x</pre><figure>inner</figure><p>text</p></div><figcaption>c</figcaption></figure><p>b</p>'
  assert md(build, html) == 'a\n\n*An interactive demo is on the web page.*\n\nb'
  assert md(build, '<figure></figure>', lang='ru') == '*Интерактивный пример есть на странице.*'


def test_details_and_summaries_are_lines(build):
  assert md(build, '<details><summary>Tools</summary><p>meridian<em>1.9k</em></p></details>') == 'Tools\n\nmeridian 1.9k'


def test_a_stray_closing_mark_is_ignored(build):
  assert md(build, '<p>a</b>b</p>') == 'ab'


def test_every_guide_has_its_markdown_next_to_it(build, tmp_path):
  build.main(['--out', str(tmp_path)])
  for rel in ('windows/index.md', 'ru/windows/index.md', 'privacy.md'):
    text = (tmp_path / rel).read_text(encoding='utf-8')
    assert text.startswith('# ') and text.endswith('.\n') or text.endswith('\n')
  windows = (tmp_path / 'windows' / 'index.md').read_text(encoding='utf-8')
  assert '](https://meridianbrowser.app/developers/)' in windows and 'class=' not in windows and '<' not in windows
  assert '## Importing from Arc on Windows' in windows and windows.rstrip().endswith('Updated November 20, 2026.')
  ru = (tmp_path / 'ru' / 'windows' / 'index.md').read_text(encoding='utf-8')
  assert 'https://meridianbrowser.app/ru/' in ru
  for p in tmp_path.rglob('*.md'):
    assert '{#' not in p.read_text(encoding='utf-8') and '\n\n\n' not in p.read_text(encoding='utf-8')
