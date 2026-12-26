"""Build the standalone comparison without live lookups."""

from replay236 import csv
from source236 import HERE, read


def render():
    raw = csv("settled.csv.gz")
    rows = raw[raw.rule == "T"].merge(
        raw[raw.rule == "N"][["id", "scenario", "net"]].rename(
            columns={"net": "direct"}
        ),
        on=["id", "scenario"],
        validate="one_to_one",
    )
    links = {
        r["id"]: "https://static.cninfo.com.cn/" + r["path"]
        for k in ("documents", "extra")
        for r in read(HERE / (k + ".json.gz"))
    }
    rows = rows.merge(
        csv("terms.csv")[["id", "revision", "expiry"]], on="id", validate="many_to_one"
    )
    for key in ("id", "result_id", "revision"):
        rows[key + "Url"] = rows[key].map(links)
    assert rows.idUrl.notna().all() and rows.result_idUrl.notna().all()
    data = rows.to_json(orient="records", double_precision=14)
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", data)
    )


if __name__ == "__main__":
    render()
