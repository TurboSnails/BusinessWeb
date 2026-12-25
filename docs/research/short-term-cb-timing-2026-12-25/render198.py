"""Embed only the aggregate contributions needed by the offline viewer."""

import json

from path198 import HERE, read


def render():
    data = read(HERE / "results.json")
    display = {
        k: {h: v[h] for h in ["avg", "n", "days"]}
        for k, v in data.items()
        if "avg" in v
    }
    html = (
        (HERE / "chart.template")
        .read_text()
        .replace(
            "/*DATA*/", json.dumps(display, separators=(",", ":"), allow_nan=False)
        )
    )
    (HERE / "chart.html").write_text(html)


if __name__ == "__main__":
    render()
