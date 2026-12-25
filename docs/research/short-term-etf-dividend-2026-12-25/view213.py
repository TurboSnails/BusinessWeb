"""Build the offline event explorer from fixed results."""

import json

from events213 import ACTIONS, F
from source213 import HERE, read


def main():
    src = read("events.json.gz")
    docs = {(a["code"], a["ex"]): a for a in ACTIONS}
    data = {}
    for key, obj in src.items():
        records = []
        for e in obj["events"]:
            k = e["code"]
            a = docs[k, e["ex"]]
            rows = []
            for m in ("base", "open", "tick", "double"):
                t = e["trades"][m]
                rows.append([t[v] for v in ("end", "qty", "raw", "cash", "net")])
            records.append(
                [
                    e["entry"],
                    k,
                    F[k]["name"],
                    e["ex"],
                    a["pay"],
                    a["key"],
                    rows,
                    e["peer"],
                    e["controls"]["base"]["gross"] if e["peer"] else None,
                    e["controls"]["open"]["gross"] if e["peer"] else None,
                ]
            )
        data[key] = sorted(records, reverse=True)
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace(
            "__DATA__",
            json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace(
                "<", "\\u003c"
            ),
        )
    )


if __name__ == "__main__":
    main()
