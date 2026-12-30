---
name: opportunity-mining
description: Use when 用户要在 BusinessWeb 或 BizLode 里挖商机、找副业或接单方向、判断一个生意想法值不值得做、查某条线索（L-043 这类编号）或机会卡（OP-001）、做商机的每周复盘、更新网站自由之路的「找生意」页；或换电脑后要接着做商机研究。常见说法：「挖商机」「找生意」「这个点子能赚钱吗」「有没有人愿意付钱」「换电脑，商机研究要接着用」。挖股票策略、回测用 strategy-mining。
---

# 挖商机

**先有真人和出处，再有机会。** 研究规则和全部记录在私有仓库 BizLode，本 skill 负责找到它、按它的规则做一轮、把脱敏后的结论放到公开网站。

下文的 `opp` 是 `node .agents/skills/opportunity-mining/scripts/opportunity.mjs` 的简写，在 BusinessWeb 根目录跑。电脑上没有 `opp` 这个命令，给用户看的步骤要写全。

## 1. 找到 BizLode，确认能用

跑 `opp verify`。它会说出 BizLode 在哪、缺什么、哪些没同步。

- 0：继续。
- 1：缺东西。找不到 BizLode，或者用户说换电脑：读 [references/new-computer.md](references/new-computer.md)。拿不到 BizLode 就停在这里告诉用户，这一轮没法查重，也没法留下记录。
- 4：线索池自己有错。在 BizLode 跑 `python3 -I .agents/skills/biz-scan/scripts/check_leads.py`，照它说的改好再往下。
- 3：没同步。远端有新提交先 `git pull --ff-only`。有别人没提交的改动，就保留原样，只改自己要改的地方。

返回 1 或 4 时，也看一眼输出最后的「没同步的」。处理完再跑一次。

然后读 BizLode 的 `AGENTS.md`（所有者的条件、证据和隐私规则）和 `docs/gates.md`（等级和门槛）。

做完的标志：说得出 BizLode 的路径，和最近一轮是第几轮（`leads-archive.md` 最后一行）。

## 2. 按用户要的，走 BizLode 自己的 skill

先到 BizLode 根目录，`biz-*` skill 里的命令都在那里跑。`opportunity.mjs` 的命令始终在 BusinessWeb 根目录跑。

| 用户要什么 | 读 BizLode 的哪一份 |
|---|---|
| 挖新的、看看有什么机会 | `.agents/skills/biz-scan/SKILL.md` |
| 「我有个点子」「这个能赚钱吗」 | 按 `biz-scan` 第 2 步查重和快筛，过了再走第 3、4 步；不管结果怎样，都按第 5 步记下来 |
| 深挖一条线索、建机会卡 | `.agents/skills/biz-discover/SKILL.md` |
| 补一张卡的价格、获客、反证 | `.agents/skills/biz-investigate/SKILL.md` |
| 盲审、核对证据 | `.agents/skills/biz-challenge/SKILL.md` |
| 复盘、这周做什么、刚和客户聊完，或贴来网站「本周复盘」的记录 | `.agents/skills/biz-weekly/SKILL.md` |
| 只更新网站 | 跳到第 4 步 |

**每冒出一个点子，联网之前先查重。** 在 BusinessWeb 根目录跑，它会自己找到 BizLode，把在看的和放弃过的一起搜，几秒钟就好，换两三种叫法：

```bash
node .agents/skills/opportunity-mining/scripts/opportunity.mjs find 封闭测试 测试员 "closed testing"
```

命中了「已放弃」，就告诉用户当时为什么放弃，只有那条理由变了才重新查。最后一行「查重：……」是回执，留着，第 5 步要原样贴出来。

用户赶时间，就只查一个话题，把它走完：查重、快筛、找真人、找反证、记进线索池。

做完的标志：查过的每一条都记在 `leads.md` 或 `leads-archive.md`，包括放弃的；`check_leads.py` 通过。

## 3. 收尾 BizLode

只提交这次自己改的文件，推送到它的私有远端。没推送的记录换电脑就没了。`private/` 不进 Git。

## 4. 更新网站

用户说了要更新网站，或者这一轮改变了「现在在看的五条」「建议先做什么」、卡片状态、和真人聊过的次数，就回到 BusinessWeb 根目录，读 [references/publish.md](references/publish.md) 再动手。网站是公开的，BizLode 是私有的，中间隔着脱敏和 `opp check`。

## 5. 交代结果

第一句说有没有值得挖的。有，就说是谁、什么麻烦、为此花过多少时间或钱、出处、最强的反证、下一步谁做什么。没有，就直说这轮查了哪几类、为什么都放下，这也是合格的一轮。

查过新点子的，接着原样贴出 `find` 打印的那行「查重：……」。没有这一行，说明还没查重，回去跑。用户只让看、不让改文件的时候也一样，`find` 和 `verify` 都不改东西。

最后列出只有用户能做的一到三件事，每件写大约几分钟。

状态由用户定，对外的消息由用户自己发。agent 写建议和草稿。

## 容易走偏的时候

| 心里想的 | 实际情况 |
|---|---|
| 联网被拦了，凭常识先给一个机会 | 没有真人、没有出处的，按规则只是推测。写「查过，没找到」，附关键词和被拦的网站 |
| 用户赶时间，先联网，查重和 `verify` 回头再说 | 试过：交上来的「新商机」早就放弃过，用户白高兴一场。`find` 比一次联网搜索还快 |
| 没跑 `find`，凭印象写「已查重，没有记录」 | 这是编的。贴得出回执才算查过 |
| 刚记成「观察」的新线索，用户说挖到了就更新，那就加进网站的「在看的」 | 那里只放「现在先做哪条」里的，和用户点名、又有标价的。新观察的只改轮次和数目，见 publish.md |
| 「一人公司」页原来有实验模板，照着再加一个 | 那是旧办法。新机会先进 BizLode，再由数据文件上网站 |
| 用户要写具体、要有链接，就把发帖人的帖子放上去 | 公开页面写「有两位公开说愿意付钱」。链接只放官方、报道、公开标价 |
| 标着「推测」「仅摘要」的话，顺一顺更好读 | 照样标出来，或者不写 |
| 「商机挖掘」就是仓库里的 `strategy-mining` | 那个管股票策略和回测，数据、规则、换电脑的办法都不一样 |
