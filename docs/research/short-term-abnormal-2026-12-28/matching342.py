"""Price-path controls for interpretation only, selected without forward returns."""

import numpy as np
import pandas as pd


def nearest(code, before, today, codes, prior, move):
    a, b = prior - before, move - today
    valid = (
        (np.abs(a) <= 0.03 + 1e-10)
        & (np.abs(b) <= 0.02 + 1e-10)
        & (np.char.startswith(codes, code[:2]))
    )
    i = np.flatnonzero(valid)
    if not len(i):
        return None
    score = (a[i] / 0.03) ** 2 + (b[i] / 0.02) ** 2
    return i[np.lexsort((codes[i], score))[0]]


def contrast(m, e, z, v, refs):
    take = []
    excludes = {t: g.j.values for t, g in z.groupby("t")}
    for t, g in e.dropna(subset=refs).groupby("t"):
        j = np.flatnonzero(m.pool[t] & np.isfinite(v[t - 4 : t + 1]).all(axis=0))
        j = j[~np.isin(j, excludes[t])]
        codes = m.codes[j].to_numpy(dtype=str)
        prior = m.c[t - 1, j] / m.c[t - 4, j] - 1
        move = m.c[t, j] / m.c[t - 1, j] - 1
        for r in g.itertuples():
            k = nearest(r.code, r.before, r.ret, codes, prior, move)
            if k is not None:
                take.append((r.id, t, j[k], codes[k], prior[k], move[k]))
    pairs = pd.DataFrame(
        take, columns=["id", "t", "peer_j", "peer_code", "peer_before", "peer_ret"]
    )
    legs = []
    for t, g in pairs.groupby("t"):
        gross, net, _, status = m.legs(t, g.peer_j.values, t + 11)
        assert not (status == 3).any()
        legs.append(g.assign(peer_gross=gross, peer_net=net))
    return e.merge(pd.concat(legs), on=["id", "t"], how="left", validate="one_to_one")
