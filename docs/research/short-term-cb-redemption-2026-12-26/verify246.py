"""Scalar cost reconstruction and independent, per-date nearest-neighbour check."""

import gzip
import json

import numpy as np
import pandas as pd

from run246 import HERE, lib, matrix


def one(m, t, j):
    b = t + 1
    if not m.buy[b, j]:
        return 0.0, 0.0, 0.0, 1
    h = b + 5
    while h <= b + 25 and m.next_sell[h, j] != h:
        h += 1
    stuck = h > b + 25
    exit_value = m.close_ff[b + 25, j] if stuck else m.o[h, j]
    ratio = exit_value / m.o[b, j]
    result = [ratio - 1]
    for mode in [1, 2]:
        debit = 1 + m.rb[b] + mode * m.slip[b, j]
        credit = 1 if stuck else 1 - m.rs[h] - mode * m.slip[h, j]
        result.append(credit * ratio / debit - 1)
    return *result, 2 if stuck else 0


def check():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days.max() < lib.CUT
    x = pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"id": str, "code": str},
        float_precision="round_trip",
    )
    y = pd.read_csv(
        HERE / "peers.csv.gz",
        dtype={"id": str, "code": str},
        float_precision="round_trip",
    )
    for t, g in x.groupby("t"):
        p = np.where(m.pool[t])[0]
        features = pd.DataFrame(
            [
                m.cap[t, p],
                m.c[t, p] / m.close_ff[t - 20, p] - 1,
                m.adv[t, p],
                m.c[t, p] / m.close_ff[t - 5, p] - 1,
                m.amt[t, p] / m.adv[t, p],
            ],
            columns=p,
        ).T
        ranks = features.rank()
        for rec in g.itertuples():
            weak = rec.type == "A" and features.loc[rec.j, 3] < features[3].median()
            assert weak == rec.W and rec.V == (weak and features.loc[rec.j, 4] >= 1)
            np.testing.assert_allclose(
                one(m, t, rec.j),
                [rec.gross, rec.net, rec.stress, rec.status],
                atol=1e-12,
                rtol=0,
            )
            np.testing.assert_allclose(
                one(m, t + 1, rec.j)[1], rec.late, atol=1e-12, rtol=0
            )
            dist = (
                ((ranks - ranks.loc[rec.j]) ** 2)
                .sum(axis=1)
                .drop(g.j)
                .sort_values(kind="stable")
            )
            for k in "XY":
                a = y[(y.id == rec.id) & (y.ref == k)]
                candidates = (
                    dist if k == "X" else dist[m.ind[t, dist.index] == m.ind[t, rec.j]]
                )
                assert a.j.tolist() == candidates.index[:5].tolist()
                for r in a.itertuples():
                    np.testing.assert_allclose(
                        one(m, t, r.j)[:2], [r.gross, r.net], atol=1e-12, rtol=0
                    )
    op = matrix(m, "open")
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    for k, b in books.items():
        for buy, sell, code, qty, cost, credit, extra in b["trades"]:
            i, j, h = m.days.get_loc(buy), m.codes.get_loc(code), m.days.get_loc(sell)
            value = op[i, j] * qty
            amount = value * m.o[h, j] / m.o[i, j]
            paid = value * (1 + m.rb[i] + m.slip[i, j]) + max(5 - value * 0.00025, 0)
            got = amount * (1 - m.rs[h] - m.slip[h, j]) - max(5 - amount * 0.00025, 0)
            assert h == i + 5 + extra and m.next_sell[i + 5, j] == h
            np.testing.assert_allclose([paid, got], [cost, credit], atol=1e-7, rtol=0)
    print(len(x), len(y), sum(len(b["trades"]) for b in books.values()))


if __name__ == "__main__":
    check()
