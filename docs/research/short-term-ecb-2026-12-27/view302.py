"""Offline interactive attribution of the only positive sample mean."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    records = json.loads((HERE / "audit.json").read_text())["ordered"]
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(records, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
