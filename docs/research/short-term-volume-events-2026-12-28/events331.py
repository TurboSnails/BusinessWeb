"""Reconcile archived V subgroups with an independent calculation from raw quotes."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import store

GROUPS = {
    185: "A",
    215: "A",
    228: "A",
    233: "A",
    234: "A",
    235: "A",
    238: "A",
    240: "B",
    310: "BR",
    317: "REC",
    320: "ROP",
    323: "ABCD",
    325: "SC",
    329: "FCS",
}
METRICS = ["industry_both", "net", "style_both", "tape_both", "stress", "late_net"]
REFS = ["style", "industry", "tape"]


def load():
    catalog = json.loads(
        (ROOT / "src/features/short-term-theme/reports.json").read_text()
    )
    parts = []
    for i, groups in GROUPS.items():
        d = pd.read_csv(
            HERE.parent / catalog[str(i)]["dir"] / "events.csv.gz",
            dtype={"code": str},
            low_memory=False,
        )
        assert not (d[list(groups)].sum(axis=1) > 1).any()
        for g in groups:
            h = g + "V" if len(groups) > 1 else "V"
            a = d[d[g]].copy()
            assert a[h].equals(a.V), (i, g)
            assert not a.duplicated(["code", "day"]).any(), (i, g)
            a["study"] = i
            a["arm"] = g
            parts.append(
                a[
                    [
                        "study",
                        "arm",
                        "code",
                        "day",
                        "buy",
                        "V",
                        "status",
                        *METRICS,
                        *REFS,
                    ]
                ]
            )
    return pd.concat(parts, ignore_index=True)


def classify(direction, volume):
    live = np.isfinite(volume).all(1)
    up = direction[:, 1:] > 0
    down = direction[:, 1:] < 0
    pos = up.sum(axis=1)
    neg = down.sum(axis=1)
    diff = np.diff(volume, axis=1)
    rising = (up & (diff > 0)).sum(1)
    falling = (down & (diff < 0)).sum(1)
    total_pos = np.where(up, volume[:, 1:], 0).sum(1)
    total_neg = np.where(down, volume[:, 1:], 0).sum(1)
    eligible = live & (pos >= 3) & (neg >= 3)
    hit = (
        eligible
        & (rising >= np.ceil(pos * 2 / 3))
        & (falling >= np.ceil(neg * 2 / 3))
        & (total_pos * neg * 10 >= total_neg * pos * 13)
    )
    return pd.DataFrame(
        {
            "live": live,
            "up": pos,
            "down": neg,
            "rising": rising,
            "falling": falling,
            "ratio_ok": total_pos * neg * 10 >= total_neg * pos * 13,
            "eligible": eligible,
            "hit": hit,
        }
    )


def extract(e):
    cutoff = min(pd.Timestamp("2023-11-01"), store.lockbox_start("cn"))
    assert pd.to_datetime(e.buy).max() < cutoff
    p = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["code", "date", "open", "close", "volume", "is_suspended"],
        filters=[("date", ">=", pd.Timestamp("2010-11-01")), ("date", "<", cutoff)],
    )
    days = pd.DatetimeIndex(p.date.unique()).sort_values()
    codes = pd.Index(p.code.unique()).sort_values()
    assert days.max() < cutoff
    t = days.get_indexer(pd.to_datetime(e.day))
    j = codes.get_indexer(e.code)
    assert (t >= 10).all() and (j >= 0).all()
    assert (days[t + 1] == pd.to_datetime(e.buy)).all()
    valid = (
        (p.volume > 0)
        & (p.open > 0)
        & (p.close > 0)
        & ~p.is_suspended.fillna(True).astype(bool)
    )
    idx = (days.get_indexer(p.date), codes.get_indexer(p.code))
    volume = np.full((len(days), len(codes)), np.nan)
    sign = np.zeros(volume.shape, dtype=np.int8)
    volume[idx] = p.volume.where(valid)
    sign[idx] = np.sign(p.close - p.open).where(valid, 0).astype("int8")
    pick = (t[:, None] + np.arange(-10, 1), j[:, None])
    counts = classify(sign[pick], volume[pick])
    assert (counts.hit == e.V).all(), e[counts.hit != e.V].groupby("study").size()
    panel = pd.concat([e[["study", "arm", "day", "code"]], counts], axis=1)
    panel.to_csv(
        HERE / "counts.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    pd.Series(days[t.min() : t.max() + 1], name="day").to_csv(
        HERE / "calendar.csv", index=False
    )
    print(e.groupby("study").size(), counts.sum())


if __name__ == "__main__":
    extract(load())
