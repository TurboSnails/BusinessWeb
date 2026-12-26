"""Self-contained event chart with dated notices and holdings."""

import json

from run246 import HERE, group, pd


def read(name):
    return pd.read_csv(HERE / (name + ".csv.gz"), dtype={"id": str, "code": str})


def data():
    x = read("events")
    paths = read("paths")
    titles = pd.read_csv(
        HERE / "fields.csv", dtype=str, keep_default_na=False
    ).set_index("id")
    info = pd.read_csv(HERE / "roster.csv", dtype=str, keep_default_na=False).set_index(
        "id"
    )
    res = {}
    for key in "AWVR":
        rows = []
        subset = group(x[x.matched], key)
        a = paths[paths.id.isin(subset.id)].merge(x[["id", "day"]], on="id")
        avg = (
            a.groupby(["day", "lag"])[["index", "X", "Y"]].mean().groupby("lag").mean()
        )
        for r in subset.sort_values(["day", "code"]).itertuples():
            h = titles.loc[r.id]
            y = info.loc[r.id]
            p = paths[paths.id == r.id].sort_values("lag")
            rows.append(
                {
                    "code": r.code,
                    "date": y.date,
                    "deadline": y.D if key != "R" else "",
                    "id": r.id,
                    "link": h.path,
                    "title": h.title,
                    "entry": r.entry,
                    "net": r.net,
                    "X": r.Xgross,
                    "Y": r.Ygross,
                    "status": r.status,
                    "curve": p[["index", "X", "Y"]].round(4).values.tolist(),
                    "update": y["update"],
                }
            )
        res[key] = {"rows": rows, "mean": avg.round(4).values.tolist()}
    return {
        "items": res,
        "tests": json.loads((HERE / "results.json").read_text())["tests"],
    }


if __name__ == "__main__":
    s = json.dumps(
        data(), ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).replace("<", r"\u003c")
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", s)
    )
