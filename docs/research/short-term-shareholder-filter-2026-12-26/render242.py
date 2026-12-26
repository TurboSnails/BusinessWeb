"""Compare frozen order books and their filtered counterparts, with dated filing references."""

import json

import pandas as pd

from orders242 import HERE


def make():
    out = json.loads((HERE / "results.json").read_text())["books"]
    a = pd.read_csv(HERE / "paths.csv.gz", float_precision="round_trip")
    for (k, mode), x in a.groupby(["book", "mode"]):
        table = x.pivot(index="date", columns="case", values="nav")
        out[k]["accounts"][mode]["path"] = (
            table[["original", "filtered"]].to_numpy().tolist()
        )
    pdf = pd.read_csv(HERE / "pages.csv", dtype={"code": str})
    flags = pd.read_csv(HERE / "slots.csv", dtype={"code": str})
    paper = pd.read_csv(HERE / "filings.csv", dtype={"code": str}).merge(
        pdf, on=["id", "code"], validate="1:1"
    )
    paper = paper.merge(
        flags[flags.skip][["code", "day", "growth", "prev_n"]].drop_duplicates(),
        on=["code", "day"],
        validate="1:1",
    )
    assert len(paper) == 12
    return {
        "cal": table.index.tolist(),
        "books": out,
        "paper": paper.to_dict("records"),
    }


if __name__ == "__main__":
    text = json.dumps(make(), separators=(",", ":"), allow_nan=False).replace(
        "<", r"\u003c"
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", text)
    )
