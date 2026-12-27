import json

from world280 import HERE, MARKETS, read

names = [
    "沪市",
    "香港",
    "台湾",
    "日本",
    "韩国",
    "澳洲",
    "英国",
    "德国",
    "法国",
    "瑞士",
    "加拿大",
    "印度",
]
data = read("windows.json.gz")
obj = {}
for label, (k, (ticker, _, _)) in zip(names, MARKETS.items(), strict=True):
    s = data["results"][k]

    def compact(rows):
        return [
            [
                [
                    t["buy"],
                    t.get("exit", t["sell"]),
                    t["delay"],
                    round(t["g"] * 1e4, 7),
                    round(t["n"] * 1e4, 7),
                ]
                for t in group
            ]
            for group in rows
        ]

    obj[k] = [label, ticker, compact(s["main"]), compact(s["checks"]["opens"])]
txt = (
    (HERE / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(obj, separators=(",", ":"), ensure_ascii=False))
    .replace("__MONTHS__", json.dumps(data["months"]))
)
(HERE / "viewer.html").write_text(txt)
