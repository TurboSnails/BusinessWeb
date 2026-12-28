"""Post-hoc diagnostic: preserve exactly the runs of next-day resales."""

import csv
import gzip
import io
import json
from bisect import bisect_right
from random import Random

import numpy as np
from timing370 import HERE, SRC, N, replay, summarize


class Runs:
    """Rank schedules of whole runs separated by at least two trading days."""

    def __init__(self, years, trades, sell, buy):
        n = len(years)
        runs = []
        for pair in trades:
            if runs and pair[0] == runs[-1][-1][1] + 1:
                runs[-1].append(pair)
            else:
                runs.append([pair])
        self.runs = runs
        self.tables = []
        suffix = [1] * (n + 2)
        for run in reversed(runs):
            a = run[0][0]
            length = run[-1][1] - a
            weight = [0] * (n + 2)
            for i in reversed(range(1, n - length)):
                shift = i - a
                weight[i] = weight[i + 1]
                if all(
                    sell[x + shift]
                    and buy[y + shift]
                    and years[x] == years[x + shift]
                    and years[y] == years[y + shift]
                    and (years[x] == years[y] or shift == 0)
                    for x, y in run
                ):
                    weight[i] += suffix[i + length + 2]
            self.tables.append([-x for x in weight])
            suffix = weight
        self.tables.reverse()
        self.count = suffix[1]
        assert self.count

    def unrank(self, k):
        if not 0 <= k < self.count:
            raise IndexError(k)
        path = []
        start = 1
        for run, neg in zip(self.runs, self.tables, strict=True):
            target = k + neg[start]
            first = bisect_right(neg, target, lo=start) - 1
            k = target - neg[first]
            shift = first - run[0][0]
            path.extend((i + shift, j + shift) for i, j in run)
            start = path[-1][1] + 2
        assert k == 0
        return path


def run():
    with (SRC / "daily.csv").open() as f:
        daily = list(csv.DictReader(f))
    raw = json.loads((SRC / "trades.json").read_text())
    out = {}
    stream = io.StringIO()
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(["code", "draw", "end", "dd", "saleIndices"])
    for code, src in raw.items():
        rows = [r for r in daily if r["code"] == code]
        days = [r["day"] for r in rows]
        years = [d[:4] for d in days]
        trades = [(days.index(t["sell"]), days.index(t["buy"])) for t in src["main"]]
        ran = Runs(
            years, trades, [int(r["sell"]) for r in rows], [int(r["buy"]) for r in rows]
        )
        rng = Random(3700000 + int(code))
        paths = np.array(
            [trades] + [ran.unrank(rng.randrange(ran.count)) for _ in range(N)],
            dtype=np.int16,
        )
        gaps = paths[:, 1:, 0] - paths[:, :-1, 1]
        assert np.all((gaps == 1) == (gaps[0] == 1))
        prices = []
        for row in rows:
            prices.append(int(row["close"]) or prices[-1])
        end, dd = replay(prices, paths, [float(r["wealth"]) for r in rows])
        out[code] = {
            "lengths": [len(g) for g in ran.runs],
            "count": str(ran.count),
            **summarize(end, dd),
        }
        for k in range(1, N + 1):
            writer.writerow(
                [
                    code,
                    k,
                    f"{end[k]:.7f}",
                    f"{dd[k]:.12f}",
                    " ".join(map(str, paths[k, :, 0].tolist())),
                ]
            )
        print(code, out[code])
    (HERE / "grouped.csv.gz").write_bytes(
        gzip.compress(stream.getvalue().encode(), compresslevel=6, mtime=0)
    )
    (HERE / "grouped.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
