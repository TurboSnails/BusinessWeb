"""Build the self-contained annual comparison from the checked windows."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read(name):
    return json.loads((HERE / f"{name}.json").read_bytes())


def build():
    data = read("windows")
    for row in data["futures"]:
        row["contract"] = row.pop("windows")["cny"]
    for k, v in read("span").items():
        data[k] = v["rows"]
    data["stress"] = read("audit")["future"]["sensitivity"]
    template = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        template.replace(
            "__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False)
        )
    )


if __name__ == "__main__":
    build()
