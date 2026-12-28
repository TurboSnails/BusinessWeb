"""Build the event panel from calendars only. Use exchange-calendars 4.13.4."""

import gzip
import json
from pathlib import Path

import exchange_calendars as xc
import pandas as pd

HERE = Path(__file__).resolve().parent
CAL = HERE.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"


def main():
    dates = pd.DatetimeIndex(
        json.loads(gzip.decompress(CAL.read_bytes()))["days"]["XNYS"]
    )
    c = xc.get_calendar("XNYS", start="2002-01-01", end=dates[-1])
    assert c.sessions.equals(dates)
    days = c.regular_holidays.holidays("2002-01-01", dates[-1], return_name=True)
    regular = {t: name for t, name in days.items() if t.weekday() < 5}
    assert dates.intersection(list(regular)).empty
    before = {int(dates.searchsorted(h)) - 1: h for h in regular if h > dates[0]}
    after = {idx + 1 for idx in before}
    controls = [
        i
        for i, t in enumerate(dates)
        if i >= 1
        and i not in before
        and i not in after
        and t not in c.early_closes
        and (t - dates[i - 1]).days == (3 if t.weekday() == 0 else 1)
    ]
    rows = []
    for i, h in sorted(before.items()):
        if not pd.Timestamp("2002-02-01") <= h <= pd.Timestamp("2026-10-31"):
            continue
        t = dates[i]
        peers = [
            j
            for j in controls
            if dates[j].weekday() == t.weekday() and abs((dates[j] - t).days) <= 35
        ]
        a = max(j for j in peers if j < i)
        b = min(j for j in peers if j > i)
        rows.append(
            {
                "holiday": h.date(),
                "name": regular[h],
                "entry": dates[i - 1].date(),
                "exit": t.date(),
                "reopen": dates[i + 1].date(),
                "early": t in c.early_closes,
                "prior": dates[a].date(),
                "later": dates[b].date(),
            }
        )
    z = pd.DataFrame(rows)
    assert (
        z.exit.is_unique and (z.entry > z.reopen.shift().fillna(dates[0].date())).all()
    )
    z.to_csv(HERE / "calendar.csv", index=False)
    print(len(z), z.early.sum(), z.name.value_counts())
    print(
        pd.bdate_range(dates[0], dates[-1]).difference(dates).difference(list(regular))
    )


if __name__ == "__main__":
    main()
