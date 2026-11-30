import re
import pytest


def test_heading_lines_short_heading_is_one_bold_line(build):
  assert build.heading_lines('The timeline') == [('The timeline', True)]


def test_heading_lines_break_between_words_and_the_last_is_bold(build):
  assert build.heading_lines('Moving your sidebar to Meridian') == [
    ('Moving your', False), ('sidebar to', False), ('Meridian', True)]


def test_heading_lines_ends_makes_the_first_line_bold_too(build):
  assert build.heading_lines('Arc shuts down on December 22 and more', ends=True) == [
    ('Arc shuts down', True), ('on December 22', False), ('and more', True)]


def test_heading_lines_keeps_a_long_word_whole(build):
  assert build.heading_lines('Supercalifragilistic x') == [('Supercalifragilistic', False), ('x', True)]


def test_marked_lines_star_means_bold(build):
  assert build.marked_lines(['*Arc shuts down', 'on December 22:']) == [
    ('Arc shuts down', True), ('on December 22:', False)]


def test_heading_lines_a_bar_sets_the_breaks(build):
  assert build.heading_lines('What you|lose') == [('What you', False), ('lose', True)]


def test_heading_lines_bars_with_a_star_choose_the_bold_line(build):
  assert build.heading_lines('Moving your|*sidebar|to Meridian') == [
    ('Moving your', False), ('sidebar', True), ('to Meridian', False)]


@pytest.mark.parametrize('text,bold,alone,width', [
  ('ab', False, False, 150), ('x' * 20, False, False, 62), ('x' * 10, True, False, 82), ('x' * 40, False, False, 50),
  # a heavy line is never squeezed to the narrowest cut: its letters would run into each other
  ('x' * 17, True, False, 66), ('x' * 40, True, False, 66),
  ('x' * 10, True, True, 115), ('', True, True, 150)])
def test_stretch_is_narrower_for_longer_and_bolder_lines(build, text, bold, alone, width):
  assert build.stretch(text, bold, alone) == width


def test_fit_writes_one_span_per_line(build):
  assert build.fit('h2', [('What you', False), ('lose', True)]) == (
    '<h2 class="fit"><span class="l" style="--w:150;--g:300">What you</span> '
    '<span class="l" style="--w:150;--g:900">lose</span></h2>')


def test_arc_without_labels_is_empty(build):
  assert build.arc([]) == ''


def test_arc_single_label_sits_on_top(build):
  assert build.arc(['Dec 22']) == (
    '<ol class="pins"><li class="pin" style="left:50.00%;top:5.45%;--r:0deg;--t:0.50"><i>Dec</i> <b>22</b></li></ol>')


def test_arc_spreads_labels_left_to_right_with_tones(build):
  out = build.arc(['a', '!b', '~c', '-<d> of x'])
  assert out.startswith('<ol class="pins"><li class="pin" style="left:13.79%;top:39.22%;--r:-50deg;--t:0.31"><b>a</b></li>')
  assert '<li class="pin hot" style="left:36.44%;top:9.42%;--r:-17deg;--t:0.44"><b>b</b></li>' in out
  assert '<li class="pin warn" style="left:63.56%;top:9.42%;--r:17deg;--t:0.56"><b>c</b></li>' in out
  assert out.endswith('<li class="pin dim" style="left:86.21%;top:39.22%;--r:50deg;--t:0.69"><i>&lt;d&gt; of</i> <b>x</b></li></ol>')


BODY = ('<p>Intro</p>\n<h2>One</h2>\n<p>a</p>\n<h2>Two words here ok</h2>\n<ul class="timeline"><li>x</li></ul>\n'
        '<h2>Compare</h2>\n<div class="tablewrap"><table></table></div>\n'
        '<h2>Sources</h2>\n<ul class="sources"><li>s</li></ul>\n')


def test_sections_one_colour_world_per_heading(build):
  out, sources, placed = build.sections(BODY, '<a>GO</a>')
  assert out.split('\n<section') == [
    '<section class="space s3"><div class="in"><div class="tx"><p>Intro</p></div></div></section>',
    ' class="space s2"><div class="in"><h2 class="fit"><span class="l" style="--w:150;--g:900">One</span></h2>'
    '<div class="tx"><p>a</p></div></div></section>',
    ' class="space s4 wide"><div class="in"><h2 class="fit"><span class="l" style="--w:89;--g:300">Two words here</span> '
    '<span class="l" style="--w:150;--g:900">ok</span></h2>'
    '<div class="tx"><ul class="timeline"><li>x</li></ul></div></div></section>',
    ' class="space s5 wide"><div class="in"><h2 class="fit"><span class="l" style="--w:150;--g:900">Compare</span></h2>'
    '<div class="tx"><div class="tablewrap"><table></table></div></div></div></section>',
  ]
  assert sources == '<h2>Sources</h2>\n<ul class="sources"><li>s</li></ul>'
  assert placed is False


def test_sections_without_intro_or_sources(build):
  out, sources, placed = build.sections('<h2>One</h2><p>a</p>', '')
  assert out.startswith('<section class="space s3"><div class="in"><h2 class="fit">')
  assert (sources, placed) == ('', False)


