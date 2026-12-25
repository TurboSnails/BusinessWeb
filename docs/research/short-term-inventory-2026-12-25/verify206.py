"""Audit the time labels and prices independently from the original parquet files."""

import numpy as np
import pandas as pd

from data206 import CODES, MORNING, daily, md


def main():
    ds, px, _ = daily()
    with np.load(MORNING) as w, np.load(md.TAPE) as pm:
        for k in CODES:
            df = pd.read_parquet(md.raw_path(k))
            df = df[df.timestamp.between(ds[0], ds[-1] + " 23:59:59")]
            hm = df.timestamp.dt.hour * 100 + df.timestamp.dt.minute
            num = (
                df[["open", "high", "low", "close", "volume", "turnover"]]
                .mul([1000, 1000, 1000, 1000, 1, 100])
                .round()
                .astype("int64")
            )
            dates = df.timestamp.dt.normalize()
            ref = num[hm.eq(1430)].iloc[:20].to_numpy()
            assert np.array_equal(ref, w[k + "_opening"])
            am = num[hm.between(935, 955)].to_numpy().reshape(-1, 21, 6)
            d = dates[hm.eq(935)].dt.strftime("%Y-%m-%d").tolist()
            num_days = len(am)
            assert ds[-num_days:] == d
            assert np.array_equal(
                pm[k][-num_days:, :10],
                num[hm.between(1416, 1425)].to_numpy().reshape(-1, 10, 6),
            )
            assert np.array_equal(
                pm[k][-num_days:, 10:20],
                num[hm.between(1436, 1445)].to_numpy().reshape(-1, 10, 6),
            )
            lookup = dict(zip(d, am))
            count = 0
            for i, bars in zip(w["dates"], w[k]):
                day = ds[i]
                if day not in lookup:
                    assert not bars.any()
                    continue
                assert np.array_equal(lookup[day], bars)
                if day in px[k]:
                    _o, _c, h, l = px[k][day]
                    good = bars[bars[:, 4] > 0]
                    if len(good):
                        assert good[:, 1].max() <= h + 1 and good[:, 2].min() >= l - 1
                count += 1
            print(k, "morning sessions", count, "afternoon sessions", num_days)


if __name__ == "__main__":
    main()
