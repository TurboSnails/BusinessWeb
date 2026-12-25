"""Generate an offline view with independent date weighting for each window."""

import json

from audit219 import events, pair, read
from leader219 import HERE


def stats(x, keys):
    data = x.dropna(subset=[k + s for k in keys for s in ("_h", "_b")])
    d = data.groupby("date").mean(numeric_only=True)
    result = {"count": len(data), "days": len(d)}
    for k in keys:
        a = d[k + "_h"]
        b = d[k + "_b"]
        result[k] = [a.mean(), b.mean(), (a - b).mean()]
    return result


def build():
    f = pair(events())
    source = read("audit.json")["pairs"]
    output = {}
    for (side, c), g in f.groupby(["side", "cohort"]):
        name = ("up" if side == 1 else "down") + c
        rows = output[name] = {}

        def aggregate(z):
            return [
                stats(z, ["gap", "intraday", "nextday"]),
                stats(z, ["net"]) if z.side.iloc[0] == 1 else None,
            ]

        for key, z in [
            ("all", g),
            ("early", g[g.date.dt.year < 2017]),
            ("late", g[g.date.dt.year >= 2017]),
            *g.groupby(g.date.dt.year),
        ]:
            rows[str(key)] = aggregate(z)
        for r in rows["all"]:
            if r:
                for k, v in r.items():
                    if isinstance(v, list):
                        assert abs(v[2] - source[name][k]["mean"]) < 1e-12
    return output


if __name__ == "__main__":
    data = json.dumps(build(), allow_nan=False, separators=(",", ":"))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("DATA_HERE", data)
    )
