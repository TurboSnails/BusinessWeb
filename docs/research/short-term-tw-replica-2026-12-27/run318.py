"""Build the TWSE panel from the local cache and run the frozen L-266 tests."""

import hashlib
import json
import sys
from pathlib import Path

import pandas as pd
from pull318 import ROOT as HOST
from pull318 import SOURCES

ROOT = Path(__file__).resolve().parent
PRIOR = ROOT.with_name("short-term-tw-flow-2026-12-26")
sys.path.insert(0, str(PRIOR))
import flow266 as engine
from source266 import num, official, stock


def events(raw, days):
    ex = {}
    for r in raw["data"]:
        if not stock(r[1]):
            continue
        code, date = r[11].split(",")
        assert code == r[1] and date in days and (date, code) not in ex
        assert r[0] == f"114年{date[4:6]}月{date[-2:]}日"
        value = [num(r[i]) for i in (3, 4, 9)]
        assert min(value) > 0
        ex[date, code] = value
    return ex


def build(cache):
    sources = {}

    def read(k, d=""):
        raw = (cache / (k + d)).read_bytes()
        v = json.loads(raw)
        assert v["stat"] == "OK" and (not d or v["date"] == d)
        sources[k + d] = {
            "url": HOST + SOURCES[k].format(d=d),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }
        return v

    days = []
    for m in range(7, 13):
        z = read("cal", f"2025{m:02d}01")
        assert "0050" in z["title"]
        for r in z["data"]:
            assert r[0].startswith(f"114/{m:02d}/")
            days.append("2025" + r[0][4:6] + r[0][-2:])
    assert days == sorted(set(days)) and len(days) == 127
    ex = events(read("ex"), set(days))
    rows = []
    for d in days:
        prices = official(read("p", d), d, "price")
        raw = read("f", d)
        for r in raw["data"]:
            if stock(r[0]):
                # No implicit zero for blank institutional cells.
                for j in (2, 3, 4, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18):
                    int(str(r[j]).replace(",", ""))
        flows = official(raw, d, "institutional")
        sources["p" + d].update(
            rows=len(prices), missing=len(prices.keys() - flows.keys())
        )
        sources["f" + d].update(
            rows=len(flows), unmatched=len(flows.keys() - prices.keys())
        )
        for code, quote in sorted(prices.items()):
            rows.append(
                [
                    d,
                    code,
                    *quote,
                    *flows.get(code, [None] * 4),
                    *ex.pop((d, code), [0] * 3),
                ]
            )
    assert not ex, ex
    df = pd.DataFrame(
        rows,
        columns=[
            "date",
            "code",
            "o",
            "h",
            "l",
            "c",
            "vol",
            "amt",
            "F",
            "T",
            "D",
            "A",
            "pre",
            "ref",
            "base",
        ],
    )
    assert not df.duplicated(["date", "code"]).any()
    engine.save(df, "panel.csv.gz", ROOT)
    (ROOT / "source.json").write_text(json.dumps(sources, indent=2) + "\n")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        build(Path(sys.argv[1]))
    engine.main(ROOT, split=20251001)
