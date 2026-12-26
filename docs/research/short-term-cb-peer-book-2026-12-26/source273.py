"""Extract a self-contained calendar of potential fills, including unused peers."""

import gzip
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
P = ROOT.parent / "short-term-cb-partials-2026-12-26"
M = ROOT.parent / "short-term-cb-index-2026-12-25/orders.json.gz"
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={}&scale=60&ma=no&datalen=5001"


def read(f):
    return json.loads(gzip.decompress(f.read_bytes()))


def dump(f, x):
    f.write_bytes(
        gzip.compress(
            json.dumps(x, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )


def main(cache):
    sys.path.insert(0, str(P))
    from input255 import DS, IX, m
    from replay211 import check
    from sources251 import market

    q = market()[1]
    dates = DS[IX["2023-09-18"] :]
    tickets = read(P / "tickets.json.gz")
    pair = read(M)["M1P"]
    raw = read(P / "bars60.json.gz")
    need = defaultdict(set)
    target = defaultdict(set)
    peers = {}
    for r in tickets:
        i = IX[r["entry"]]
        j = i + (10 if r["leg"] == "N" else 5)
        keys = [r["code"]]
        if r["leg"] == "M":
            old = sorted(pair[DS[j]]["matches"][r["code"]])
            assert len(set(old)) == 3 and r["code"] not in old
            peers[r["code"]] = old
            keys.extend(old)
            for k in old:
                assert DS[i - 1] in q[k]
                need[k].update([DS[i], *DS[j : j + 11]])
        for k in keys:
            target[k].update(DS[i : j + 11])
    manifest = {}
    for k, w in sorted(need.items()):
        sym = ("sh" if k.startswith("11") else "sz") + k
        file = cache / (sym + "_60.json")
        b = file.read_bytes()
        digest = hashlib.sha256(b).hexdigest()
        manifest[k] = {"sha256": digest, "url": URL.format(sym)}
        data = raw.setdefault(k, {"days": {}, "sha256": digest})
        assert data["sha256"] == digest
        arr = {d: [] for d in sorted(w)}
        for r in json.loads(b):
            d = r["day"][:10]
            if d in arr:
                arr[d].append(
                    [
                        r["day"][11:16],
                        *[
                            float(r[t])
                            for t in ("open", "high", "low", "close", "volume")
                        ],
                    ]
                )
        for d, parts in arr.items():
            assert data["days"].setdefault(d, parts) == parts
    tape = {}
    missing = 0
    for k, w in sorted(target.items()):
        quotes = {}
        for d in sorted(w):
            i = IX[d] - 1
            while DS[i] not in q[k]:
                i -= 1
                assert i >= 0
            prev = m.mill(q[k][DS[i]][1])
            today = q[k].get(d)
            rows = raw[k]["days"].get(d, [])
            if d in need.get(k, ()) and not rows:
                missing += 1
            flag = (
                check(60, k, d, rows, today)["status"] if today and rows else "missing"
            )
            bars = []
            if today:
                bars = [
                    [
                        stamp,
                        *[m.mill(z) for z in vals[:4]],
                        int(vals[4]) * (10 if k.startswith("11") else 1),
                    ]
                    for stamp, *vals in rows
                ]
            quotes[d] = [prev, m.mill(today[1]) if today else prev, flag, bars]
        tape[k] = quotes
    print(
        len(dates),
        len(tickets),
        len(peers),
        len(need),
        sum(map(len, need.values())),
        missing,
    )
    dump(
        ROOT / "input.json.gz",
        {"days": dates, "tickets": tickets, "peers": peers, "tape": tape},
    )
    (ROOT / "sources.json").write_text(json.dumps(manifest, indent=1) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
