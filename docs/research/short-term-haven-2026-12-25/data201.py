"""Offline cross-market tape. Only capture() uses the network on cache misses."""

import subprocess
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-etf-intraday-2026-12-25"
BOND = HERE.parent / "short-term-bond-end-2026-12-25/data"
sys.path.insert(0, str(BASE))
import stats200
from fetch200 import CUT, QUOTES, START, URL, read, write
from intraday200 import check, decisions, inputs, tick

hac = stats200.hac
resample = stats200.resample

ASSETS = {"G": "518880", "T": "511260"}
CACHE = Path("/tmp/haven201")
TAPE = HERE / "assets.json.gz"


def get(path, url):
    if not path.exists():
        data = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--compressed",
                "--max-time",
                "30",
                "-A",
                "Mozilla/5.0",
                url,
            ]
        )
        path.write_bytes(data)
    return read(path)


def capture():
    CACHE.mkdir(exist_ok=True)
    out = {}
    for k in ASSETS.values():
        data = {}
        for m, start in START.items():
            rows = get(
                CACHE / f"sh{k}_{m}.json",
                f"{URL}?symbol=sh{k}&scale={m}&ma=no&datalen=5001",
            )
            data[str(m)] = [
                [
                    r["day"][:16],
                    *[float(r[f]) for f in ("open", "high", "low", "close", "volume")],
                ]
                for r in rows
                if start <= r["day"][:10] <= CUT
            ]
            assert data[str(m)][0][0] == start + " " + ("10:30" if m == 60 else "10:00")
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{k}.SS?period1=1662249600&period2=1796083200&interval=1d"
        vol = get(CACHE / f"vol{k}.json", url)["chart"]["result"][0]
        assert vol["meta"]["symbol"] == k + ".SS"
        data["daily_volume"] = {
            d: v
            for t, v in zip(
                vol["timestamp"], vol["indicators"]["quote"][0]["volume"], strict=True
            )
            if START[60] <= (d := str(datetime.fromtimestamp(t, UTC).date())) <= CUT
        }
        out[k] = data
    write(TAPE, out)


def daily():
    raw = read(QUOTES)
    assert not raw["fhsp"]["518880"]["dividends"] and all(
        s["date"] < START[60] for s in raw["fhsp"]["518880"]["splits"]
    )
    bond = read(BOND / "511260.json.gz")
    assert not bond["events"].get("splits")
    return {
        "G": ({r[0]: r[1:] for r in raw["kline"]["518880_fqt0"]}, {}),
        "T": (bond["rows"], read(BOND / "cash.json.gz")["511260"]["div"]),
    }


def equity():
    days, tapes, _ = inputs()
    signals = decisions(days, tapes)
    archive = read(BASE / "signals.json.gz")
    assert archive["days"] == days and archive["signals"] == {
        str(k): v for k, v in signals.items()
    }
    eligible = {}
    for i, row in signals.items():
        if "all" in row["picks"]:
            group = next(
                (g for g in ["D+", "U+", "D-", "U-"] if g in row["picks"]), None
            )
            eligible[days[i]] = (
                row["m"],
                row["v"],
                group or ("N+" if row["v"] >= 1 else "N-"),
            )
    assert len(eligible) == 1000
    return days, eligible


def build():
    ds, eq = equity()
    out = []
    audit = {}
    tapes = read(TAPE)
    for asset, (ohlc, div) in daily().items():
        bar = tapes[ASSETS[asset]]
        check(bar["60"], ds, ["10:30", "11:30", "14:00", "15:00"])
        short = [d for d in ds if d >= START[30]]
        check(
            bar["30"],
            short,
            ["10:00", "10:30", "11:00", "11:30", "13:30", "14:00", "14:30", "15:00"],
        )
        sub = {d: bar["30"][j * 8 : j * 8 + 8] for j, d in enumerate(short)}
        a = Counter(days=len(ds), overlap=len(short))
        exceptions = {}
        ratios = []
        for j, d in enumerate(ds):
            h = bar["60"][4 * j : 4 * j + 4]
            o, c, hi, lo = ohlc[d][:4]
            a["outside"] += any(
                tick(b[2]) > tick(hi) + 1 or tick(b[3]) < tick(lo) - 1 for b in h
            )
            a["open"] += abs(tick(o) - tick(h[0][1])) > 1
            a["close"] += abs(tick(c) - tick(h[3][4])) > 1
            vol = sum(b[-1] for b in h)
            v = bar["daily_volume"].get(d)
            if v:
                ratios.append(vol / v)
            if not v or abs(vol / v - 1) > 0.01:
                exceptions[d] = [vol, v]
            late = {}
            if d in sub:
                q = sub[d]
                for label, x, y in [
                    ("buy", h[2][1], q[4][1]),
                    ("sell", h[3][1], q[6][1]),
                    ("signal", h[0][4], q[1][4]),
                    ("volume", vol, sum(b[-1] for b in q)),
                ]:
                    a["diff_" + label] += x != y
                late = {"late_buy": q[5][1], "late_sell": q[7][1]}
            if d in eq:
                m, v, g = eq[d]
                out.append(
                    dict(
                        asset=asset,
                        date=d,
                        stock=m,
                        ratio=v,
                        group=g,
                        ref=ohlc[ds[j - 1]][1] - div.get(d, 0),
                        op=h[0][1],
                        signal=h[0][4],
                        buy=h[2][1],
                        sell=h[3][1],
                        buy_vol=h[2][-1],
                        sell_vol=h[3][-1],
                        **late,
                    )
                )
        assert len(ratios) > 1000 and abs(median(ratios) - 1) < 0.001
        audit[asset] = dict(
            a,
            volume_median=median(ratios),
            volume_pairs=len(ratios),
            volume_exceptions=exceptions,
        )
    return ds[20:-1], out, audit


if __name__ == "__main__":
    capture()
    print(build()[2])
