"""One self-contained version of the report for both sites."""

import json

from capture381 import HERE

if __name__ == "__main__":
    data = json.loads((HERE / "results.json").read_text())
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, allow_nan=False, separators=(",", ":")))
    )