def test_sections_the_marked_one_takes_the_download_and_its_colour(build):
  out, _, placed = build.sections('<h2>A</h2><p>x</p><!--cta--><h2>B</h2><p>y</p>', '<a>GO</a>')
  first, second = out.split('\n')
  assert first.startswith('<section class="space s0">') and '<p>x</p><a>GO</a></div>' in first
  # the marked section does not use up a colour of the cycle
  assert second.startswith('<section class="space s3">')
  assert placed is True


def test_sections_colours_start_over_after_the_last(build):
  out, _, _ = build.sections(''.join(f'<h2>H{i}</h2><p>{i}</p>' for i in range(7)), '')
  colours = [s.split('"')[1] for s in out.split('\n')]
  assert colours == ['space s3', 'space s2', 'space s4', 'space s5', 'space s1', 'space s8', 'space s3']


@pytest.mark.parametrize('label,out', [
  ('Oct 22', '<i>Oct</i> <b>22</b>'),
  # the number is the big tile, wherever it stands
  ('+30 days', '<b>+30</b> <i>days</i>'),
  ('22 окт', '<b>22</b> <i>окт</i>'),
  # no number, or numbers on both sides: the last word
  ('two words', '<i>two</i> <b>words</b>'),
  ('1 of 3', '<i>1 of</i> <b>3</b>'),
  ('Soon', '<b>Soon</b>'),
  ('a <b', '<i>a</i> <b>&lt;b</b>'),
])
def test_tiles_big_and_small(build, label, out):
  assert build.tiles(label) == out


def test_icon_is_a_drawing_hidden_from_readers(build):
  shape = build.ICONS['pin']
  # the shape twice: its shadow, set off down and to the right, then itself
  assert build.icon('pin') == (f'<svg viewBox="0 0 24 24" aria-hidden="true"><path class="f" transform="translate(1.4 1.4)" d="{shape}"/>'
                               f'<path d="{shape}"/></svg>')


def test_icon_without_a_name_is_nothing(build):
  assert build.icon(None) == ''


def test_icon_unknown_name_fails_the_build(build):
  with pytest.raises(KeyError):
    build.icon('nope')


def test_icons_are_all_different(build):
  assert len(set(build.ICONS.values())) == len(build.ICONS)


def test_strike_is_where_and_when_the_date_that_matters_hits(build):
  # the last of four labels is 140 of the half circle's 180 degrees along it
  assert build.strike(['a', 'b', '~c', '!d']) == ' style="--cut:77.78;--hit:0.69"'
  # the same numbers its label gets
  assert '--t:0.69' in build.arc(['a', 'b', '~c', '!d'])
  # alone, it still sits at the end of the arc, where it is among others: most of the line is whole
  assert build.strike(['!only']) == ' style="--cut:77.78;--hit:0.69"'
  assert 'style="left:86.21%;top:39.22%;--r:50deg;--t:0.69"' in build.arc(['!only'])


def test_strike_without_such_a_date_is_nothing(build):
  assert build.strike(['a', '~b', '-c']) == ''
  assert build.strike([]) == ''


def test_figure_is_a_drawing_hidden_from_readers(build):
  assert build.figure('panes') == '<div class="fig panes" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'


def test_figure_without_a_name_is_nothing(build):
  assert build.figure(None) == ''


def test_figure_unknown_name_fails_the_build(build):
  with pytest.raises(KeyError):
    build.figure('nope')


def test_sections_a_heading_can_name_its_place_on_the_page(build):
  out, _, _ = build.sections('<h2>Only one {#one}</h2><p>a</p><h2>Two</h2><p>b</p>', '')
  first, second = out.split('\n')
  head = build.fit('h2', build.heading_lines('Only one'), 'one')
  assert head.startswith('<h2 class="fit" id="one"><span class="l"') and head.endswith('>Only one</span></h2>')
  assert head in first and '{#' not in out
  assert '<h2 class="fit"><span' in second


def test_figure_ride_names_what_comes_over_in_the_page_s_language(build):
  en, ru = build.figure('ride'), build.figure('ride', 'ru')
  assert en.startswith('<div class="fig ride" aria-hidden="true"><div class="car end from"><span>Arc</span></div>'
                       '<div class="car" style="--n:0"><span>Spaces</span></div>')
  assert en.endswith('<div class="car" style="--n:5"><span>History</span></div>'
                     '<div class="car end to"><span>Meridian</span></div></div>')
  assert en.count('class="car"') == ru.count('class="car"') == 6
  assert '<span>Спейсы</span>' in ru and '<span>Arc</span>' in ru and 'Spaces' not in ru


def test_fit_a_letter_in_braces_is_the_heart_and_does_not_count_twice(build):
  out = build.fit('h1', [('will l{o}ve', True)])
  # the letter stays in the text, in three spans one in another: the template hangs a cursor on each
  assert '>will l<i class="heart"><span><span><span>o</span></span></span></i>ve</span>' in out
  # the line is as wide as its nine letters
  assert f'--w:{build.stretch("will love", True, True)};' in out


def test_figure_hearts_is_fourteen_little_hearts_each_with_its_own_place_size_and_pace(build):
  out = build.figure('hearts')
  assert out.startswith('<div class="fig hearts" aria-hidden="true"><i style="--x:6%;--s:3.2;--d:7s;--t:-0.0s"></i>')
  assert out.count('<i style=') == 14 and len(set(re.findall(r'--x:(\d+)%', out))) == 14
