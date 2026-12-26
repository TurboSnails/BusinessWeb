from fetch246 import HERE, query, write

if __name__ == "__main__":
    for i, key in enumerate(["赎回 第一次", "赎回 首次", "实施 提前赎回"], 3):
        data = query("2010-01-01", "2023-08-11", key)
        write(HERE / f"search{i}.json.gz", data)
