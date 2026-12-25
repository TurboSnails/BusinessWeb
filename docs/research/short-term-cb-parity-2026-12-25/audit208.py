"""Summarize missing conversion terms and the single unresolved early old bond."""

from collections import Counter
from statistics import mean

from parity208 import DS, HERE, IX, prices, read, write
from stats208 import table


def main():
    pre = read(HERE / "before.json.gz")
    fallback = []
    failures = []
    for d, g in pre.items():
        t = g["trades"]
        fallback.append(
            mean(t[k]["net"] for k in g["matches"])
            - mean(t[k]["last"] for k in g["old"])
        )
        for k, v in t.items():
            if v["status"] == "unresolved":
                failures.append(
                    {
                        "code": k,
                        "roll": d,
                        "old": k in g["old"],
                        "paired": sum(k in group for group in g["matches"].values()),
                        "last": v["last"],
                        "old_size": len(g["old"]),
                    }
                )
    legs = table("legs")
    cp = prices()
    good = legs[legs.new & legs.status.eq("ok")]
    counts = Counter(
        sum(bool(cp[r.code].get(d)) for d in DS[IX[r.roll] - 5 : IX[r.roll]])
        for r in good.itertuples()
    )
    write(
        HERE / "audit.json",
        {
            "failures": failures,
            "early_alt_A": mean(fallback),
            "available_days": dict(counts),
        },
    )


if __name__ == "__main__":
    main()
