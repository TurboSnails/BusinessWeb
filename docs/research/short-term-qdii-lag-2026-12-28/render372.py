"""Embed day-level comparisons in an offline viewer."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def run():
    events = json.loads((HERE / "events.json").read_text())
    results = json.loads((HERE / "results.json").read_text())
    pooled = json.loads((HERE / "pooled.json").read_text())
    template = (HERE / "viewer.tpl").read_text()
    assert f"落后 {-pooled['all']['mean']:.2f}" in template
    data = {}
    for c, r in results.items():
        rows = list(events[c].values())
        assert [v["day"] for v in rows] == sorted(events[c])
        data[c] = {"name": r["name"], "paired": r["paired"], "events": rows}
    raw = json.dumps(
        data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).replace("<", "\\u003c")
    (HERE / "viewer.html").write_text(template.replace("__DATA__", raw))


if __name__ == "__main__":
    run()
