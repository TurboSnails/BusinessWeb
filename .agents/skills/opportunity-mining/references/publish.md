# 更新网站的「找生意」页

先回到 BusinessWeb 根目录。页面是 `/life/opportunities`，每轮只改 `src/data/opportunities.json`。类型和算法在 `src/data/opportunities.ts`，判断办法在 `src/data/opportunityMethod.ts`；BizLode 的 `docs/gates.md` 改了，才跟着改后者。

## 改哪些

| 字段 | 从 BizLode 哪里来 |
|---|---|
| `asOf`、`round` | `leads-archive.md` 末尾的扫描记录 |
| `startedOn` | `directions/` 里第一个方向的 `created`，换方向也不改 |
| `counts` | 照抄 `check_leads.py` 打印的数，不自己加减：已经在线索池里的早就数过了 |
| `talks` | `contacts.yaml` 里对方回了话或付了钱的次数。只有这个变了也要更新网站 |
| `next`、`active` | `leads.md`「现在先做哪条」，最多五条，顺序照抄；继续和停的条件一条不少 |
| `cards` | `opportunities/*/card.md`，每张都放，状态和 `market`、`solution` 的等级照抄。`why`：停下的写为什么停，推进中的写最大的疑问。搁置的要写 `restart` |
| `practice` | `docs/tech-learning.md` |
| `dropped` | 新放弃的编号，配一个最主要的原因；原因的写法见 `DROP_REASONS` |
| `droppedPicks` | 最多八个，选别人看了有用的 |
| `lessons` | 最多四条，真踩过的坑 |

「一年收 6 万要多少人付钱」由 `price` 算出来，不手写。

哪些线索进 `active`：

- **刚记成「观察」的新线索**：没进「现在先做哪条」，就不进 `active`，只改 `round`、`asOf`、`counts`。告诉用户它记在 BizLode 里了。
- **用户点名要放的**：有同类标价就放进去。`active` 最多五条，满了就从最后一条往前换，告诉用户换下了哪几条。
- **没有标价的**：不放，因为算不出要卖多少份。告诉用户缺的是价格，查到了再放。不要填 0 或空着。

「回国后的双线发展」页的依据在 BizLode 的 `docs/remote-job.md`。那边先改，再改 `src/data/dualTrack.ts`；页面里的三个作品直接读 `practice`，练习改了名字，`WORK_USES` 跟着改。主线换不换由用户定，没定之前都写「建议」。

另外三处也有各自的依据，同样先改 BizLode，再改网站，没拍板之前都写「建议」：

| 网站 | BizLode |
|---|---|
| `src/data/toolBlueprints.ts` 和 `aiShortDrama.ts` 的 `PILOT`：两份视频蓝图值不值得做 | `docs/video-tools.md` |
| `src/data/lifeDecisions.ts`：四个大决定先怎么小试。「靠自己的产品挣钱」那条写着还没有陌生人付过钱，有人付了就改 | `docs/life-decisions.md` |
| 自由之路首页「本周复盘」顶上的期限和 14 天规则 | `biz-weekly` 和 `docs/gates.md` |

这一轮改变了某个大方向的结论，再改 `src/data/onePersonCompany.ts` 里 `BUSINESS_LINES` 的 `found`，那是「我的一人公司」页上的「查到现在」。

## 每条怎么写

写给不懂行的人看，每个字段一到三句。

- `who`：一群人和他们的麻烦，写到人群为止。
- `seen`：人数和行为，例如「四个人花过时间，没有人花过钱」。
- `doubt`：最可能让它不成立的那一条，直接写。
- `go`、`stop`：看得见的事，能判断真假。
- `sources`：只有三种，官方文件、媒体报道、卖家自己的公开标价。个人在掘金、知乎、论坛发的文章和回答不算报道，哪怕写得像。更新前重新打开，数字还在页面上才用。放不了链接就留空，页面会写明。
- 两样东西的价格和功能分开写，别拼成一个。只见过几个例子，就写「见到的三位里」，不写「都」。

**一个人的信息能拼出他是谁，就太细了。** 城市加职业、原话、发帖日期、帖子链接、代号，都留在 BizLode。例：

- BizLode 里：某城市一家公司的负责人几号在哪发帖，原话是什么，出价多少，附帖子链接。
- 网站上：「公开说愿意花钱找人的，我只见到两位。」

只有一个人的事，数字写个大概（「两周卖出几十份」），原话换个说法，免得一搜就搜到本人。BizLode 标着「推测」的，网站上写「我猜」或「推测」；标着「仅摘要」的，没打开过原文，不写。用户自己所在的地方、工作单位、联系计划和草稿也留在 BizLode。

## 检查和发布

1. `node .agents/skills/opportunity-mining/scripts/opportunity.mjs check`。返回 3 表示网站比 BizLode 旧，照它列的差异补；返回 4 照提示改；返回 1 先按 SKILL.md 第 1 步补齐。新来源要改 `scripts/lib/public.mjs` 里的白名单，连同来源类型：整站都是官方或卖家自己内容的才写 `any`，有用户投稿的只写核对过的那一页。双线发展、两份视频蓝图、人生决定这三页的来源写在 `src/data/` 的 TS 里，一条写一行，也按这份白名单查。命中的是别人没提交的文件，就告诉用户，不要替别人改。
2. 新认识的人，先把真名、网名、公司加进 BizLode 的 `private/site-blocklist.txt`，再跑一次。
3. `npx vitest run src/pages/Opportunities.test.tsx src/pages/LifeLab.test.tsx`，再在浏览器里看一眼页面。
4. 提交说明也是公开的，同样不写人和地点。提交以后、推送以前，跑 `check --push`：它核对的是已提交的那一份，工作区和暂存区改对了都不算数。两种 `check` 都会查没推送的每个提交、文件名和提交说明。说「提交 …… 里有」的，后来删掉也没用，历史会一起公开，要把那个提交改掉再推。
5. 推送和核对上线，按仓库 `AGENTS.md`「发布」。

脚本只认得出写在表里的词和固定格式。发布前自己从头读一遍改动，问一句：发帖的那个人看到这页，会不会认出是自己。
