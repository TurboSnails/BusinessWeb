"""Scalar reconstruction from the filtered local B3 rows. No strategy code imported."""

import csv
import gzip
import itertools
import math
import sys
from collections import defaultdict
from pathlib import Path
from statistics import fmean, median

HERE = Path(__file__).resolve().parent


def flags(history):
    colors = [(x[4] > x[1]) - (x[4] < x[1]) for x in history[-10:]]
    volume = [x[5] for x in history[-11:]]
    rises = [volume[i + 1] > volume[i] for i in range(10)]
    falls = [volume[i + 1] < volume[i] for i in range(10)]
    a = [i for i, c in enumerate(colors) if c == 1]
    b = [i for i, c in enumerate(colors) if c == -1]
    two = colors[-2:] == [-1, 1]
    ten = min(len(a), len(b)) >= 3
    mean_filter = 10 * len(b) * sum(volume[i + 1] for i in a) >= 13 * len(a) * sum(
        volume[i + 1] for i in b
    )
    return (two, two and rises[-1] and falls[-2]), (
        ten,
        ten
        and mean_filter
        and sum(rises[i] for i in a) >= math.ceil(2 * len(a) / 3)
        and sum(falls[i] for i in b) >= math.ceil(2 * len(b) / 3),
    )


def returns(row):
    if not row or row[2] == row[3]:
        return 0, 0, 0, 0, 0, 0
    _, op, h, low, c, _, _ = row
    gross = (c - op) / op
    net = (9985 * c - 10015 * op) / (10015 * op)
    double = (9970 * c - 10030 * op) / (10030 * op)
    return (
        gross,
        net,
        double,
        net if low < op < h else 0,
        1,
        gross if low < op < h else 0,
    )


def run(root):
    days = (root / "calendar.txt").read_text().splitlines()
    book = defaultdict(dict)
    with (root / "market.csv").open() as f:
        for day, code, kind, *values in list_header(csv.reader(f)):
            assert code not in book[day]
            book[day][code] = (kind, *map(int, values))
    with gzip.open(HERE / "daily.csv.gz", "rt") as f:
        saved = {(r["day"], r["rule"], r["part"]): r for r in csv.DictReader(f)}
    count = len(saved)
    for i in range(20, len(days) - 2):
        day = days[i]
        history = [book[d] for d in days[i - 20 : i + 1]]
        valid = set.intersection(*(set(x) for x in history))

        def qualified(code, history=history):
            h = [x[code] for x in history]
            if all(4 * b[4] < 5 * a[1] < 6 * b[4] for b, a in itertools.pairwise(h)):
                return -median(x[-1] for x in h[:-1]), code

        top = sorted(candidate for code in valid if (candidate := qualified(code)))[
            :150
        ]
        ranked = sorted(
            (book[day][code][4] / book[day][code][1], code) for _, code in top
        )
        sig = [flags([d[code] for d in history]) for _, code in ranked]
        y = [
            returns(book[days[i + 1]].get(code))
            + returns(book[days[i + 2]].get(code))[:2]
            for _, code in ranked
        ]
        for j, rule in enumerate(("P0", "P2")):
            groups = defaultdict(list)
            hits = []
            for idx, (_, code) in enumerate(ranked):
                base, ok = sig[idx][j]
                if base:
                    group = (book[day][code][0], 3 * idx // len(top))
                    if ok:
                        hits.append((idx, group))
                    else:
                        groups[group].append(idx)
            for key in ("main", "ON", "PN", "all"):
                test = []
                for idx, g in hits:
                    if key != "all" and (
                        len(groups[g]) < 3 or key not in ("main", g[0])
                    ):
                        continue
                    gross, net, dc, edge, filled, _, _, lag = y[idx]
                    vals = {"gross": gross, "net": net, "fills": filled}
                    if key != "all":
                        ctr = fmean(y[k][0] for k in groups[g])
                        nxt = fmean(y[k][6] for k in groups[g])
                        vals.update(
                            bench=ctr,
                            diff=net - ctr,
                            grossDiff=gross - ctr,
                            double=dc - ctr,
                            edge=edge - fmean(y[k][5] for k in groups[g]),
                            delay=lag - nxt,
                        )
                    test.append(vals)
                if test:
                    ref = saved.pop((day, rule, key))
                    assert int(ref["n"]) == len(test)
                    for field in test[0]:
                        value = sum(v[field] for v in test)
                        if field != "fills":
                            value /= len(test)
                        assert abs(value - float(ref[field])) < 1e-11, (
                            day,
                            rule,
                            key,
                            field,
                            value,
                            ref[field],
                        )
    assert not saved
    print(count, "rows verified")


def list_header(reader):
    next(reader)
    return reader


if __name__ == "__main__":
    run(Path(sys.argv[1]))
