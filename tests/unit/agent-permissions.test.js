// What macOS prints when it refuses a coding agent a privacy permission (src/renderer/dev/agent-permissions.js).
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/agent-permissions.js'), 'utf8'), ctx);

test('refusals by permission', () => {
  assert.equal(ctx.permDenied('could not create image from display'), 'screen');
  assert.equal(ctx.permDenied('\x1b[31mcould not create\x1b[0m image from display'), 'screen', 'colours taken out');
  assert.equal(ctx.permDenied('  ⎿  could not create image from display\r\n'), 'screen');
  assert.equal(ctx.permDenied('execution error: System Events got an error: osascript is not allowed assistive access. (-25211)'), 'ax');
  assert.equal(ctx.permDenied('execution error: Not authorized to send Apple events to Mail. (-1743)'), 'auto');
  assert.equal(ctx.permDenied('ls: /Users/me/Library/Mail: Operation not permitted'), 'fda');
  // 09.12: an agent couldn't list the Desktop's screenshots and nothing said why.
  assert.equal(ctx.permDenied('ls: /Users/me/Desktop/Screenshots: Operation not permitted'), 'files');
  assert.equal(ctx.permDenied('ls: ~/Downloads: Operation not permitted'), 'files');
  assert.equal(ctx.permDenied('cat: /Users/me/Documents/a.txt: Operation not permitted'), 'files');
  assert.equal(ctx.permDenied('cp: /Volumes/USB/x: Operation not permitted'), 'files');
  assert.equal(ctx.permDenied('ls: /Users/me/DesktopApps: Operation not permitted'), '', 'not the Desktop');
  assert.equal(ctx.permDenied('rm: /tmp/x: Operation not permitted'), '', 'not a protected folder');
  assert.equal(ctx.permDenied('All tests passed'), '');
});
