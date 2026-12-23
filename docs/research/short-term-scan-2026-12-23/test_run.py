"""run_cb 与 judge 的测试，全部用合成数据。"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "short-term-theme-2026-12-23")]
import cb_signal as B  # noqa: E402
import judge as J  # noqa: E402
import run_cb as R  # noqa: E402
from test_cb_signal import panel  # noqa: E402


def test_legs_open_to_open():
    p = panel()
    f = R.legs(p, np.array([100]), np.array([3]))
    o = p.open.to_numpy()
    assert np.isclose(f["gross"][0], o[106, 3] / o[101, 3] - 1)


def test_no_buy_is_cash_and_free():
    p = panel()
    sig = B.signals(p, "2019-05-01")
    t, j = int(sig["t"][0]), int(sig["j"][0])
    p.volume.iloc[t + 1, j] = 0
    e = R.trades(p, sig[sig["t"] == t])
    x = e[e["j"] == j].iloc[0]
    assert x["status"] == "no_buy" and x["gross"] == 0 and x["net"] == 0


def test_delisted_uses_last_close():
    p = panel()
    t, j = 100, 5
    p.volume.iloc[104:, j] = 0
    f = R.legs(p, np.array([t]), np.array([j]))
    assert f["status"][0] == "no_exit"
    assert np.isclose(f["gross"][0], p.close.iloc[103, j] / p.open.iloc[101, j] - 1)


def test_controls_match_hand_count_and_exclude_picks():
    p = panel()
    sig = B.signals(p, "2019-05-01")
    t = int(sig["t"].iloc[0])
    g = sig[sig["t"] == t]
    e = R.trades(p, g)
    f, lab = B.features(p, t), B.groups(p, t)
    o = p.open.to_numpy()
    ret = o[t + 6] / o[t + 1] - 1
    j, code = int(e["j"][0]), e["code"][0]
    mates = [c for c in lab.index if lab[c] == lab[code] and c not in set(g["code"])]
    if len(mates) >= R.MIN_CTL:
        assert np.isclose(e["ctrl_near"][0], ret[[list(p.codes).index(c) for c in mates]].mean())
    pool = np.where(f["eligible"])[0]
    rk = pd.Series(f["score"][pool]).rank(pct=True).to_numpy()
    mid = [x for x, r in zip(pool, rk) if .3 <= r <= .7 and x not in set(g["j"])]
    best = sorted(mid, key=lambda x: abs(f["r5_cb"][x] - f["r5_cb"][j]))[:10]
    assert np.isclose(e["ctrl_mid"][0], ret[best].mean())


def test_cost_only_hits_signal_side():
    p = panel()
    sig = B.signals(p, "2019-05-01")
    a, b = R.trades(p, sig, cost=0.0), R.trades(p, sig, cost=0.003)
    assert np.allclose((a["ex_near"] - b["ex_near"]).dropna(), 0.003)
    assert np.allclose(a["ctrl_mid"].dropna(), b["ctrl_mid"].dropna())


def good():
    s = lambda: {"mean": .01, "t_hac": 4.0, "p_boot": .0001} | {k: .01 for k in ("slip2", "no2015", "before", "after", "no_top1", "exp", "val", "pooled")}
    seg = {k: {"save": .01, "diff": .01} for k in ("2010–2016", "2017 起", "2018-08-20 起", "探索代码", "验证代码")}
    return {"T1": {"near": s(), "low": s(), "near_on_low_days": s(), "net": .01}, "B": {"save": s(), "diff": s(), "control": .001} | seg}, {"C": {"near": s(), "mid": s(), "net": .01}}


def test_judge_all_pass_and_each_break():
    st, cb = good()
    _, g = J.gates(st, cb)
    assert all(J.verdict(k, v, st["B"]) == "通过探索筛选" for k, v in g.items())
    st["T1"]["near"]["mean"] = .002
    st["B"]["diff"]["t_hac"] = 1.0
    cb["C"]["mid"]["p_boot"] = None
    _, g = J.gates(st, cb)
    assert J.verdict("T1", g["T1"], st["B"]) == "不通过"
    assert J.verdict("B", g["B"], st["B"]).startswith("只过第一项")
    assert J.verdict("B", g["B"], st["B"] | {"control": -.001}) == "不通过"
    assert not g["C"]["Holm"] and J.verdict("C", g["C"], st["B"]) == "不通过"


def test_holm_stops_at_first_failure():
    assert J.holm({"a": .01, "b": .03, "c": .001}) == {"c": True, "a": True, "b": True}
    assert J.holm({"a": .03, "b": .04, "c": .001}) == {"c": True, "a": False, "b": False}
