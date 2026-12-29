# 换电脑也能一致地做策略研究

模式：快速。只加三条命令和一份 skill，不改引擎、不改旧判定、不动网站页面。

## Why

代码在 git 里，但行情库、输入快照和旧研究的原始数据（约 3 GB）不在；换了电脑，不知道缺什么，也没法确认算得是否一样。找点子、查重、交代结果的做法只写在聊天记录和私人记忆里，新会话会直接写脚本看收益，流程留到最后才补。

## What Changes

- `labkit pack` / `unpack`：一个文件带走不进 git 的研究数据，逐个核对 sha256。
- `labkit verify`：核对环境、算法、数据，说明缺什么、影响什么。
- 清单 `research-py/local-data.json` 进 git，每组只记文件数、大小、合并哈希。
- 用行情库的研究，复算脚本可以只借 `labkit.inputs.load_prices` 取数；此前既不许导入 `labkit` 又不许直读行情，走不到判定。
- `.agents/skills/strategy-mining/`：什么时候查重、怎么找点子、何时才能看收益、结果怎么交代；`AGENTS.md` 加一条指路。

## Impact

- 规格：`research-lifecycle` 新增两条要求。
- 代码：`research-py/labkit/machine.py`、`cli.py`、`study.py`（只比不写的重算、复算取数的例外）、`closure.py`、`factorlab/datapack.py`（把安全读写拆成可复用的函数，行为不变）。
