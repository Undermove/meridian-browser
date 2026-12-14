import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {launch} from './harness.mjs';

test('AI setup in Korean keeps the provider disclosure conditional', async () => {
  const b = await launch([], {args: ['--meridian-onboarding']});
  const ob = 'app.$.onboarding';
  const root = ob + '.shadowRoot';
  try {
    await b.waitFor(ob + '.open');
    await b.eval(`(() => {
      const o = ${ob};
      Object.assign(o, {steps_: ['hello', 'ai', 'try'], stepIndex_: 1,
        step_: 'ai', aiFound_: [{id: 'codex', name: 'Codex'}],
        aiBrand_: 'Codex', aiProvider_: 'codex'});
      return true;
    })()`);
    for (const [lang, label] of [['en', 'Not now'], ['ru', 'Не сейчас'],
        ['fr', 'Not now'], ['ko', '나중에'], ['ko-KR', '나중에']]) {
      await b.eval(`(async () => {
        document.documentElement.lang = '${lang}';
        ${ob}.requestUpdate();
        await ${ob}.updateComplete;
        return true;
      })()`);
      assert.equal(await b.eval(`${root}.querySelector('#aiNo').innerText.trim()`), label);
      if (lang.startsWith('ko')) {
        const text = await b.eval(`${root}.querySelector('.ai-ask').innerText`);
        for (const part of ['Codex', '설정하기', '로그인한 사이트', '방문 기록']) {
          assert.ok(text.includes(part), part);
        }
        assert.equal(await b.eval(`${root}.querySelector('#skip').innerText.trim()`), '건너뛰기');
      }
      if (process.env.MERIDIAN_SHOTS_DIR && ['en', 'ko-KR'].includes(lang)) {
        await new Promise(resolve => setTimeout(resolve, 900));
        await b.screenshot(path.join(process.env.MERIDIAN_SHOTS_DIR, lang + '-ai.png'));
      }
    }
    await b.eval(`${ob}.aiProvider_ = ''`);
    await b.waitFor(`!${root}.querySelector('.whisper').innerText.includes('방문 기록')`);
    assert.match(await b.eval(`${root}.querySelector('.whisper').innerText`), /로그인한 사이트/);
    await b.click(`${root}.querySelector('#aiNo')`);
    await b.waitFor(`${ob}.step_ === 'try'`);
  } finally {
    await b.close();
  }
});
