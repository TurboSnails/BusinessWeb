"""截断不变性：只给到 T 日的数据，得到的信号必须与用全部数据算出的、T 日及以前的信号完全相同。"""
import sys
import numpy as np
import pandas as pd
import signals

full = signals.load()
SIG = signals.Signals()
B, L = SIG.board_events(), SIG.leader_events(2)
cuts = [pd.Timestamp(x) for x in ("2012-12-04", "2015-07-08", "2018-10-19", "2021-08-20", "2022-04-26")]
bad = 0
for T in cuts:
    n = full["days"].searchsorted(T, side="right")
    signals.load = lambda n=n: {k: (v if k == "codes" else v[:n]) for k, v in full.items()}
    s = signals.Signals()
    b, l = s.board_events(), s.leader_events(2)
    for name, a, ref in (("board", b, B), ("leader", l, L)):
        ref = ref[ref["known_date"] <= T].reset_index(drop=True)
        try:
            pd.testing.assert_frame_equal(a.reset_index(drop=True), ref, check_dtype=False)
            print(T.date(), name, len(a), "ok")
        except AssertionError as e:
            bad += 1
            print(T.date(), name, len(a), len(ref), "不一致", str(e)[:300])
    ok = all(np.array_equal(getattr(s, k), getattr(SIG, k)[:n]) for k in ("ice", "ice_first", "ice_raw_first", "recover")) and np.array_equal(s.popular(), SIG.popular()[:n])
    bad += not ok
    print(T.date(), "ice", ok)
sys.exit(bad)
