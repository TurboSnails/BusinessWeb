"""Restore missing five-minute intervals by summing only complete one-minute buckets."""

import gzip
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

import requests

from fetch301 import API, CACHE, HERE, tasks


def get(key):
    coin, kind, l, r = key
    path = CACHE / f"{coin}-{kind}-1m-{l}.gz"
    params = {
        "symbol": coin + "USDT",
        "category": kind,
        "interval": 1,
        "start": l,
        "end": r - 1,
        "limit": 1000,
    }
    url = requests.Request("GET", API + "kline", params=params).prepare().url
    if not path.exists():
        resp = requests.get(url, timeout=20)
        resp.raise_for_status()
        assert resp.json()["retCode"] == 0
        path.write_bytes(gzip.compress(resp.content, mtime=0))
    raw = gzip.decompress(path.read_bytes())
    obj = json.loads(raw)["result"]
    assert obj["symbol"] == coin + "USDT"
    data = {int(x[0]): x[1:] for x in obj["list"] if l <= int(x[0]) < r}
    if sorted(data) != list(range(l, r, 60000)):
        return {"url": url, "incomplete": True, "rows": []}
    rows = []
    for start in range(l, r, 300000):
        a = [list(map(Decimal, data[i])) for i in range(start, start + 300000, 60000)]
        rows.append(
            [
                coin,
                kind,
                start,
                *map(
                    str,
                    [
                        a[0][0],
                        max(v[1] for v in a),
                        min(v[2] for v in a),
                        a[-1][3],
                        sum(v[4] for v in a),
                        sum(v[5] for v in a),
                    ],
                ),
            ]
        )
    return {"url": url, "sha256": hashlib.sha256(raw).hexdigest(), "rows": rows}


def run():
    missing = {}
    for (c, k, _, _), x in zip(
        tasks(), json.loads((HERE / "sources.json").read_text()), strict=True
    ):
        assert k in ("spot", "linear") or not x["absent"]
        if x["absent"]:
            missing.setdefault((c, k), []).extend(x["absent"])
    keys = []
    for (c, k), g in missing.items():
        for t in sorted(g):
            if (
                keys
                and keys[-1][3] == t
                and keys[-1][2] + 900 * 60000 > t
                and keys[-1][:2] == [c, k]
            ):
                keys[-1][-1] = t + 300000
            else:
                keys.append([c, k, t, t + 300000])
    with ThreadPoolExecutor(4) as pool:
        data = list(pool.map(get, keys))
    print(
        "calls",
        len(keys),
        "missing",
        [(k, len(a)) for k, a in missing.items()],
        "restored",
        sum(len(a["rows"]) for a in data),
    )
    (HERE / "patch.json.gz").write_bytes(
        gzip.compress(json.dumps(data).encode(), mtime=0)
    )


if __name__ == "__main__":
    run()
