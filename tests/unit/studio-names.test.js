'use strict';
// Studio's scripts share one page: a const or a function named twice keeps the whole second file out.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const dev = path.join(__dirname, '../../src/renderer/dev');

test('no two scripts of the Workbench page declare the same name', () => {
  const html = fs.readFileSync(path.join(dev, 'workbench.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([\w-]+\.js)"/g)].map((m) => m[1]).filter((f) => fs.existsSync(path.join(dev, f)));
  assert.ok(files.includes('studio-media.js') && files.length > 30);
  const at = new Map(), twice = [];
  for (const f of files) {
    const names = [...fs.readFileSync(path.join(dev, f), 'utf8').matchAll(/^(const|let|class|(?:async )?function\*?) +([\w$]+)/gm)];
    for (const [, kind, name] of names) {
      const was = at.get(name);
      // (A function over a function only replaces it.)
      if (was && was.f !== f && !(kind.includes('function') && was.kind.includes('function'))) twice.push(`${name}: ${was.f}, ${f}`);
      at.set(name, { f, kind });
    }
  }
  assert.deepStrictEqual(twice, []);
});
