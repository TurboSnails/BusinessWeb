"""Small standalone viewer; embedded JSON contains only simulation summaries."""

import json

from data203 import HERE, B, M, daily, read


def render():
    _, ev, _, px, _ = daily()

    def exposure(r):
        sale, buy = r["orders"][:2]
        d = buy["day"]
        amounts = [
            buy["filled"] * 10 * px[M][d][1],
            (sale["position_before"] - sale["filled"]) * 10 * px[B][d][1],
            r["idle"] * r["capital"],
        ]
        return [x / sum(amounts) for x in amounts]

    runs = read(HERE / "orders.json.gz")["annual"]
    data = {
        "stats": read(HERE / "results.json")["cases"],
        "ideal": [e["net"] for e in ev],
        "rows": {},
    }
    for k, rows in runs.items():
        data["rows"][k] = [
            {
                key: r[key]
                for key in [
                    "start",
                    "finish",
                    "net",
                    "weight",
                    "idle",
                    "parts",
                    "residual",
                ]
            }
            | {
                "exposure": exposure(r),
                "orders": [
                    {
                        tag: o[tag]
                        for tag in (
                            "day",
                            "code",
                            "buy",
                            "planned",
                            "filled",
                            "cash_out",
                            "fee",
                            "ref_issue",
                            "reference",
                        )
                    }
                    for o in r["orders"]
                ],
            }
            for r in rows
        ]
    template = (HERE / "viewer.template").read_text()
    (HERE / "viewer.html").write_text(
        template.replace(
            "RUNS203", json.dumps(data, separators=(",", ":"), allow_nan=False)
        )
    )


if __name__ == "__main__":
    render()
