"""Separate arithmetic and combinatorial checks using the archived input records."""

import gzip
import itertools
import json
import math
import re
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent


def read(stem):
    return json.loads(gzip.decompress((HERE / (stem + ".json.gz")).read_bytes()))


def areas(n, width, winners):
    """Total k-tuples of consecutive hits in every possible contiguous window."""
    end = n - width
    seq = np.sort(winners)
    cumulative = [end + 1]
    for k in range(1, width + 2):
        total = (
            int(
                np.maximum(
                    0,
                    np.minimum(seq[: len(seq) - k + 1], end)
                    - np.maximum(seq[k - 1 :] - width + 1, 0)
                    + 1,
                ).sum()
            )
            if k <= len(seq)
            else 0
        )
        cumulative.append(total)
        if total == 0:
            break
    # First difference gives windows reaching at least k. Zeroth total is count of windows.
    ge = [
        cumulative[0],
        *(a - b for a, b in itertools.pairwise(cumulative[1:])),
        0,
    ]
    return [a - b for a, b in itertools.pairwise(ge)]


def check():
    results = read("results")
    rows = read("issues")
    src = {r["SECURITY_CODE"]: r for r in read("inputs") + read("extra")}
    notices = read("corrections")
    registry = read("roster")
    assert set(registry) - {r["code"] for r in rows} == {"688287", "301192", "301321"}
    nets = {}
    maxerr = 0
    multi = 0
    for r in rows:
        k = r["code"]
        s = src[k]
        assert registry[k] == r["listed"]
        n = int(Decimal(str(s["ONLINE_VA_SHARES"])) * 20)
        w = int(min(s["TOP_APPLY_MARKETCAP"] * 2, 20))
        terms = (
            notices[k]["terms"]
            if k in notices
            else re.findall(r"\d{3,}", s["BALLOT_NUM"])
        )
        arrays = []
        for t in terms:
            first = int(t) if k.startswith("6") else (int(t) - 1) % (10 ** len(t))
            arrays.append(np.arange(first, n, 10 ** len(t), dtype=np.int64))
        seq = np.concatenate(arrays)
        assert len(seq) * 500 == s["ONLINE_ISSUE_NUM"]
        assert areas(n, w, seq) == r["masses"], k
        multi += len(r["masses"]) > 2
        diff = datetime.fromisoformat(s["LISTING_DATE"]) - datetime.fromisoformat(
            s["BALLOT_PAY_DATE"]
        )
        principal = Decimal(str(s["ISSUE_PRICE"])) * 500
        amounts = {}
        for name in ["open", "close", "low", "double", "free", "local"]:
            quote = s["local"][name if name in ("low", "close") else "open"]
            sale = Decimal(str(quote)) * 500
            profit = (
                sale
                - max(Decimal(5), sale / (200 if name == "double" else 400))
                - principal * (1 + Decimal(diff.days) / 18250)
            )
            v = profit * w * len(seq) / n - int(name != "free")
            maxerr = max(maxerr, abs(float(v) - r["net"][name]))
            amounts[name] = v
        nets[k] = amounts
    for key, g in results.items():
        selected = [
            r
            for r in rows
            if r["code"].startswith("6" if key[0] == "K" else "3")
            and (key[1] == "A" or r["price"] <= 20)
        ]
        for period, summary in [("all", g), ("since", g["since"]), *g["years"].items()]:
            sub = [
                x
                for x in selected
                if period == "all"
                or (period == "since" and int(x["sub"][:4]) >= 2022)
                or x["sub"][:4] == period
            ]
            assert len(sub) == summary["n"]
            for mode, net in summary["net"].items():
                maxerr = max(
                    maxerr, abs(net - float(sum(nets[x["code"]][mode] for x in sub)))
                )
            assert abs(summary["zero"] - summary["miss"]) < 0.009
            assert (
                summary["loss"] >= summary["miss"]
                and summary["lossFree"] <= summary["loss"]
            )
        a = np.array(list(g["months"].values()))
        resid = a - np.mean(a)
        # Variance of overlapping four-month sums, with implicit zero padding.
        var = np.square(np.convolve(resid, np.ones(4))).sum() / 4
        assert math.isclose(a.sum() / math.sqrt(var), g["t"], rel_tol=1e-10)
    assert maxerr < 1e-7
    return {
        "records": len(rows),
        "corrections": len(notices),
        "multi": multi,
        "maxAbsCashError": maxerr,
    }


if __name__ == "__main__":
    obj = check()
    print(obj)
    (HERE / "audit.json").write_text(json.dumps(obj, indent=2) + "\n")
