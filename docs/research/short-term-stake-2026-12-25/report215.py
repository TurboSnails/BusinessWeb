"""Audit membership, never used for orders."""

import pandas as pd

from fetch215 import HERE, read, write


def diagnostic(s):
    d = s.groupby("day")[["net", "style", "industry", "tape"]].mean()
    return dict(n=len(s), days=len(d), **d.mean().to_dict())


def main():
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "id": str})
    pdf = pd.DataFrame(read("pdf.json.gz"))
    pdf["warning"] = pdf[["h_share", "issue", "transfer", "unreadable"]].any(axis=1)
    e = e.merge(pdf[["id", "warning"]], on="id", validate="one_to_one")
    assert len(e) == 550
    review = pd.read_csv(HERE / "methods.csv", dtype=str)
    assert set(e[e.V].id) == set(review.id)
    e = e.merge(review, on="id", how="left", validate="one_to_one")
    parts = {k: diagnostic(z) for k, z in e[e.V].groupby("kind")}
    daily = e[e.V].groupby("day").net.mean()
    top = daily.nlargest(3)
    print(parts)
    block = e[e.kind == "涉及大宗"].groupby("day").net.mean().sort_values()
    out = {
        "block_drop3": block.iloc[:-3].mean(),
        "without_block": diagnostic(e[e.V & (e.kind != "涉及大宗")]),
        "warning_n": int(e.warning.sum()),
        "no_warning": diagnostic(e[~e.warning]),
        "parts": parts,
        "top3": top.to_dict(),
    }
    write("methods.json", out)
    e = e.fillna({"kind": "", "method": ""})
    fields = [
        "code",
        "date",
        "path",
        "day",
        "buy",
        "net",
        "style",
        "industry",
        "tape",
        "gap",
        "status",
        "C",
        "N",
        "R",
        "D",
        "V",
        "kind",
        "method",
        "warning",
        "title",
    ]
    src = (
        e[fields]
        .to_json(orient="records", force_ascii=False, double_precision=12)
        .replace("<", "\\u003c")
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("DATASET", src)
    )


if __name__ == "__main__":
    main()
