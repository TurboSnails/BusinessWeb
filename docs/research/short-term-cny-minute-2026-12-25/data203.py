"""Reduced, relabeled excerpts of neigezhu/china-etf-1min-ohlcv (Apache 2.0)."""

import gzip
import hashlib
import json
import subprocess
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/min203")
VERSION = "4b7e48c1e8265cc7d25baee55879dd5bbb24f74d"
SHA = {
    "510300": "a1503d8f91ef6f47524799b7126f30a7e3cbf3f2622cd813429cb7680eb112ec",
    "510500": "84c9af5007a9be475703bb265abccb6fb738f55eeca057eac215fe7ce203119a",
}
B, M = SHA
DAILY = HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"
EVENTS = HERE.parent / "short-term-cny-cross-2026-12-25/results.json"
SINA = HERE.parent / "short-term-etf-intraday-2026-12-25/bars.json.gz"
TAPE = HERE / "minute.json.gz"


def read(p):
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def write(p, data):
    raw = (
        json.dumps(
            data,
            ensure_ascii=False,
            indent=None if p.suffix == ".gz" else 2,
            allow_nan=False,
        )
        + "\n"
    ).encode()
    p.write_bytes(gzip.compress(raw, mtime=0) if p.suffix == ".gz" else raw)


def daily():
    q = read(DAILY)
    px = {
        k: {d: [round(v * 1000) for v in row] for d, *row in q["kline"][k + "_fqt0"]}
        for k in SHA
    }
    days = sorted(d for d in px[B] if "2015" <= d <= "2026-11-27")
    ev = [x for x in read(EVENTS)["510500"]["rows"] if x["start"] >= "2015"]
    assert len(ev) == 12
    needed = set()
    for r in ev:
        j = days.index(r["start"])
        assert days[j + 6] == r["end"]
        needed.update([days[j], days[j + 1], *days[j + 6 : j + 13]])
    return days, ev, sorted(needed), px, q["fhsp"]


def fetch():
    import pandas as pd

    CACHE.mkdir(exist_ok=True)
    needed = daily()[2]
    result = {}
    for k, sha in SHA.items():
        file = CACHE / (k + ".parquet")
        if not file.exists():
            url = f"https://huggingface.co/datasets/neigezhu/china-etf-1min-ohlcv/resolve/{VERSION}/data/etf_1m/SH/{k}.parquet"
            subprocess.run(
                [
                    "curl",
                    "--retry",
                    "2",
                    "--max-time",
                    "90",
                    "-fsSL",
                    url,
                    "-o",
                    str(file),
                ],
                check=True,
            )
        assert hashlib.sha256(file.read_bytes()).hexdigest() == sha
        q = pd.read_parquet(file)
        assert (
            q.symbol.eq(k).all() and q.exchange.eq("SH").all() and q.timestamp.is_unique
        )
        out = {d: {} for d in needed}
        x = q[q.timestamp.dt.normalize().isin(pd.to_datetime(needed))]
        for row in x.itertuples():
            d, t = row.timestamp.strftime("%F %H:%M").split()
            out[d][t] = [
                round(z * 1000) for z in [row.open, row.high, row.low, row.close]
            ] + [int(row.volume), round(row.turnover * 100)]
        result[k] = out
    write(TAPE, result)


def issue(bar):
    o, h, l, c, v, amount = bar
    if not v:
        return "empty"
    if not 0 < l <= min(o, c) <= max(o, c) <= h:
        return "bad_range"
    if not (l - 1) * v <= 10 * amount <= (h + 1) * v:
        return "bad_amount"
    return ""


def audit(tapes):
    _ds, ev, days, px, _ = daily()
    input_sina = read(SINA)["60"]
    endpoints = {r[label] for r in ev for label in ["start", "end"]}
    out = {}
    expected = [
        f"{t // 60:02d}:{t % 60:02d}" for t in [*range(570, 691), *range(781, 901)]
    ]
    for k, data in tapes.items():
        sina = {d: [r for r in input_sina[k] if r[0][:10] == d] for d in days}
        assert sorted(data) == days
        a = Counter()
        anomalies = []
        for d, bars in data.items():
            assert sorted(bars) == expected
            a["dates"] += 1
            o, c, h, l = px[k][d]
            a["open_diff"] += abs(bars["09:30"][0] - o) > 1
            a["last_diff"] += abs(bars["15:00"][3] - c) > 1
            p = bars["15:00"]
            a["last_vwap_diff"] += bool(p[4] and abs(p[5] * 10 - p[4] * c) > p[4])
            for t, bar in bars.items():
                status = issue(bar)
                if d in endpoints:
                    a["endpoint_minutes"] += 1
                    if status:
                        a[status] += 1
                    if status and "14:34" <= t <= "14:56":
                        anomalies.append([d, t, status])
                if bar[4] and (bar[1] > h + 1 or bar[2] < l - 1):
                    a["outside"] += 1
            if sina[d]:
                assert len(sina[d]) == 4
                for r, start in zip(
                    sina[d], ["09:30", "10:31", "13:01", "14:01"], strict=True
                ):
                    end = r[0][-5:]
                    g = [bar for t, bar in bars.items() if start <= t <= end]
                    a["hours"] += 1
                    a["hour_vol_diff"] += sum(p[4] for p in g) != r[5]
                    a["hour_open_diff"] += abs(g[0][0] - round(1000 * r[1])) > 1
                    a["hour_close_diff"] += abs(g[-1][3] - round(1000 * r[4])) > 1
        out[k] = dict(a, tail_anomalies=anomalies)
    return out


if __name__ == "__main__":
    fetch()
    print(audit(read(TAPE)))
