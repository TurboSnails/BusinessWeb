import json

from match281 import HERE, load

panel = load(HERE / "trades.json.gz")["panel"]
slim = {
    d: {
        k: [t[f] for f in ("u", "w", "span", "signal", "early", "late")]
        for k, t in z.items()
    }
    for d, z in panel.items()
}
t = (HERE / "viewer.tpl").read_text()
(HERE / "viewer.html").write_text(
    t.replace("__PANEL__", json.dumps(slim, separators=(",", ":")))
)
