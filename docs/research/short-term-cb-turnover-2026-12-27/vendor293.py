"""Collect only CB quote days needed for the independent volume and price checks."""

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from run293 import HERE, m

# isort: split
from vendor283 import get


def main():
    wanted = defaultdict(set)
    for months in m.read(HERE / "events.json.gz").values():
        for mo in months:
            for r in mo["trades"]:
                wanted[r["code"]].update([r["signal"], r["day"]])
    with ThreadPoolExecutor(4) as pool:
        data = dict(pool.map(get, sorted(wanted.items())))
    m.write(HERE / "vendor.json.gz", data)
    print(
        len(data),
        sum(len(v) for v in wanted.values()),
        sum(len(a["rows"]) for v in data.values() for a in v),
    )


if __name__ == "__main__":
    main()
