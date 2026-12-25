"""L-177 modern US panel. Run with research-py/.venv/bin/python -B."""
import gzip
import hashlib
from pathlib import Path
import runpy

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

HERE = Path(__file__).resolve().parent
L170 = HERE.parents[1] / "short-term-dispersion-2026-12-25/l170_dispersion.py"
START = "2001-01-01"
TOL = 1e-12
FEE = 0.0005


def load_modern():
    # Reuse only the local snapshot reader, including manifest and calendar checks.
    close, opened, _ = runpy.run_path(str(L170))["load"]()
    return close, opened


def breadth(close):
    prices = close.to_numpy()
    returns = prices[1:] / prices[:-1] - 1
    r = returns.mean(axis=1)
    p = (1 + r).cumprod()
    # Index zero of p corresponds to the second available close.
    history = sliding_window_view(p[:-1], 20)
    days = np.arange(20, len(p))
    j = days - 1 - history[:, ::-1].argmin(axis=1)
    floor = sliding_window_view(prices[:-1], 20, axis=0).min(axis=2)
    lows = (prices[20:] < floor * (1 - TOL)).mean(axis=1)
    dates = close.index[1:]
    return pd.DataFrame({
        "r": r[days], "p": p[days], "u": (returns[days] > 0).mean(axis=1),
        "l": lows[1:], "j": dates[j], "n": (p[days] < p[j] * (1 - TOL)).astype(int),
    }, index=dates[days]).rename_axis("date")


def build_panel(close, opened):
    if not close.index.equals(opened.index) or not close.columns.equals(opened.columns):
        raise ValueError("inconsistent ETF quotes")
    history = breadth(close)
    signals = close.loc[START:].index[:-7]
    panel = history.loc[signals].copy().rename_axis("date")
    for key, lag in (("gross", 1), ("late", 2)):
        held = opened.shift(-lag - 5) / opened.shift(-lag) - 1
        panel[key] = held.loc[signals].mean(axis=1, skipna=False)
    if panel.isna().any().any():
        raise ValueError("incomplete signal or return window")
    return panel, history


def summarize(panel, history):
    ref = history.loc[panel.j]
    n = panel.n.to_numpy() == 1
    rebound = (history.n.shift().loc[panel.index].to_numpy() == 1) & (panel.r.to_numpy() > 0)
    for name, eligible, condition in (
        ("D", n, panel.l.to_numpy() < ref.l.to_numpy()),
        ("U", n, panel.u.to_numpy() > ref.u.to_numpy()),
        ("R", rebound, panel.u.to_numpy() >= 2 / 3),
    ):
        events = panel.gross[eligible & condition]
        controls = panel.gross[eligible & ~condition]
        net = ((1 + events) * (1 - FEE) / (1 + FEE) - 1).mean()
        yield name, len(events), len(controls), net, controls.mean(), net - controls.mean()


def encode(panel):
    csv = panel.to_csv(date_format="%Y-%m-%d", lineterminator="\n")
    return gzip.compress(csv.encode("utf-8"), mtime=0)


if __name__ == "__main__":
    panel, history = build_panel(*load_modern())
    data = encode(panel)
    (HERE / "panel.csv.gz").write_bytes(data)
    print(len(panel), panel.index[0].date(), panel.index[-1].date(), hashlib.sha256(data).hexdigest())
    print("rule events controls net control_gross difference")
    for row in summarize(panel, history):
        print(*row)
