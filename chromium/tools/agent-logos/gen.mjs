#!/usr/bin/env node
// The agents' marks, one list for the Workbench page (src/renderer/agent-logos.js) and the browser
// UI (chrome/browser/resources/webui_browser/meridian/agent_logos.ts in the Chromium checkout).
//
// Only marks whose owners allow showing them next to the product's name ("works with X") are drawn;
// the others get a neutral tile with a plain glyph (no letters, no brand colours). Where each mark
// comes from and why a brand gets the tile: LICENSES.md next to this file. The originals are in
// source/, unmodified; below they are only reduced (no mask/clip/style, one gradient, ids made per
// use) and, where the owner ships a single-colour variant, drawn in currentColor.
//
// Usage: node chromium/tools/agent-logos/gen.mjs [<chromium src>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');

// `body`: the inside of an <svg viewBox>; `{id}` becomes an id unique to each drawing.
const MARKS = {
  // Gemini CLI's icon (geminicli.com brand assets): its own dark tile, so it reads on light and dark.
  gemini: {
    viewBox: '0 0 512 512',
    body: '<path fill="#1E1E2E" d="M418.569 0H93.4308C41.8304 0 0 41.8304 0 93.4308V418.569C0 470.17 41.8304 512 93.4308 512H418.569C470.17 512 512 470.17 512 418.569V93.4308C512 41.8304 470.17 0 418.569 0Z"/>' +
      '<path fill="url(#{id})" d="M419.776 0.00781248C470.82 0.654592 512 42.2332 512 93.4296V418.572L511.992 419.776C511.344 470.82 469.768 512 418.572 512H93.4296C41.83 512 0.00052574 470.168 0 418.572V93.4296C0.000523248 42.2332 41.1792 0.654596 92.2228 0.00781248L93.4296 0H418.572L419.776 0.00781248ZM93.4296 29.8984C58.3424 29.899 29.899 58.3424 29.8984 93.4296V418.572C29.899 453.656 58.3424 482.1 93.4296 482.1H418.572C453.656 482.1 482.1 453.656 482.1 418.572V93.4296C482.1 58.3424 453.656 29.899 418.572 29.8984H93.4296ZM357.926 223.129V301.274L154.754 398.949V342.297L321.199 262.199L154.754 182.106V125.453L357.926 223.129Z"/>' +
      '<defs><linearGradient id="{id}" x1="0" y1="257.869" x2="512" y2="257.869" gradientUnits="userSpaceOnUse"><stop stop-color="#217BFE"/><stop offset="0.335283" stop-color="#078EFB"/><stop offset=".7" stop-color="#AC87EB"/><stop offset="1" stop-color="#EE4D5D"/></linearGradient></defs>',
  },
  // GitHub's Copilot octicon (primer/octicons, MIT): a single-colour UI icon; 16 and 24 px drawings.
  copilot: {
    viewBox: '0 0 24 24',
    body: '<path fill="currentColor" d="M23.922 16.992c-.861 1.495-5.859 5.023-11.922 5.023-6.063 0-11.061-3.528-11.922-5.023A.641.641 0 0 1 0 16.736v-2.869a.841.841 0 0 1 .053-.22c.372-.935 1.347-2.292 2.605-2.656.167-.429.414-1.055.644-1.517a10.195 10.195 0 0 1-.052-1.086c0-1.331.282-2.499 1.132-3.368.397-.406.89-.717 1.474-.952 1.399-1.136 3.392-2.093 6.122-2.093 2.731 0 4.767.957 6.166 2.093.584.235 1.077.546 1.474.952.85.869 1.132 2.037 1.132 3.368 0 .368-.014.733-.052 1.086.23.462.477 1.088.644 1.517 1.258.364 2.233 1.721 2.605 2.656a.832.832 0 0 1 .053.22v2.869a.641.641 0 0 1-.078.256ZM12.172 11h-.344a4.323 4.323 0 0 1-.355.508C10.703 12.455 9.555 13 7.965 13c-1.725 0-2.989-.359-3.782-1.259a2.005 2.005 0 0 1-.085-.104L4 11.741v6.585c1.435.779 4.514 2.179 8 2.179 3.486 0 6.565-1.4 8-2.179v-6.585l-.098-.104s-.033.045-.085.104c-.793.9-2.057 1.259-3.782 1.259-1.59 0-2.738-.545-3.508-1.492a4.323 4.323 0 0 1-.355-.508h-.016.016Zm.641-2.935c.136 1.057.403 1.913.878 2.497.442.544 1.134.938 2.344.938 1.573 0 2.292-.337 2.657-.751.384-.435.558-1.15.558-2.361 0-1.14-.243-1.847-.705-2.319-.477-.488-1.319-.862-2.824-1.025-1.487-.161-2.192.138-2.533.529-.269.307-.437.808-.438 1.578v.021c0 .265.021.562.063.893Zm-1.626 0c.042-.331.063-.628.063-.894v-.02c-.001-.77-.169-1.271-.438-1.578-.341-.391-1.046-.69-2.533-.529-1.505.163-2.347.537-2.824 1.025-.462.472-.705 1.179-.705 2.319 0 1.211.175 1.926.558 2.361.365.414 1.084.751 2.657.751 1.21 0 1.902-.394 2.344-.938.475-.584.742-1.44.878-2.497Z"/><path fill="currentColor" d="M14.5 14.25a1 1 0 0 1 1 1v2a1 1 0 0 1-2 0v-2a1 1 0 0 1 1-1Zm-5 0a1 1 0 0 1 1 1v2a1 1 0 0 1-2 0v-2a1 1 0 0 1 1-1Z"/>',
    small: {
      viewBox: '0 0 16 16',
      body: '<path fill="currentColor" d="M7.998 15.035c-4.562 0-7.873-2.914-7.998-3.749V9.338c.085-.628.677-1.686 1.588-2.065.013-.07.024-.143.036-.218.029-.183.06-.384.126-.612-.201-.508-.254-1.084-.254-1.656 0-.87.128-1.769.693-2.484.579-.733 1.494-1.124 2.724-1.261 1.206-.134 2.262.034 2.944.765.05.053.096.108.139.165.044-.057.094-.112.143-.165.682-.731 1.738-.899 2.944-.765 1.23.137 2.145.528 2.724 1.261.566.715.693 1.614.693 2.484 0 .572-.053 1.148-.254 1.656.066.228.098.429.126.612.012.076.024.148.037.218.924.385 1.522 1.471 1.591 2.095v1.872c0 .766-3.351 3.795-8.002 3.795Zm0-1.485c2.28 0 4.584-1.11 5.002-1.433V7.862l-.023-.116c-.49.21-1.075.291-1.727.291-1.146 0-2.059-.327-2.71-.991A3.222 3.222 0 0 1 8 6.303a3.24 3.24 0 0 1-.544.743c-.65.664-1.563.991-2.71.991-.652 0-1.236-.081-1.727-.291l-.023.116v4.255c.419.323 2.722 1.433 5.002 1.433ZM6.762 2.83c-.193-.206-.637-.413-1.682-.297-1.019.113-1.479.404-1.713.7-.247.312-.369.789-.369 1.554 0 .793.129 1.171.308 1.371.162.181.519.379 1.442.379.853 0 1.339-.235 1.638-.54.315-.322.527-.827.617-1.553.117-.935-.037-1.395-.241-1.614Zm4.155-.297c-1.044-.116-1.488.091-1.681.297-.204.219-.359.679-.242 1.614.091.726.303 1.231.618 1.553.299.305.784.54 1.638.54.922 0 1.28-.198 1.442-.379.179-.2.308-.578.308-1.371 0-.765-.123-1.242-.37-1.554-.233-.296-.693-.587-1.713-.7Z"/><path fill="currentColor" d="M6.25 9.037a.75.75 0 0 1 .75.75v1.501a.75.75 0 0 1-1.5 0V9.787a.75.75 0 0 1 .75-.75Zm4.25.75v1.501a.75.75 0 0 1-1.5 0V9.787a.75.75 0 0 1 1.5 0Z"/>',
    },
  },
  // Cursor's cube (cursor.com/brand; the path as in Simple Icons, CC0): black-and-white brand, so currentColor.
  cursor: {
    viewBox: '0 0 24 24',
    body: '<path fill="currentColor" d="M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23"/>',
  },
  // OpenCode's mark (anomalyco/opencode packages/identity, MIT). It ships a dark and a light tile;
  // the mark itself is drawn in currentColor with its inner block at the light variant's contrast.
  opencode: {
    viewBox: '96 64 320 384',
    body: '<path fill="currentColor" opacity=".3" d="M320 224v128H192V224h128Z"/><path fill="currentColor" fill-rule="evenodd" d="M384 416H128V96h256v320ZM320 160H192v192h128V160Z"/>',
  },
  // Qwen Code's single-colour icon (QwenLM/qwen-code packages/zed-extension, Apache-2.0).
  qwen: {
    viewBox: '0 0 141.38 140',
    body: '<path fill="currentColor" d="m140.93 85-16.35-28.33-1.93-3.34 8.66-15a3.323 3.323 0 0 0 0-3.34l-9.62-16.67c-.3-.51-.72-.93-1.22-1.22s-1.07-.45-1.67-.45H82.23l-8.66-15a3.33 3.33 0 0 0-2.89-1.67H51.43c-.59 0-1.17.16-1.66.45-.5.29-.92.71-1.22 1.22L32.19 29.98l-1.92 3.33H12.96c-.59 0-1.17.16-1.66.45-.5.29-.93.71-1.22 1.22L.45 51.66a3.323 3.323 0 0 0 0 3.34l18.28 31.67-8.66 15a3.32 3.32 0 0 0 0 3.34l9.62 16.67c.3.51.72.93 1.22 1.22s1.07.45 1.67.45h36.56l8.66 15a3.35 3.35 0 0 0 2.89 1.67h19.25a3.34 3.34 0 0 0 2.89-1.67l18.28-31.67h17.32c.6 0 1.17-.16 1.67-.45s.92-.71 1.22-1.22l9.62-16.67a3.323 3.323 0 0 0 0-3.34ZM51.44 3.33 61.07 20l-9.63 16.66h76.98l-9.62 16.66H45.67l-11.54-20zM57.21 120H22.58l9.63-16.67h19.25l-38.5-66.67h19.25l9.62 16.67L68.78 100l-11.55 20Zm61.59-33.34-9.62-16.67-38.49 66.67-9.63-16.67 9.63-16.66 26.94-46.67h23.1l17.32 30z"/>',
  },
  // LM Studio's icon (lmstudio.ai/brand): its own tile.
  lmstudio: {
    viewBox: '0 0 512 512',
    body: '<path fill="url(#{id})" d="M0 179.2C0 116.474 0 85.1112 12.2073 61.1531C22.9451 40.0789 40.0789 22.9451 61.1531 12.2073C85.1112 0 116.474 0 179.2 0H332.8C395.526 0 426.889 0 450.847 12.2073C471.921 22.9451 489.055 40.0789 499.793 61.1531C512 85.1112 512 116.474 512 179.2V332.8C512 395.526 512 426.889 499.793 450.847C489.055 471.921 471.921 489.055 450.847 499.793C426.889 512 395.526 512 332.8 512H179.2C116.474 512 85.1112 512 61.1531 499.793C40.0789 489.055 22.9451 471.921 12.2073 450.847C0 426.889 0 395.526 0 332.8V179.2Z"/>' +
      '<g fill="#fff"><rect opacity=".25" x="128" y="84" width="224" height="44" rx="22"/><rect x="64" y="84" width="224" height="44" rx="22"/><rect opacity=".25" x="224" y="144" width="224" height="44" rx="22"/><rect x="160" y="144" width="224" height="44" rx="22"/><rect opacity=".25" x="168" y="204" width="224" height="44" rx="22"/><rect x="104" y="204" width="224" height="44" rx="22"/><rect opacity=".25" x="112" y="264" width="224" height="44" rx="22"/><rect x="48" y="264" width="224" height="44" rx="22"/><rect opacity=".25" x="176" y="324" width="224" height="44" rx="22"/><rect x="112" y="324" width="224" height="44" rx="22"/><rect opacity=".25" x="304" y="384" width="152" height="44" rx="22"/><rect x="240" y="384" width="152" height="44" rx="22"/></g>' +
      '<defs><linearGradient id="{id}" x1="-219.792" y1="229.426" x2="239.06" y2="702.601" gradientUnits="userSpaceOnUse"><stop stop-color="#6E7EF3"/><stop offset="1" stop-color="#4F13BE"/></linearGradient></defs>',
  },
};

