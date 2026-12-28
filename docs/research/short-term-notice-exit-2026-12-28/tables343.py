"""Recreate the fourteen-row tables from the raw outputs."""

from original343 import HERE, RULES, load


def n(v):
    return f"{v:,.0f}".replace("-", "−")


def signed(v):
    return ("+" if v > 0 else "") + n(v)


def tables():
    r = load(HERE / "results.json")["tests"]
    timing = load(HERE / "timing.json")
    check = load(HERE / "check.json")
    size = load(HERE / "resize.json")
    a = []
    b = []
    c = []
    for k in RULES:
        v = r[k]
        x = v["base"]
        z = timing[k]
        h = check[k]
        a.append(
            [
                k,
                f"{x['hits']} / {x['advanced']}",
                x["days"],
                n(x["old"]),
                signed(x["gain"]),
                n(x["end"]),
                f"{x['dd0']:.2%} → {x['dd']:.2%}".replace("-", "−"),
            ]
        )
        b.append(
            [
                k,
                x["blocked"],
                n(x["avoided"]),
                n(x["missed"]),
                signed(v["pair"]["sum"]),
                f"{v['direct']['t_hac']:.2f} / {v['pair']['t_hac']:.2f}".replace(
                    "-", "−"
                ),
                f"{v['holm']:.4f}",
            ]
        )
        c.append(
            [
                k,
                signed(v["late"]["gain"]),
                signed(v["stress"]["gain"]),
                signed(size[k]["gain"]),
                signed(z["marked"]["gain"]),
                signed(z["after"]["gain"]),
                z["after"]["hits"],
                z["after"]["rematched"],
            ]
        )
        assert abs(h["entryGain"] + h["laterGain"] - x["gain"]) < 1e-7
    return [
        "\n".join("|" + "|".join(map(str, row)) + "|" for row in table)
        for table in [a, b, c]
    ]


if __name__ == "__main__":
    p = HERE / "RESULTS.md"
    s = p.read_text()
    for i, block in enumerate(tables()):
        s = s.replace(f"__TABLE{i}__", block)
        assert block in s
    p.write_text(s)
