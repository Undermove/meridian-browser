"""Builds a set of still frames for dry_cases.py: pages in a headless tab, and for each clickable
thing with its own unique visible text, the instruction and its real box. Nothing leaves the Mac.

usage: python -I click_cases.py <out dir> [per page] <page.html|url> [...]
"""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Tab  # noqa: E402

FIND = r"""(() => {
  const kind = (e) => e.matches('input[type=checkbox],[role=checkbox]') ? 'checkbox'
    : e.matches('input,textarea,[contenteditable=true]') ? 'field' : e.matches('a') ? 'link'
    : e.matches('[role=tab]') ? 'tab' : e.matches('button,[role=button],summary') ? 'button' : 'item';
  const seen = {}, out = [];
  for (const e of document.querySelectorAll('a,button,input,textarea,summary,[role=button],[role=tab],[role=checkbox],[onclick]')) {
    const r = e.getBoundingClientRect();
    const text = (e.innerText || e.placeholder || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
    if (!/\p{L}{2}/u.test(text) || text.length > 40 || r.width < 8 || r.height < 8) continue;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) continue;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || !(e.contains(hit) || hit.contains(e))) continue;
    seen[text.toLowerCase()] = (seen[text.toLowerCase()] || 0) + 1;
    out.push({text, kind: kind(e), target: [r.left, r.top, r.width, r.height].map(Math.round)});
  }
  return JSON.stringify(out.filter((o) => seen[o.text.toLowerCase()] === 1));
})()"""


def main():
    out, rest = Path(sys.argv[1]), sys.argv[2:]
    per_page = int(rest.pop(0)) if rest[0].isdigit() else 8
    out.mkdir(parents=True, exist_ok=True)
    pick, cases, tab = random.Random(7), [], Tab()
    try:
        for n, page in enumerate(rest):
            tab.goto(page if "://" in page else Path(page).resolve().as_uri())
            for part, scroll in enumerate((0, 700)):
                tab.eval(f"scrollTo(0, {scroll})")
                if part and not tab.eval("scrollY"):
                    break  # the page has no second screen
                found = json.loads(tab.eval(FIND))
                image = out / f"{n:02d}-{part}.png"
                tab.grab().save(image)
                for f in pick.sample(found, min(per_page, len(found))):
                    cases.append({"image": str(image), "instruction": f'Click the "{f["text"]}" {f["kind"]}',
                                  "target": f["target"]})
    finally:
        tab.close()
    (out / "cases.json").write_text(json.dumps(cases, ensure_ascii=False, indent=1))
    print(len(cases), "cases,", len({c["image"] for c in cases}), "frames")


if __name__ == "__main__":
    main()
