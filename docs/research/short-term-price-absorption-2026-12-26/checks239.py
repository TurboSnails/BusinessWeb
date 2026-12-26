"""Independent boundaries on the inherited bootstrap, historical opens and calendar."""

import numpy as np
import pandas as pd

from audit239 import get, read
from ordered239 import CUT, RULES, save

# isort: split
from scan import boot, holm, store


def evaluate_path(d, cal):
    """Use the effective span and also test the fixed calendar as a sensitivity."""
    assert cal.is_unique and cal.is_monotonic_increasing
    assert d.index.is_unique and d.index.isin(cal).all()
    skip = {"valid": False, "p": 1.0, "full_p": 1.0, "t": None, "full_t": None}
    if len(d) < 2 or not np.isfinite(d).all():
        return skip
    if d.max() - d.min() <= 64 * np.finfo(float).eps * max(1.0, d.abs().max()):
        return skip
    w = pd.Series(1.0, index=d.index)
    z = (d - d.mean()).reindex(cal, fill_value=0.0).to_numpy()
    sums = np.convolve(z, np.ones(26))
    se = np.linalg.norm(sums) / np.sqrt(26) / len(d)
    if se < 1.0e-13:
        return skip
    span = boot(d, w, cal, 5)
    full = boot(d.reindex(cal, fill_value=0.0), w.reindex(cal, fill_value=0.0), cal, 5)
    if any(
        a[k] is None or not np.isfinite(a[k])
        for a in (span, full)
        for k in ("t_hac", "p_boot")
    ):
        return skip
    assert np.allclose([span["t_hac"], full["t_hac"]], d.mean() / se, atol=1e-8)
    return {
        "valid": True,
        "t": span["t_hac"],
        "p": span["p_boot"],
        "full_t": full["t_hac"],
        "full_p": full["p_boot"],
    }


def opening():
    assert CUT <= pd.Timestamp("2023-11-01")
    r = {}
    for year in range(2010, 2024):
        f = pd.read_parquet(
            store.market_dir("cn") / "prices.parquet",
            columns=[
                "date",
                "open",
                "open_adj",
                "ref_close",
                "is_suspended",
                "close_adj",
                "volume",
            ],
            filters=[
                ("date", ">=", pd.Timestamp(year, 1, 1)),
                (
                    "date",
                    "<",
                    min(pd.Timestamp(year + 1, 1, 1), CUT, pd.Timestamp("2023-09-29")),
                ),
            ],
        )
        assert f.date.max() < CUT
        potential = (
            (f.open > 0)
            & (f.open_adj > 0)
            & (f.ref_close > 0)
            & ~f.is_suspended.fillna(True)
        )
        live = (f.close_adj > 0) & (f.volume > 0)
        r[str(year)] = {
            "opens": int(potential.sum()),
            "conflict": int((potential & ~live).sum()),
            "missing_ref": int(
                (
                    (f.open > 0)
                    & (f.open_adj > 0)
                    & ~f.is_suspended.fillna(True)
                    & ~(f.ref_close > 0)
                ).sum()
            ),
        }
    return r


def verify():
    f = read("events")
    cal = pd.DatetimeIndex(read("daily").date.unique()).sort_values()
    r = get("results")
    out = {}
    for k in RULES:
        z = f[f.rule == k]
        c = {}
        for key in ("A", "B", "C", "C_net"):
            d = (z.net - z[key]).groupby(z.date).mean().dropna()
            t = evaluate_path(d, cal)
            assert t["valid"] and d.index.min().year < 2017 <= d.index.max().year
            assert (
                np.isclose(r[k]["tests"][key]["t_hac"], t["t"])
                and r[k]["tests"][key]["p_boot"] == t["p"]
            )
            c[key] = t
        out[k] = {"tests": c, "full_p": max(c[i]["full_p"] for i in "ABC")}
    for k, p in holm({k: o["full_p"] for k, o in out.items()}).items():
        out[k]["full_holm"] = float(p)
    save("checks.json", {"calendar": out, "opening": opening()})


if __name__ == "__main__":
    verify()
