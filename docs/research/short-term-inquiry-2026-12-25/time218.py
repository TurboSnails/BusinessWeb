"""Check intraday labels from the original query pages, excluding midnight placeholders from timing claims."""

import json
from datetime import datetime, timedelta, timezone
from hashlib import sha256

import pandas as pd

from audit218 import events, external
from fetch218 import HERE, cache, read, write
from source218 import records
from study218 import RULES, avg


def extract():
    stamp = {}
    z = records()
    for part in read("titles.json.gz"):
        for i, digest in enumerate(part["hashes"], 1):
            raw = (cache / f"{part['q']}_{part['year']}_{i}.json").read_bytes()
            assert sha256(raw).hexdigest() == digest
            for row in json.loads(raw)["announcements"] or []:
                ident = row["announcementId"]
                if ident not in z:
                    continue
                dt = datetime.fromtimestamp(
                    row["announcementTime"] / 1000, timezone(timedelta(hours=8))
                )
                assert dt.date().isoformat() == z[ident]["date"]
                val = dt.strftime("%H:%M:%S")
                assert val == stamp.setdefault(ident, val)
    assert stamp.keys() == z.keys()
    write("times.json.gz", stamp)


def classify(day, date, clock):
    if date < day:
        return "prior"
    if clock < "01:00:00":
        return "unknown"
    if clock < "09:15:00":
        return "early"
    if clock < "15:00:00":
        return "in_session"
    return "late"


def main():
    e = events()
    times = read("times.json.gz")
    e["clock"] = e.id.map(times)
    assert e.clock.notna().all()
    e["label"] = [classify(r.day, r.date, r.clock) for r in e.itertuples()]
    e["external"] = e.title.map(external)
    e["misaligned"] = e.label.isin(["in_session", "late"])
    print(pd.crosstab(e.label, e.R))
    parts = {}
    for k in RULES:
        x = e[e[k]]
        parts[k] = {
            g: avg(x[x.label == g])
            for g in ["prior", "unknown", "early", "in_session", "late"]
        }
        parts[k].update(
            exclude_late=avg(x[~x.misaligned]),
            clean=avg(x[~x.misaligned & ~x.external]),
            before=avg(x[x.label.isin(["prior", "early"]) & ~x.external]),
        )
        print(
            k,
            [
                (g, a["n"], round(a["net"] * 100, 3) if a["n"] else None)
                for g, a in parts[k].items()
            ],
        )
    e[["id", "code", "date", "day", "clock", "label", "external"]].to_csv(
        HERE / "timing.csv", index=False
    )
    write("timing.json", parts)


if __name__ == "__main__":
    import sys

    if "--raw" in sys.argv:
        extract()
    main()
