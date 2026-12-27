from check277 import DAILY, ROOT, json, load

p = load(DAILY)
s = json.loads((ROOT / "check.json").read_text())
fills = {(c, d): (n, v) for d, c, n, v in s["fills"]}
out = []
for r, c, a, b, z in s["minutes"]:
    d = p["days"][p["days"].index(r) + 1]
    out.append(
        [d, c, round(a, 4), round(b, 4), round(z, 4), *fills.get((c, d), (None, None))]
    )
(ROOT / "viewer.html").write_text(
    (ROOT / "viewer.tpl")
    .read_text()
    .replace("__ROWS__", json.dumps(sorted(out), separators=(",", ":")))
)
