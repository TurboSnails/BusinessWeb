import json

from align202 import local
from data202 import HERE, read


def render():
    data = read(HERE / "alignment.json")["paired"]
    days, _ = local()
    for row in data["rows"]:
        row["ends"] = [days[days.index(d) + 6] for d in row["starts"]]
    data["exact"] = read(HERE / "exact.json")
    page = (
        (HERE / "matrix.template")
        .read_text()
        .replace("DATA_202", json.dumps(data, allow_nan=False, separators=(",", ":")))
    )
    (HERE / "matrix.html").write_text(page)


if __name__ == "__main__":
    render()