// The neutral tiles: a quiet square and a plain glyph in the text colour (no letters, no brand colours).
const TILE = '<rect width="24" height="24" rx="6" fill="currentColor" opacity=".11"/>';
const GLYPH = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" opacity=".78"';
const TILES = {
  // A command-line agent: a prompt.
  cli: TILE + `<path ${GLYPH} d="m7.5 8.5 3.5 3.5-3.5 3.5M12.5 16h4"/>`,
  // A desktop app: a window.
  app: TILE + `<rect ${GLYPH} x="6" y="7" width="12" height="10" rx="1.6"/><path ${GLYPH} d="M6 10h12"/>`,
  // An AI agent without its maker's mark (Claude Code, Codex…): a filled four-point spark, coloured
  // by the page per agent (never the maker's logo; a terminal's prompt is only for real shells).
  agent: TILE + '<path fill="currentColor" opacity=".9" d="M12 5.2c.5 3.3 1.5 5.3 3.3 6.1 0 0 .9.4 3.5.7-2.6.3-3.5.7-3.5.7-1.8.8-2.8 2.8-3.3 6.1-.5-3.3-1.5-5.3-3.3-6.1 0 0-.9-.4-3.5-.7 2.6-.3 3.5-.7 3.5-.7 1.8-.8 2.8-2.8 3.3-6.1z"/>',
  // A model on an API key or a model server: a spark.
  model: TILE + `<path ${GLYPH} d="M12 6.5v3M12 14.5v3M6.5 12h3M14.5 12h3M8.6 8.6l1.6 1.6M13.8 13.8l1.6 1.6M15.4 8.6l-1.6 1.6M10.2 13.8l-1.6 1.6"/>`,
};

