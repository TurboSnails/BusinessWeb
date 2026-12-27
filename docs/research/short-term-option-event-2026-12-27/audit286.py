"""Independent selection and amount checks from exchange CSV rows."""

import csv
from collections import Counter
from decimal import Decimal as D
from zipfile import ZipFile

import numpy as np

from panel286 import CAL, inputs, read, write


def avg(values):
    return float(np.mean(values))


def audit():
    trade = read("trades.json.gz")
    ds = read("panel.json.gz")["dates"]
    cal = {
        r["yymm"]: ds.index(r["expiry"])
        for r in csv.DictReader(CAL.read_text().splitlines())
        if r["expiry"] in ds
    }
    source = inputs()
    pulls = {}

    def quotes(day, kind):
        if (day, kind) not in pulls:
            p, m = source[day]
            with ZipFile(p) as z:
                rows = csv.reader(z.read(m).decode("gb18030").splitlines())
                keep = {kind, {"IO": "IF", "HO": "IH", "MO": "IM"}[kind]}
                pulls[day, kind] = {
                    r[0].strip(): r for r in rows if r and r[0].strip()[:2] in keep
                }
        return pulls[day, kind]

    out = {}
    for key, t in trade["events"].items():
        k = key[:2]
        F = {"IO": "IF", "HO": "IH", "MO": "IM"}[k]
        table = []
        grp = Counter()
        matched = []
        candidates = trade["others"]
        for x in t:
            i = ds.index(x["B"])
            s = x["S"]
            d = x["release"]
            assert (
                ds[i - 1] == s
                and x["B"] < d <= ds[i + 1]
                and x["h"] == 1 + int(ds[i + 1] == d)
            )
            assert x["E"] == ds[i + x["h"]] and x["stamp"] < s
            prev = quotes(s, k)
            ym = min(
                name[2:6]
                for name in prev
                if name.startswith(k)
                and cal.get(name[2:6], 0) >= i + 5
                and F + name[2:6] in prev
            )
            ref = D(prev[F + ym][9])
            strikes = [
                int(name[9:])
                for name in prev
                if name.startswith(k + ym + "-P-")
                and name.replace("-P-", "-C-") in prev
            ]
            strike = min(sorted(strikes), key=lambda K: abs(K - ref))
            assert x["K"] == strike and x["ym"] == ym and x["ref"] == float(ref)
            points = []
            imbalance = []
            allpx = []
            for day in (x["B"], x["E"]):
                raw = quotes(day, k)
                call, put, front = [
                    D(raw[name][1])
                    for name in [
                        k + ym + "-C-" + str(strike),
                        k + ym + "-P-" + str(strike),
                        F + ym,
                    ]
                ]
                points.append([int(100 * call), int(100 * put)])
                imbalance.append(float((call - put + strike - front) / ref) * 1e4)
                allpx.append([float(call), float(put), float(front)])
            pnl = sum(max(0, points[1][i] - 70) - points[0][i] - 70 for i in [0, 1])
            assert (
                abs(pnl - x["net_yuan"]) < 1e-6
                and abs(pnl / float(ref) / 100 - x["main"]["net"]) < 1e-10
            )
            table.append(
                {
                    "day": x["release"],
                    "px": allpx,
                    "gap": imbalance,
                    "anomaly": max(map(abs, imbalance)) > 50,
                    "pnl": pnl,
                    "bp": 100 * pnl / float(ref),
                }
            )
            if x["controls"]:
                grp.update(x["controls"])
                matched.append(x)
        control = [candidates[c] for c in grp.elements()]
        impact = Counter()
        uses = Counter()
        for y in control:
            impact[y["B"]] += y["main"]["gross"] * 1e4
            uses[y["B"]] += 1
        top = [d for d, _ in impact.most_common(3)]
        net = avg([x["main"]["net"] for x in matched]) * 1e4
        ex = net - avg([x["main"]["gross"] for x in control if x["B"] not in top]) * 1e4

        def profile(z, k=k):
            return [
                avg([x["days"] for x in z]),
                avg(
                    [
                        sum(
                            D(
                                quotes(x["S"], k)[
                                    k + x["ym"] + "-" + side + "-" + str(x["K"])
                                ][9]
                            )
                            for side in "CP"
                        )
                        / D(str(x["ref"]))
                        * 10000
                        for x in z
                    ]
                ),
                avg([abs(x["K"] / x["ref"] - 1) * 10000 for x in z]),
            ]

        bytype = {}
        for h in (1, 2):
            items = [x for x in t if x["h"] == h]
            bytype[h] = [
                len(items),
                *[
                    avg([x["main"][field] * 10000 for x in items])
                    for field in ["gross", "net"]
                ],
            ]
        out[key] = {
            "legs": table,
            "largest": top,
            "peak": max(uses.values()),
            "distinct": len(uses),
            "ex_top": ex,
            "balance": [profile(matched), profile(control)],
            "good": avg([x["bp"] for x in table if not x["anomaly"]]),
            "abnormal": sum(z["anomaly"] for z in table),
            "timing": bytype,
        }
        print(
            key,
            len(uses),
            max(uses.values()),
            round(ex, 2),
            round(out[key]["good"], 2),
            out[key]["abnormal"],
            np.round(out[key]["balance"], 1).tolist(),
            np.round(list(bytype.values()), 2).tolist(),
        )
    write("audit.json", out)


if __name__ == "__main__":
    audit()
