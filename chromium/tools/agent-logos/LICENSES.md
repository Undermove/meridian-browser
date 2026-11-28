# Agent marks: sources, licences, brand rules

Meridian shows an agent's mark next to its name only to say which tool a row, a tab or a button
is about: nominative use, "works with X". The marks are never Meridian's own branding, never
bigger than the name next to them, and never suggest the maker endorses or partners with Meridian.
They are drawn only at their original proportions: scaled, and (where the maker ships a
single-colour version) in the text colour. Licences of the drawing files don't give trademark
rights; the trademarks stay with their owners.

Where an owner asks for written permission, or says nothing we could rely on, the agent gets a
**neutral tile**: a light square with a plain glyph (a prompt for command-line agents, a window for
desktop apps, a spark for models on an API key), no letters and no brand colours. The name next to
it says what it is.

Checked 28.11.2026. Originals, unmodified, are in `source/`; `gen.mjs` reduces them (drops
masks/clips/styles, one gradient per mark, ids unique per drawing) and writes
`src/renderer/agent-logos.js` and the browser UI's `agent_logos.ts`.

## Marks shown

| Agent | File (in `source/`) | Where it comes from | Licence of the file | Brand rules and how we follow them |
|---|---|---|---|---|
| Gemini CLI | `gemini-cli-icon_full-color.svg` | https://geminicli.com/brandassets/gemini-cli-icon_full-color.svg (Gemini CLI brand assets; monotone variants there too) | No licence stated; Google trademark | Google's co-branding rules (https://partnermarketinghub.withgoogle.com/brands/google/use-cases/product-co-branding/): say "works with / integrates with", use product icons only when needed, never alone, nothing that looks like it comes from Google. Shown only next to the name "Gemini"; full-colour icon as published (its own tile reads on light and dark). |
| GitHub Copilot | `octicons-copilot-16.svg`, `octicons-copilot-24.svg` | https://github.com/primer/octicons (icons/copilot-16.svg, copilot-24.svg) | MIT, © GitHub Inc. (`source/octicons-LICENSE.txt`) | GitHub logo rules (https://brand.github.com/foundations/logo): a permitted mark may show that a project integrates with GitHub, unmodified, less prominent than your own mark, no implied endorsement. The octicon is a single-colour UI icon, drawn in the text colour. |
| Cursor | `simple-icons-cursor.svg` | Path from Simple Icons 16.38.1 (CC0), whose source is https://cursor.com/brand | Drawing CC0 (Simple Icons); trademark Anysphere | cursor.com/brand publishes the cube with no third-party rules; the brand is black/white, so it is drawn in the text colour, unmodified. Name: "Cursor" (not "Cursor AI"). Judgement call: no explicit permission either way. |
| OpenCode | `opencode-mark.svg`, `opencode-mark-light.svg` | https://github.com/anomalyco/opencode (packages/identity/mark.svg, mark-light.svg; sst/opencode redirects there) | MIT, © 2025 opencode (`source/opencode-LICENSE.txt`) | No brand page found. The mark is drawn without its square background, in the text colour, the inner block at the light variant's contrast (as Simple Icons does from the same file). |
| Qwen Code | `qwen-code.svg` | https://github.com/QwenLM/qwen-code (packages/zed-extension/qwen-code.svg, the single-colour icon) | Apache-2.0 (the repository); the licence gives no trademark rights (§6) | No Alibaba guidelines found; plain referential use only, single-colour icon in the text colour. Judgement call. |
| LM Studio (Settings › AI) | `lm-studio-icon-color.svg` | https://lmstudio.ai/assets/marketing/brand/download/logos/lm-studio-icon-color.svg | Brand asset, used under https://lmstudio.ai/brand | LM Studio allows use per its guidelines, non-exclusive and revocable; "don't imply sponsorship, endorsement or a formal partnership". Colour icon as published. |

## Neutral tile instead (and why)

| Agent | Owner's rule | Source checked |
|---|---|---|
| Claude Code, Claude Desktop, Claude (API key) | "You can accurately say, in plain text, that your product … runs Claude Code … Any other use of Anthropic's names or logos is governed by our Trademark Guidelines and requires our written permission." The trademark guidelines also forbid changes to colour or proportion. **Needs written permission** (marketing@anthropic.com). | https://code.claude.com/docs/en/legal-and-compliance, https://www.anthropic.com/legal/trademark-guidelines |
| Codex, ChatGPT / OpenAI API | openai.com/brand both implies permission ("by using our logos you agree…") and says "Don't use the logo without permission"; the permission is "non-transferrable". Simple Icons removed OpenAI's icon for this reason (simple-icons PR #13944, #12765). **Unclear → tile**; ask partnercomms@openai.com. | https://openai.com/brand |
| Goose | Linux Foundation projects trademark policy: logo use on websites needs written permission from LF Projects. **Tile**; the name is fine. | https://lfprojects.org/policies/trademark-policy/ (named in github.com/aaif-goose/goose GOVERNANCE.md) |
| Ollama | "These Terms do not grant you any rights to use our branding without permission." **Tile.** | https://ollama.com/terms §7 |
| Droid (Factory) | No brand page or terms found; repository without a licence. **Tile.** | factory.ai |
| Amp (Sourcegraph) | Press kit with downloads only, no rules; no small standalone mark (wordmark or gradient app icon). **Tile** until asked. | https://ampcode.com/press-kit |
| VS Code, Visual Studio, Windsurf (Settings › Connect) | VS Code: the icon may be used in documentation or to link to its site, not "to associate your offerings with Microsoft"; Visual Studio: Microsoft's general trademark rules; Windsurf: not checked. **Tile.** | https://code.visualstudio.com/brand |
| Mistral, DeepSeek, OpenRouter, xAI, Groq, your own server (API keys) | Not checked one by one: models on an API key all get the model tile. | — |

To switch an agent from the tile to its mark (after its owner allows it): put the original file
in `source/`, add it to `MARKS` in `gen.mjs`, point its id there in `ALIASES`, add a row above,
and rerun `node chromium/tools/agent-logos/gen.mjs <chromium src>`.