// What each id draws: an agent kind (Workbench), a provider id (Settings › AI, Ask), an MCP client
// id (Settings › Connect, onboarding). Anything else: the cli tile.
const ALIASES = {
  gemini: 'gemini', 'gemini-cli': 'gemini',
  copilot: 'copilot', 'github-copilot': 'copilot',
  cursor: 'cursor', 'cursor-agent': 'cursor',
  opencode: 'opencode',
  qwen: 'qwen', 'qwen-code': 'qwen',
  lmstudio: 'lmstudio',
  // Tiles: Anthropic (Claude, Claude Code, Claude Desktop) and OpenAI (Codex, ChatGPT) ask for
  // written permission; Goose (LF Projects), Ollama, Factory (Droid), Amp and Microsoft (VS Code,
  // Visual Studio) don't allow it or say nothing: LICENSES.md.
  claude: 'tile:agent', 'claude-code': 'tile:agent', codex: 'tile:agent', amp: 'tile:agent', goose: 'tile:agent', droid: 'tile:agent', grok: 'tile:agent', shell: 'tile:cli',
  'sandbox-claude': 'tile:agent', 'sandbox-codex': 'tile:agent', 'sandbox-shell': 'tile:cli',
  'claude-desktop': 'tile:app', vscode: 'tile:app', visualstudio: 'tile:app', windsurf: 'tile:app',
  api: 'tile:model', anthropic: 'tile:model', openai: 'tile:model', openrouter: 'tile:model', xai: 'tile:model', mistral: 'tile:model',
  deepseek: 'tile:model', groq: 'tile:model', ollama: 'tile:model', custom: 'tile:model', cloud: 'tile:model',
};

