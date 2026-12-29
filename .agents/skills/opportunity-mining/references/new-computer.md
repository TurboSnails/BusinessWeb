# 换电脑

商机研究分在三处，只有前两处在 Git 里：

| 东西 | 在哪 | 怎么过去 |
|---|---|---|
| 网站、本 skill | BusinessWeb（公开） | 推送，再克隆 |
| 线索、证据、卡片、研究规则、`biz-*` skill | BizLode（私有） | 推送，再克隆 |
| 联系人对照表、网站屏蔽词、看过的单子 | BizLode 的 `private/` | 打包，自己拷 |

股票策略研究的数据另有一套。仓库里有 `.agents/skills/strategy-mining/` 的话，按它的换电脑说明做；用户说「都要搬」时两份都做。

## 原来那台

1. 在 BusinessWeb 根目录跑 `node .agents/skills/opportunity-mining/scripts/opportunity.mjs verify`。它列出 BizLode 的全部、BusinessWeb 里和商机有关的没提交、没推送的东西。BusinessWeb 的其他改动它不管，再跑 `git status --short` 和 `git log --oneline origin/main..HEAD` 看一遍。
2. 让用户知道每个没提交的文件是什么，得到同意后提交并推送。拿不准是谁改的，先问。
3. 打包 `private/`：`node .agents/skills/opportunity-mining/scripts/opportunity.mjs pack --out <两个仓库以外的目录>`，得到一个 `.tar.gz`。里面有真名，只用隔空投送或 U 盘。空文件夹不会带过去。
4. 再跑一次第 1 步的三条命令，都要没有遗漏。
5. 新电脑上解包、核对完，再删掉两边的压缩包。旧电脑先别清空。

## 新的这台

先装 git、Node（版本见 `.nvmrc`）、python3、[gh](https://cli.github.com/)。`gh auth login` 要登录能看到 BizLode 的那个账号。

```bash
git clone https://github.com/TurboSnails/BusinessWeb.git
gh repo clone TurboSnails/BizLode            # 放在 BusinessWeb 旁边，会自动找到
cd BusinessWeb
npm ci                                       # 网站的依赖，跑测试、看页面要用
node .agents/skills/opportunity-mining/scripts/opportunity.mjs unpack <拷过来的包>
node .agents/skills/opportunity-mining/scripts/opportunity.mjs verify      # 返回 0 才算搬完
```

`verify` 返回 1 是缺东西，按它列的补；4 是线索池自己有错，和搬家无关，照 SKILL.md 第 1 步处理；3 是没同步，两边都 `git pull --ff-only`。

BizLode 放在别处，就设环境变量 `BIZLODE_DIR`。

`claude` 和 `codex` 都装好、登录好。盲审可以换成同一个模型开新会话，要在 `challenge.md` 里写明。核对证据不行，同一个模型不能核自己写的，缺一个就先留空。

## 没有带上 `private/`

研究能接着做。联系人代号对不上真人，要用户自己回忆。网站屏蔽词要先重建：在 BizLode 的 `private/site-blocklist.txt` 一行写一个词，把所在国家城市、公司、联系人真名和网名、个人发单网站的名字写进去。缺这个文件，`opportunity.mjs check` 不放行。

## 不会跟过去的

- 会话里建的定时任务：新会话要重建，做法见 BizLode 的 `leads.md`「现在先做哪条」。只在一台电脑上开。
- 两边的登录状态，和 Claude 的私人记忆。规则都在仓库里，没有记忆也能照做。

## 两台轮流用

开工先在两个仓库 `git pull --ff-only`，收工当天推送。线索编号靠现有最大值加一，旧了会撞号。
