"""Additional cash-constrained replay of the L-255 adverse prices."""

import gzip
import json
import sys
from collections import Counter
from unittest.mock import patch

from cash287 import FILES, ROOT, account, convert, read, summary

sys.path.insert(0, str(FILES["partial"].parent))
import replay255 as source

original = source.execute


def adverse(*args, **kwargs):
    return [dict(p, price=p["bad"]) for p in original(*args, **kwargs)]


def run():
    tickets = source.m.read(source.HERE / "tickets.json.gz")
    _, q, *_ = source.market()
    bars = source.index_bars(60, q)
    dates = source.DS[source.IX["2023-09-18"] :]
    gc = {r["day"]: r for r in read("gc") if r["market"] == "H"}
    events = json.loads(FILES["spread"].read_text())["runs"]["open"]["rows"]
    with gzip.open(FILES["partial"]) as f:
        archived = json.load(f)
    result = {}
    paths = {}
    for name, div in [("1%", 100), ("0.1%", 1000)]:
        args = (tickets, dates, "NMR", q, bars, div)
        base = source.run(*args)
        assert json.loads(json.dumps(base)) == archived[f"2023-09-18_60_{div}"]["NMR"]
        with patch.object(source, "execute", adverse):
            book = source.run(*args)
        cb, check = convert(book, True)
        assert check["days"] == 0
        rows, stats, _ = account(cb, events, gc, {})
        assert all(s["stress"] > 0 for s in stats)

        def fills(b):
            return {o["uid"] for o in b["orders"] if o["status"] == "fill"}

        a, b = fills(base), fills(book)
        counts = dict(Counter(o["status"] for o in book["orders"]))
        assert len(b) == counts["fill"]
        res = summary(rows)
        res.update(
            counts=counts, removed=len(a - b), added=len(b - a), shared=len(a & b)
        )
        result[name] = res
        paths[name] = {
            "orders": book["orders"],
            "nav": book["nav"],
            "daily": [
                {k: round(v, 6) if type(v) == float else v for k, v in r.items()}
                for r in rows
            ],
        }
    return result, paths


if __name__ == "__main__":
    result, paths = run()
    (ROOT / "stress.json").write_text(json.dumps(result, indent=2) + "\n")
    (ROOT / "stress.json.gz").write_bytes(
        gzip.compress(json.dumps(paths, separators=(",", ":")).encode(), mtime=0)
    )
    for name, r in result.items():
        print(
            name, r["totals"], r["counts"], r["removed"], r["added"], r["accounts"]["D"]
        )
