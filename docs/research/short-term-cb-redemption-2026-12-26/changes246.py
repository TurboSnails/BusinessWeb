"""Find amendments to announced deadlines independent of result notices."""

from fetch246 import HERE, f, query, write

if __name__ == "__main__":
    for i, key in enumerate(
        ["调整 赎回 转债", "赎回 更正 转债", "赎回 延期 转债", "赎回 变更 转债"], 6
    ):
        data = query("2010-01-01", "2023-08-11", key)
        write(HERE / f"change{i}.json.gz", data)
    for i, key in enumerate(
        ["调整 提前赎回", "调整 赎回实施", "赎回登记日", "赎回实施 更正"], 10
    ):
        data = query("2010-01-01", "2023-08-11", key)
        write(HERE / f"change{i}.json.gz", data)
    from pdf246 import get

    for p in sorted(HERE.glob("change*.json.gz")):
        for a in f.read(p):
            for v in a["rows"]:
                if v["stock"] in {
                    "300433",
                    "601678",
                    "601222",
                    "603313",
                    "002773",
                    "002233",
                    "002074",
                }:
                    get(v)
