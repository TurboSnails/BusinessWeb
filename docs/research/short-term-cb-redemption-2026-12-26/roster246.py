"""Freeze issuer deadlines from pre-event documents, independently of outcome filings."""

import hashlib
import sys
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-unlock-2026-12-25"))
import l171 as lib

BLUE = "1207199005"
# Both amounts appear in tables whose adjacent columns run together in plain text.
COUNTS = {"1200637258": 30921, "1201146134": 25423}


def cal():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    frame = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=["date"],
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", lib.CUT)],
    )
    return pd.DatetimeIndex(frame.date.unique()).sort_values()


def deadline(r, days):
    for name in ["last", "reg", "prior", "stop"]:
        dates = getattr(r, name).split()
        if len(dates) > 1:
            return "", "ambiguous"
        if dates:
            d = dates[0]
            if name == "stop":
                d = str(days[days.searchsorted(d) - 1].date())
            return d, name
    return "", "missing"


def roster(raw, days):
    used = {}
    meta = []
    for r in raw.sort_values(["date", "id"]).itertuples():
        kind = "R" if r.result else "A"
        date = r.date
        day, source = deadline(r, days)
        correction = ""
        if r.stock == "300040" and r.reg == "2021-09-14 2021-09-15" and not r.result:
            day, source = "2021-09-14", "conflict"
        if r.id == "1212520220":
            day, source = "2022-03-08", "conflict"
        if r.id == "1217377302":
            day, source = "2023-08-21", "reg"
        if r.id == BLUE:
            assert r.reg == "2020-02-06"
            correction = "1207289534"
            date = "2020-02-04"
            day = "2020-02-07"
        tag = "use"
        key = (kind, r.stock, r.id if kind == "R" else "")
        if any(w in r.title for w in ["意见", "已取消", "更正公告"]):
            tag = "other"
        elif kind == "A" and not day:
            tag = source
        elif kind == "A" and day < date:
            tag = "expired"
        elif kind == "A" and day not in days:
            tag = "calendar"
        elif key in used and (pd.Timestamp(date) - used[key]).days <= 90:
            tag = "duplicate"
        else:
            used[key] = pd.Timestamp(date)
        entry = (
            days.searchsorted(date, side="right")
            if kind == "R"
            else (days.searchsorted(day) + 2 if day else -1)
        )
        if (
            entry < 0
            or entry >= len(days)
            or days[entry - 1] > pd.Timestamp("2023-08-15")
        ):
            if tag == "use":
                tag = "end"
            entry = -1
        qty = COUNTS.get(r.id, r.count) if kind == "R" else ""
        meta.append(
            {
                "id": r.id,
                "code": r.stock,
                "date": date,
                "type": kind,
                "tag": tag,
                "D": day,
                "source": source,
                "explicit": kind == "R" or source in ("reg", "last"),
                "update": correction,
                "count": qty,
                "day": str(days[entry - 1].date()) if entry > 0 else "",
                "entry": str(days[entry].date()) if entry > 0 else "",
            }
        )
    return pd.DataFrame(meta)


def main():
    d = pd.read_csv(HERE / "fields.csv", dtype=str, keep_default_na=False)
    d.result = d.result == "True"
    days = cal()
    a = roster(d, days)
    assert not a.loc[a.tag == "use"].duplicated(["type", "code", "day"]).any()
    assert (a.loc[a.tag == "use", "date"] < a.loc[a.tag == "use", "entry"]).all()
    a.to_csv(HERE / "roster.csv", index=False)
    print(a.groupby(["type", "tag"]).size())
    print("digest", hashlib.sha256((HERE / "roster.csv").read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
