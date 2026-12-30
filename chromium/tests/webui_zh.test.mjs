// Simplified Chinese: Meridian's own words from one table keyed by the English (zh_words.ts in the
// WebUI, WB_ZH_TEXT in the Workbench). zh-TW stays English; the English names still search (#390).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {launch, SB} from './harness.mjs';

// macOS takes the language from -AppleLanguages and ignores --lang (see webui_ko.test.mjs).
const ZH_ARGS = process.platform === 'darwin' ?
    ['--lang=zh-CN', '-AppleLanguages', '(zh-Hans)'] : ['--lang=zh-CN'];

test('Chinese WebUI words, with English kept for zh-TW and other languages', async () => {
  const b = await launch([]);
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    for (const lang of ['zh-CN', 'zh', 'zh-Hans-CN', 'zh-TW', 'en', 'fr', 'ko']) {
      const zh = /^zh(-cn|-hans|$)/i.test(lang);
      const result = await b.eval(`(async () => {
        document.documentElement.lang = '${lang}';
        const sidebar = app.$.tabstrip;
        sidebar.requestUpdate();
        await sidebar.updateComplete;
        const {FEATURES, featureMatch} = await import('./meridian/command_bar.js');
        const {settingLabel} = await import('./meridian/settings_index.js');
        const {tr} = await import('./meridian/improve_words.js');
        const library = FEATURES.find(f => f.id === 'library');
        const little = FEATURES.find(f => f.id === 'little');
        return [settingLabel('Air Traffic Control'),
                ${SB}.getElementById('tidyToday').textContent.trim(),
                ${SB}.getElementById('newTabButton').textContent.trim(),
                featureMatch(library, 'library'), featureMatch(library, '资料库'),
                featureMatch(little, '小窗口'),
                // A text built with a value goes through a pattern.
                tr('', 'Edit Space Theme'),
                tr('Смотрю', 'Looking at the page…', '페이지 확인 중…')];
      })()`);
      if (lang === 'ko') {
        assert.equal(result[0], '링크 열기 규칙');
        continue;
      }
      assert.deepEqual(result, [
        zh ? '链接规则' : 'Air Traffic Control',
        zh ? '整理' : 'Tidy',
        zh ? '新标签页' : 'New Tab',
        3, zh ? 3 : 0, zh ? 3 : 0,
        zh ? '编辑空间主题' : 'Edit Space Theme',
        zh ? '正在查看页面…' : 'Looking at the page…',
      ], lang);
    }
  } finally {
    await b.close();
  }
});

test('Chinese patterns put values where the Chinese wants them', async () => {
  const b = await launch([]);
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    const out = await b.eval(`(async () => {
      document.documentElement.lang = 'zh-CN';
      const {ZH, ZH_PATTERNS} = await import('./meridian/zh_words.js');
      const {zhText} = await import('./meridian/improve_words.js');
      // Every pattern's Chinese names each value at most once and no value it doesn't have.
      const bad = ZH_PATTERNS.filter(([en, zh]) => {
        const n = en.split('{}').length - 1;
        const used = [...zh.matchAll(/\\{(\\d+)\\}/g)].map(m => Number(m[1]));
        return used.some(i => i < 1 || i > n) || new Set(used).size !== used.length;
      }).map(([en]) => en);
      const example = ZH_PATTERNS.find(([en]) => en.split('{}').length === 3 && /^[^{]+\\{\\}[^{]+\\{\\}[^{]*$/.test(en));
      const filled = example ? example[0].replace('{}', 'AAA').replace('{}', 'BBB') : '';
      return {bad, count: Object.keys(ZH).length, unknown: zhText('A sentence no table has'),
              filled: filled ? zhText(filled) : 'AAA BBB'};
    })()`);
    assert.deepEqual(out.bad, []);
    assert.ok(out.count > 1000, 'the table has the UI words');
    assert.equal(out.unknown, 'A sentence no table has');
    assert.ok(out.filled.includes('AAA') && out.filled.includes('BBB'), out.filled);
  } finally {
    await b.close();
  }
});

test('Chinese browser: first space, command search and the Library', async () => {
  const b = await launch(['about:blank'], {args: ZH_ARGS});
  const bar = 'app.$.commandBar';
  const result = `${bar}.shadowRoot.querySelector('[data-id="library"]')`;
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    assert.match(await b.eval('document.documentElement.lang'), /^zh(-CN)?$/i);
    await b.waitFor(`${SB}.querySelector('.space-name')?.textContent.trim() === '个人'`);
    assert.equal(await b.eval(`${SB}.getElementById('newTabButton').textContent.trim()`), '新标签页');
    for (const query of ['library', '资料库']) {
      await b.eval(`${bar}.show(true, '${query}')`);
      await b.waitFor(`${result}?.textContent.includes('资料库')`);
    }
    await b.click(result);
    await b.waitFor("app.$.library.open && app.hasAttribute('library-open')");
    assert.match(await b.eval('app.$.library.shadowRoot.textContent'), /下载内容/);
  } finally {
    await b.close();
  }
});

test('Traditional Chinese stays English: the first space and the sidebar', async () => {
  const args = process.platform === 'darwin' ?
      ['--lang=zh-TW', '-AppleLanguages', '(zh-Hant)'] : ['--lang=zh-TW'];
  const b = await launch(['about:blank'], {args});
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    await b.waitFor(`${SB}.querySelector('.space-name')?.textContent.trim() === 'Personal'`);
    assert.equal(await b.eval(`${SB}.getElementById('newTabButton').textContent.trim()`), 'New Tab');
  } finally {
    await b.close();
  }
});

test('Chinese Workbench and Studio words', async () => {
  const b = await launch(['about:blank'], {args: ZH_ARGS});
  let page;
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    page = await b.page('chrome://workbench');
    await page.waitFor("!document.querySelector('#welcome').hidden", 15000);
    assert.equal(await page.eval('document.documentElement.lang'), 'zh-CN');
    assert.equal(await page.eval("document.querySelector('#open-folder').textContent.trim()"), '打开项目文件夹');
    assert.equal(await page.eval("wbLabel('Secrets vault')"), '机密保险库');
    assert.equal(await page.eval("wbLabel('More')"), '更多');
    // An English side built with a value.
    assert.equal(await page.eval("wbZh('Jump to chat')"), await page.eval("WB_ZH_TEXT.get('Jump to chat')"));
    assert.equal(await page.eval("StudioWords.T.zh.dock.phone"), '手机');
    assert.deepEqual(await page.eval("StudioWords.stepWords('Write', {file_path: '/a/b/notes.md'}, 'zh')"),
                     ['pencil', '已创建 notes.md', '正在创建 notes.md']);
  } finally {
    page?.close();
    await b.close();
  }
});
