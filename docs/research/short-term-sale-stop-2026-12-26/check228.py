"""Cross-check announced actions against the frozen PDF samples and flag ambiguous titles."""

import hashlib

import pandas as pd

from source228 import HERE, read, sample, source, write

UNCLEAR = ["1208006684", "1212110812"]
COMPLETE = "1214159081"


def main():
    f = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str, "code": str})
    v = f[f.V]
    notes = pd.read_csv(HERE / "manual.csv", dtype={"id": str, "code": str})
    docs = read(HERE / "documents.json.gz")
    extra = read(HERE / "extra.json.gz")
    tags, _ = source()
    assert {a["id"] for a in docs} == {a["id"] for a in tags if sample(a)}
    assert (
        {a["id"] for a in extra} == set(v.id) == set(notes[notes["sample"] == "V71"].id)
    )
    assert all(r["chars"] > 0 and len(r["sha256"]) == 64 for r in docs + extra)
    lookup = {a["id"]: a for a in docs + extra}
    assert all(r == lookup[r["id"]] for r in docs + extra)
    for g, n, label in [("stop", 30, "A30"), ("complete", 10, "F10")]:
        picks = sorted(
            [r["id"] for r in tags if r["group"] == g],
            key=lambda k: hashlib.sha256(k.encode()).hexdigest(),
        )[:n]
        assert notes[notes["sample"] == label].id.tolist() == picks
    for a in notes.itertuples():
        r = lookup[a.id]
        assert a.url.endswith(r["path"]) and r["code"] == a.code and r["date"] == a.date
    actions = pd.crosstab(notes["sample"], notes.direction).to_dict("index")
    out = {
        "manual": actions,
        "docs": len(docs),
        "extra": len(extra),
        "distinct": len(lookup),
        "checks": [],
    }
    for mask in [[], UNCLEAR, UNCLEAR + [COMPLETE]]:
        z = v[~v.id.isin(mask)]
        days = (
            z.groupby("buy")[["net", "style", "industry", "tape"]]
            .mean()
            .sort_values("net", ascending=False)
        )
        out["checks"].append(
            {
                "exclude": mask,
                "n": len(z),
                "days": len(days),
                "trim": {n: days.iloc[n:].mean().to_dict() for n in (0, 2, 4, 10)},
            }
        )
    write(HERE / "check.json", out)


if __name__ == "__main__":
    main()