const json = (v) => JSON.stringify(v, null, 2);
const data = { marks: MARKS, tiles: TILES, aliases: ALIASES };

// ---------------------------------------------------------------- the Workbench page (plain script)
const js = `/* Generated by chromium/tools/agent-logos/gen.mjs — edit that, then rerun it. */
/* The agents' marks: official ones where the owner allows them next to the name, a neutral tile
 * otherwise (chromium/tools/agent-logos/LICENSES.md). agentLogoSvg(id, size) -> an <svg> string. */
(function () {
  const DATA = ${json(data)};
  let seq = 0;
  function agentLogoSvg(id, size) {
    size = size || 16;
    const key = DATA.aliases[id] || (DATA.marks[id] ? id : 'tile:cli');
    const label = key.startsWith('tile:') ? 'is-tile' : 'is-mark';
    let viewBox = '0 0 24 24';
    let body;
    if (key.startsWith('tile:')) body = DATA.tiles[key.slice(5)];
    else {
      const m = size <= 18 && DATA.marks[key].small ? DATA.marks[key].small : DATA.marks[key];
      viewBox = m.viewBox;
      const uid = 'al' + (++seq);
      body = m.body.replace(/\\{id\\}/g, uid);
    }
    return '<svg class="agent-logo ' + label + '" data-logo="' + key + '" width="' + size + '" height="' + size +
      '" viewBox="' + viewBox + '" aria-hidden="true" focusable="false">' + body + '</svg>';
  }
  // Whether id draws its maker's own mark (not the neutral tile).
  const agentHasLogo = (id) => !String(DATA.aliases[id] || (DATA.marks[id] ? id : 'tile:')).startsWith('tile:');
  if (typeof window !== 'undefined') { window.agentLogoSvg = agentLogoSvg; window.agentHasLogo = agentHasLogo; }
  if (typeof module !== 'undefined') module.exports = { agentLogoSvg, agentHasLogo, DATA };
})();
`;
fs.writeFileSync(path.join(REPO, 'src/renderer/agent-logos.js'), js);
console.log('wrote src/renderer/agent-logos.js');

