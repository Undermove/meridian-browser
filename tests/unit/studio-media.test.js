'use strict';
// Pictures in an answer: which files are shown, and that nothing else is ever loaded.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const DEV = path.join(__dirname, '../../src/renderer/dev');
const read = (f) => fs.readFileSync(path.join(DEV, f), 'utf8');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = vm.createContext({
  ST: { lang: 'en' }, S: {}, stfw: () => ({ copyCode: 'Copy' }), IS_MAC: true, esc, icon: () => '', basename: (p) => p.split('/').pop(),
  StudioTranscript: { inside: (p, root) => (p.startsWith(`${root}/`) ? p.slice(root.length + 1) : '') },
  stCurrent: () => ({ root: '/w/shop' }), copyOf: () => null,
});
vm.runInContext(read('studio-media.js'), page);
const studio = read('studio.js');
const from = studio.indexOf('function stText(text');
vm.runInContext(studio.slice(from, studio.indexOf('\n', studio.indexOf('const ST_FILE_EXT', from))), page);
const run = (code) => vm.runInContext(code, page);
const where = (to, copy = '') => run(`stPicPath(${JSON.stringify(to)}, '/w/shop', ${JSON.stringify(copy)})`);
const html = (t) => run(`stText(${JSON.stringify(t)}, { pics: true })`);

test('a picture is a file of the project, of the chat’s copy, or a temp one', () => {
  for (const [to, want] of [
    ['shots/a.png', 'shots/a.png'], ['./shots/../b.JPG', 'b.JPG'], ['shots\\a.webp', 'shots/a.webp'], ['my%20shot.png', 'my shot.png'], ['logo.svg', 'logo.svg'],
    ['/w/shop/shots/a.png', 'shots/a.png'], ['file:///w/shop/a.gif', 'a.gif'], ['/private/tmp/x/a.png', '/private/tmp/x/a.png'], ['/var/folders/a/b.png', '/var/folders/a/b.png'],
  ]) assert.equal(where(to), want, to);
  assert.equal(where('/w/shop.chats/one/a.png', '/w/shop.chats/one'), 'a.png');
});

test('never one from the internet, from outside, or of another kind', () => {
  for (const to of ['https://example.com/a.png', 'http://x/a.png', '//example.com/a.png', '\\\\server\\share\\a.png', 'javascript:alert(1)//a.png', 'JAVASCRIPT:x.png', 'data:image/png;base64,AAAA', 'blob:x/a.png', 'chrome://x/a.png',
    '../a.png', 'shots/../../a.png', '%2e%2e/a.png', '/w/shop/../secret/a.png', '/tmp/../Users/me/a.png', '/Users/me/Desktop/a.png', '~/Desktop/a.png', '/tmp/a.svg', 'a.png\nb', 'a|b.png', 'a.html', 'notes.md', '.env', 'clip.avi', 'clip.mp4.html', 'https://example.com/a.mp4', '../a.webm', '/Users/me/Desktop/a.mov', '']) assert.equal(where(to), '', to);
});

test('a video is shown like a picture, with ▶ and its own words', () => {
  const one = html('![Demo](shots/demo.webm)');
  assert.match(one, /<figure class="st-pics" data-pics="\|shots\/demo\.webm" data-picwait>/);
  assert.match(one, /aria-label="Play the video: Demo"/);
  assert.match(one, /st-pic-play/);
  assert.doesNotMatch(one, /<video/);
  assert.doesNotMatch(html('![Before](a.png)'), /st-pic-play|Play the video/);
});

test('a line of pictures; pictures in a row are one frame', () => {
  const one = html('Look:\n\n![Before](a.png)\n\nThen');
  assert.match(one, /<p>Look:<\/p><figure class="st-pics" data-pics="\|a\.png" data-picwait>/);
  assert.doesNotMatch(one, /data-picgo|aria-roledescription/);
  const two = html('![Before](a.png)\n\n![After](b.png)\n![](c.png) ![d](<d e.png>)\nend');
  assert.equal(two.match(/<figure/g).length, 1);
  assert.match(two, /data-pics="\|a\.png\n\|b\.png\n\|c\.png\n\|d e\.png"/);
  assert.match(two, /role="group" aria-roledescription="carousel" aria-label="Pictures: 4"/);
  assert.match(two, /<span>Before<\/span><small>1 of 4<\/small>/);
  assert.match(two, /<p>end<\/p>/);
  run(`STPIC.at.set('|a.png\\n|b.png', 1)`);
  assert.match(html('![Before](a.png)\n![After](b.png)'), /<span>After<\/span><small>2 of 2<\/small>/);
  run(`STPIC.pics.set('|gone.png', { state: 'gone' })`);
  assert.equal(html('![x](gone.png)'), '<p class="st-pic-none">The picture didn’t open: gone.png</p>');
});

test('the rest stays text: a link for the internet, code as code, words escaped', () => {
  const net = html('![chart](https://example.com/chart.png)');
  assert.match(net, /<p><a class="st-a" href="https:\/\/example\.com\/chart\.png"[^>]*>chart<\/a><\/p>/);
  assert.doesNotMatch(net, /<img|<figure|!/);
  assert.match(html('see ![the shot](shots/a.png) here'), /<p>see <button[^>]*data-openfile="shots\/a\.png">the shot<\/button> here<\/p>/);
  assert.doesNotMatch(html('![x](javascript:alert)'), /<img|<a |<figure/);
  assert.match(html('```\n![a](a.png)\n```'), /<pre>!\[a\]\(a\.png\)<\/pre>/);
  assert.doesNotMatch(html('![a](a.png'), /<figure/);
  const bad = html('![<img src=x onerror=1>](a.png)\n!["><b>](b.png)');
  assert.doesNotMatch(bad, /<img src|<b>/);
  // (Only an answer shows pictures: not a plan, not the person’s own words.)
  assert.doesNotMatch(run(`stText('![a](a.png)')`), /<figure/);
});

test('every language has the same words', () => {
  assert.ok(run(`Object.values(STPIC_WORDS).every((w) => Object.keys(w).join() === Object.keys(STPIC_WORDS.en).join())`));
});
