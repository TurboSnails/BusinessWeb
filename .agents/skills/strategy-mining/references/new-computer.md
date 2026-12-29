# 换电脑

git 里有代码、依赖版本、规则、登记簿、每份研究的输入哈希。不在 git 里的是行情库、输入快照和旧研究的原始数据，约 3 GB；清单是 `research-py/local-data.json`。这些数据多数不许转发，由用户自己拷，不经过公开的地方。

## 原来那台

1. 提交并推送研究改动。
2. `labkit pack --out <仓库外的目录>`，得到一个 `.tar`，同时更新清单。
3. 提交并推送清单。

`pack` 报「比清单少了文件」，说明这台电脑的数据不全。先补齐；用户确认不要了才加 `--force`。

## 新的这台

先装 git、[uv](https://docs.astral.sh/uv/)、Node（版本见 `.nvmrc`）。

```bash
git clone https://github.com/TurboSnails/BusinessWeb.git && cd BusinessWeb/research-py
uv sync --frozen                                  # 连 Python 一起装好，版本锁死
.venv/bin/python -m labkit unpack <数据包>.tar    # 逐个核对哈希
.venv/bin/python -m labkit verify
```

告诉用户三件事：算得是否一致，缺什么，缺的影响什么。`verify` 的三块输出正好对应。

## 没有数据包

| 缺的 | 怎么补 | 影响 |
|---|---|---|
| 旧研究的输入快照 | 按该研究 `inputs.lock.json` 的 `source_url` 重新下载，再 `lock` 一次。哈希相同才算同一份；来源更新过就补不回来 | 只影响重算那份旧研究 |
| 旧研究的原始数据 | 看对应目录的 `SOURCES.md` | 同上 |
| 行情库 | `python -m factorlab.datapack fetch-all --dry-run` 先看步骤，全部约 14 小时 | 重下的和原来不是同一份：能探索，不能做锁箱确认 |

## 锁箱确认之前

另跑 `python -m factorlab.datapack status`。它核对预注册里冻结的数据哈希，这次确认要用的文件必须全是 OK。

2026-12-29 的数据包里有 3 个 MISMATCH：`cn/fin_pit`、`cn/shares_pit`、`hk/fin_pit`，另外没有美股财报 `us_sec`。原来那台就是这样，不是搬运弄坏的。对应的确认检验（L-038、L-043、L-045）已在 2026-12 用冻结的原版做完，做新研究不受影响。这三条的每月前推要接着用原版，它在做确认的那台电脑上，重新下载补不回来。

## 两台轮流用

- 开工先 `git pull`。`register` 靠登记簿和上次 `git fetch` 取号，旧了会撞号。
- 登记、冻结的提交当天推送。
- 同一项研究的 `forward` 固定在一台电脑上跑，记录只追加。
- 在新电脑上做过研究，回原来那台之前再 `pack` 一次。

## 不会跟过去的

- `research-py/.secrets/`、`FRED_API_KEY` 等密钥：由用户在新电脑上自己建。
- 本机定时任务：只影响网站数据，见 `docs/data-maintenance.md`「深交所数据本机刷新」。只在一台电脑上开。
- Claude 的私人记忆：研究要用的规则已经写进本 skill 和仓库文档，没有它也能照做。