// ---------------------------------------------------------------- the browser UI (Lit)
// Lit parses SVG children only inside an <svg> of the same template, so each mark is one html``
// template (as icons.ts does); ids come in through bindings.
const lit = (body, ids) => body
  .replace(/url\(#\{id\}\)/g, 'url(#${id})')
  .replace(/id="\{id\}"/g, 'id="${id}"');
const entries = [];
for (const [key, m] of Object.entries(MARKS)) {
  for (const [variant, v] of [['', m], ['-small', m.small]]) {
    if (!v) continue;
    entries.push(`  '${key}${variant}': (s: number, ${v.body.includes('{id}') ? 'id' : '_id'}: string) => html\`<svg class="agent-logo is-mark" data-logo="${key}" width="\${s}" height="\${s}" viewBox="${v.viewBox}" aria-hidden="true" focusable="false">${lit(v.body)}</svg>\`,`);
  }
}
for (const [key, body] of Object.entries(TILES)) {
  entries.push(`  'tile:${key}': (s: number, _id: string) => html\`<svg class="agent-logo is-tile" data-logo="tile:${key}" width="\${s}" height="\${s}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>\`,`);
}
const ts = `// Copyright 2026 The Meridian Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

// Generated by chromium/tools/agent-logos/gen.mjs in the Meridian repo: edit
// that, then rerun it. The agents' marks: official ones where the owner allows
// them next to the product's name, a neutral tile otherwise (see LICENSES.md
// there).

import {html} from '//resources/lit/v3_0/lit.rollup.js';
import type {TemplateResult} from '//resources/lit/v3_0/lit.rollup.js';

type Draw = (size: number, id: string) => TemplateResult;

const DRAW: {[key: string]: Draw} = {
${entries.join('\n')}
};

const ALIASES: {[id: string]: string} = ${JSON.stringify(ALIASES, null, 2).replace(/"/g, "'").replace(/\n}/, ',\n}')};

let seq = 0;

function keyOf(id: string): string {
  return ALIASES[id] || (DRAW[id] ? id : 'tile:cli');
}

// Whether \`id\` draws its maker's own mark (not the neutral tile).
export function agentHasLogo(id: string): boolean {
  return !keyOf(id).startsWith('tile:');
}

// The mark of an agent kind, provider or MCP client id, \`size\` px square.
export function agentLogo(id: string, size = 16): TemplateResult {
  const key = keyOf(id);
  const small = size <= 18 && DRAW[key + '-small'] ? key + '-small' : key;
  return DRAW[small]!(size, 'al' + (++seq));
}
`;
const src = process.argv[2] || process.env.MERIDIAN_CHROMIUM_SRC;
if (src) {
  const out = path.join(src, 'chrome/browser/resources/webui_browser/meridian/agent_logos.ts');
  fs.writeFileSync(out, ts);
  console.log('wrote', out);
}
