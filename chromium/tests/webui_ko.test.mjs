import {test} from 'node:test';
import assert from 'node:assert/strict';
import {launch, SB} from './harness.mjs';

// macOS takes the browser's language from the system and ignores --lang; there the
// launch's own NSUserDefaults argument (-AppleLanguages) sets it. Chromium also reads its
// value as a URL, so a tab for it opens beside about:blank: harmless here.
const KO_ARGS = process.platform === 'darwin' ?
    ['--lang=ko', '-AppleLanguages', '(ko)'] : ['--lang=ko'];

test('Korean WebUI keeps English command names searchable', async () => {
  const b = await launch([]);
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    for (const lang of ['ko', 'ko-KR', 'en', 'fr', 'ru']) {
      const korean = lang.startsWith('ko');
      const result = await b.eval(`(async () => {
        document.documentElement.lang = '${lang}';
        const sidebar = app.$.tabstrip;
        sidebar.requestUpdate();
        await sidebar.updateComplete;
        const {FEATURES, SETTINGS_FEATURES, featureMatch} =
            await import('./meridian/command_bar.js');
        const {settingLabel} = await import('./meridian/settings_index.js');
        const archive = FEATURES.find(f => f.id === 'archive');
        const pin = FEATURES.find(f => f.id === 'pin');
        const library = FEATURES.find(f => f.id === 'library');
        const theme = SETTINGS_FEATURES.find(f => f.id === 'set:theme');
        return [settingLabel('Air Traffic Control'), settingLabel('Mission Control'),
                ${SB}.getElementById('tidyToday').textContent.trim(),
                ${SB}.getElementById('newTabButton').textContent.trim(),
                featureMatch(library, 'library'), featureMatch(library, '라이브러리'),
                featureMatch(theme, 'theme'), featureMatch(theme, '테마'),
                featureMatch(archive, '닫은 탭'), featureMatch(archive, '보관한 탭'),
                featureMatch(pin, '탭 고정 해제'), featureMatch(pin, 'unpin')];
      })()`);
      assert.deepEqual(result, [
        korean ? '링크 열기 규칙' : 'Air Traffic Control',
        korean ? '미션 컨트롤' : 'Mission Control',
        korean ? '자동 정리' : 'Tidy',
        korean ? '새 탭' : 'New Tab', 3, korean ? 3 : 0, 3, korean ? 3 : 0,
        korean ? 2 : 0, korean ? 2 : 0, korean ? 2 : 0, 2,
      ]);
    }
  } finally {
    await b.close();
  }
});

test('Korean command search opens the library and keeps the English alias', async () => {
  const b = await launch(['about:blank'], {args: KO_ARGS});
  const bar = 'app.$.commandBar';
  const result = `${bar}.shadowRoot.querySelector('[data-id="library"]')`;
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    assert.match(await b.eval('document.documentElement.lang'), /^ko(-|$)/i);
    await b.waitFor(`${SB}.querySelector('.space-name')?.textContent.trim() === '개인용'`);
    await b.eval(`${bar}.show(true, '미니 창')`);
    await b.waitFor(`${bar}.shadowRoot.querySelector('[data-id="little"]')?.textContent.includes('미니 창')`);
    for (const query of ['닫은 탭', '최근에 닫은 탭', '보관한 탭']) {
      await b.eval(`${bar}.show(true, '${query}')`);
      await b.waitFor(`${bar}.shadowRoot.querySelector('[data-id="archive"]')?.textContent.includes('보관함')`);
    }
    for (const query of ['library', '라이브러리']) {
      await b.eval(`${bar}.show(true, '${query}')`);
      await b.waitFor(`${result}?.textContent.includes('라이브러리')`);
    }
    await b.click(result);
    await b.waitFor("app.$.library.open && app.hasAttribute('library-open')");
    assert.match(await b.eval('app.$.library.shadowRoot.textContent'), /다운로드/);
  } finally {
    await b.close();
  }
});

test('Korean Workbench localizes static controls without changing command IDs', async () => {
  const b = await launch(['about:blank'], {args: KO_ARGS});
  let page;
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    page = await b.page('chrome://workbench');
    await page.waitFor("!document.querySelector('#welcome').hidden", 15000);
    assert.equal(await page.eval("document.querySelector('#open-folder').textContent.trim()"), '프로젝트 폴더 열기');
    await page.waitFor("document.querySelector('#browser-tools .label')?.textContent.includes('브라우저 도구')");
    assert.equal(await page.eval("StudioWords.T.ko.personas.manager.name"), '업무 관리자');
    assert.equal(await page.eval("wbLabel('Secrets vault')"), '시크릿 보관소');
    assert.match(await page.eval("StudioWords.T.ko.cc.modeHints.edits"), /이 작업에 속한 파일/);
    assert.equal(await page.eval("StudioWords.T.ko.dock.phone"), '휴대전화');
    assert.equal(await page.eval("StudioWords.T.ko.demos.list.find(item => item.id === 'phone').label"),
                 '휴대전화로 보기');
    assert.equal(await page.eval("wbLabel('More')"), '더 보기');
    assert.equal(await page.eval("document.querySelector('#term-new').title"), '새 셸');
    assert.equal(await page.eval("builtinCommands().find(c => c.id === 'shell').displayTitle"),
                 '터미널에서 새 셸 열기');
  } finally {
    page?.close();
    await b.close();
  }
});

test('Korean tab sleep settings explain reloading and exceptions', async () => {
  const b = await launch(['about:blank'], {args: KO_ARGS});
  const settings = 'app.$.settings.shadowRoot';
  try {
    await b.waitFor(`${SB}.getElementById('newTabButton')`);
    await b.eval('app.$.tabstrip.runCommand(13, 0)');
    await b.waitFor(`app.$.settings.open && ${settings}.getElementById('member')`);
    await b.click(`${settings}.querySelector('.tab[data-id="general"]')`);
    await b.waitFor(`${settings}.getElementById('sleepAfter')`);
    const text = await b.eval(`${settings}.getElementById('general').textContent`);
    assert.match(text, /통합 검색창/);
    assert.match(text, /다시 열면 새로고침됩니다/);
    assert.match(text, /입력한 내용이 있는 탭은 제외됩니다/);
  } finally {
    await b.close();
  }
});

test('Korean profile data warning names saved passwords and keeps tabs open', async () => {
  const b = await launch(['about:blank'], {args: KO_ARGS});
  const settings = 'app.$.settings.shadowRoot';
  try {
    await b.waitFor('app.$.tabstrip.state_?.spaces.length');
    await b.eval("app.$.settings.show(app.$.tabstrip.state_.spaces, 'profiles')");
    const clear = `${settings}.querySelector('.row.profile button.btn')`;
    await b.waitFor(`!!${clear}`);
    await b.click(clear);
    await b.waitFor(`!!${settings}.getElementById('profileConfirm')`);
    const text = await b.eval(`${settings}.querySelector('.confirm-card p').textContent`);
    assert.match(await b.eval(`${settings}.querySelector('.confirm-card h3').textContent`),
                 /프로필의 인터넷 사용 데이터를 삭제할까요/);
    assert.match(text, /방문 기록, 저장된 비밀번호/);
    assert.match(text, /Chromium에 저장한 북마크/);
    assert.match(text, /열려 있는 탭은 그대로 유지됩니다/);
    await b.click(`${settings}.querySelector('.confirm-actions button:not(.danger)')`);
    await b.waitFor(`!${settings}.getElementById('profileConfirm')`);
  } finally {
    await b.close();
  }
});
