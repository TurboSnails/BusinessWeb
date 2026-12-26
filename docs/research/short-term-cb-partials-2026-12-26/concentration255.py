"""Post-result attribution by original entry month, keeping every fill unchanged."""

from collections import defaultdict

from input255 import HERE, m


def main():
    results = m.read(HERE / "results.json")
    out = {}
    for key, books in m.read(HERE / "books.json.gz").items():
        if not key.startswith("2023"):
            continue
        out[key] = {}
        for leg in "NMR":
            month = defaultdict(int)
            years = defaultdict(int)
            for book, sign in [("NMR", 1), ("NMR".replace(leg, ""), -1)]:
                for o in books[book]["orders"]:
                    v = sign * o.get("pnl", 0)
                    month[o["entry"][:7]] += v
                    years[o["entry"][:4]] += v
            total = sum(month.values())
            assert abs(total / 1e6 - results[key]["NMR"]["increment"][leg]) < 1e-6
            top = sorted(month, key=month.get, reverse=True)[:3]
            out[key][leg] = {
                "months": {k: v / 1e6 for k, v in sorted(month.items())},
                "years": {k: v / 1e6 for k, v in years.items()},
                "best": top,
                "trim": (total - sum(month[k] for k in top)) / 1e6,
            }
            print(key, leg, out[key][leg]["trim"], out[key][leg]["years"])
    m.write(HERE / "concentration.json", out)


if __name__ == "__main__":
    main()
