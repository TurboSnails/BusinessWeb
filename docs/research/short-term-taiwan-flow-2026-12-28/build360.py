"""Validate TWSE daily tapes, preserve provenance and build the L-360 primary panel."""

import hashlib
import json
import sys
from pathlib import Path

import pandas as pd
from pull360 import HERE, calendar, client
from run318 import engine, events, official, stock


def institutions(raw, d, field="ALLBUT0999"):
    assert raw["selectType"] == field and raw["total"] == len(raw["data"])
    if d != "20250407":
        return official(raw, d, "institutional")
    # The whole-market version and the version excluding warrants must agree.
    assert raw["fields"][4:5] + raw["fields"][10:12] + raw["fields"][18:19] == [
        "外陸資買賣超股數(不含外資自營商)",
        "投信買賣超股數",
        "自營商買賣超股數",
        "三大法人買賣超股數",
    ]
    out = {}
    for rec in raw["data"]:
        if not stock(rec[0]):
            continue
        assert rec[0] not in out
        vals = {j: int(str(rec[j]).replace(",", "")) for j in [2, 3, 4, *range(8, 19)]}
        for j in (4, 10, 14, 17):
            assert vals[j - 2] - vals[j - 1] == vals[j]
        assert (
            vals[14] + vals[17] == vals[11]
            and vals[4] + vals[10] + vals[11] == vals[18]
        )
        out[rec[0]] = [vals[j] for j in (4, 10, 11, 18)]
    assert len(out) == 908
    return out


def build(cache):
    sources = {}

    def read(kind, d):
        raw = (cache / (kind + d)).read_bytes()
        data = json.loads(raw)
        assert data["stat"] == "OK" and (kind == "halfyear" or data["date"] == d)
        sources[kind + d] = {
            "url": client.ROOT + client.SOURCES[kind].format(d=d),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }
        return data

    days = calendar(read)
    raw = read("halfyear", "")
    assert (raw["strDate"], raw["endDate"]) == ("20250101", "20250630")
    ex = events(raw, set(days))
    sources["halfyear"]["rows"] = len(ex)
    rows = []
    for d in days:
        px = official(read("p", d), d, "price")
        raw = read("f", d)
        for rec in raw["data"]:
            if stock(rec[0]):
                for col in [2, 3, 4, *range(8, 19)]:
                    int(str(rec[col]).replace(",", ""))
        flow = institutions(raw, d)
        if d == "20250407":
            full = read("full", d)
            assert institutions(full, d, "ALL") == flow
            assert sorted(r for r in raw["data"] if stock(r[0])) == sorted(
                r for r in full["data"] if stock(r[0])
            )
            sources["full" + d]["verifiedRows"] = len(flow)
        sources["p" + d].update(rows=len(px), missing=len(px.keys() - flow.keys()))
        sources["f" + d].update(rows=len(flow), unmatched=len(flow.keys() - px.keys()))
        assert "2330" in px
        for code, values in sorted(px.items()):
            rows.append(
                [
                    d,
                    code,
                    *values,
                    *flow.get(code, [None] * 4),
                    *ex.pop((d, code), [0] * 3),
                ]
            )
    assert not ex, ex
    frame = pd.DataFrame(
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
    assert not frame.duplicated(["date", "code"]).any()
    engine.save(frame, "panel.csv.gz", HERE)
    (HERE / "source.json").write_text(json.dumps(sources, indent=2) + "\n")
    print(
        len(sources),
        len(frame),
        frame.code.nunique(),
        frame["T"].isna().sum(),
        frame.pre.gt(0).sum(),
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
