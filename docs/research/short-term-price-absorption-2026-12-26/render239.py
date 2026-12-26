"""A portable sensitivity plot with controls for strategy and number of dates omitted."""

import json

from audit239 import get, read
from ordered239 import HERE


def build():
    f = read("events")
    p = read("pairs")
    r = get("results")
    acct = get("accounts")
    out = {}
    for k, h in f.groupby("rule"):
        x = h.dropna(subset=["C_net"])
        d = (
            (x.net - x.C_net)
            .groupby(x.date)
            .mean()
            .sort_values(ascending=False, kind="stable")
        )
        info = []
        for t, val in d.head(20).items():
            a = x[x.date == t]
            b = p[(p.date == t) & (p.rule == k)]
            info.append(
                [
                    t.strftime("%F"),
                    val,
                    len(a),
                    a.net.mean(),
                    a.C_net.mean(),
                    ",".join(a.code) if len(a) < 4 else "",
                    ",".join(b.peer.unique()) if len(b) < 4 else "",
                ]
            )
        out[k] = {
            "net": r[k]["net"],
            "gross": r[k]["gross"],
            "n": len(h),
            "match": len(x),
            "days": len(d),
            "curve": [d.iloc[i:].mean() for i in range(21)],
            "top": info,
            "acct": acct[k],
        }
    return out


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace(
            "__DATA__",
            json.dumps(
                build(), ensure_ascii=False, allow_nan=False, separators=(",", ":")
            ),
        )
    )
