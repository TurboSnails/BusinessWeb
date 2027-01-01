# AI 技能与 AI 实验室说明

本文收录项目内置的 AI 技能（Skill）与命令行工具的使用、打包和分发方式，以及 AI 实验室里个别页面的维护说明。原先写在仓库 README 里，2026-11-21 移到这里。

从[项目技能目录](../.agents/skills/README.md)按任务查找。另有[通用技能归档](../agent-skills/README.md)，包含历史版本。网站「AI 实验室 › AI Skills 工具库」在 `/ai/ai-skills` 提供精选技能的示例和下载包。

## HA 命令

最简单的用法是直接描述任务。Codex 用 `$ha 这个功能值得做吗，先给我验证方案`，Claude Code 用 `/ha 这个功能值得做吗，先给我验证方案`。只输入 `$ha` 或 `/ha` 查看帮助。也可以直接指定[手册里的 23 个快捷命令](skills/README.md)。

在网站工具库里输入想做的事，例如“两个方案怎么选”“帮我审查代码”。也能按技能名、旧名称或 HA 命令搜索。回车可跳到结果。分类链接仍可分享，例如 `/ai/ai-skills#development-skills` 和 `/ai/ai-skills#ha-commands`。

- 只用一项技能时，在卡片点「示例与安装」，选助手和使用范围。复制的示例调用下载包里的原技能。比如项目目标用 `$project-goals` 或 `/project-goals`。
- 想用短命令时，安装 HA 通用包，再到「HA 命令」复制示例。同一任务可用 `$ha-goals` 或 `/ha-goals`。标有「项目专用」的三条命令只在 BusinessWeb 里用。
- 页顶「安装指南」会选中本页最近点过的 ZIP。切换下载包可查看对应的目录、检查方法和额外要求。助手、使用范围和所选 ZIP 只保留到离开页面。

**维护网站工具库**时，在 [技能目录数据](../src/components/skills/catalogData.tsx) 维护示例正文，省略助手前缀和命令，示例入口与技能名不同时填 `invoke`。在[任务词表](../src/components/skills/taskHints.ts)按原技能名整理同义说法。搜索在浏览器本地完成。修改示例、打包结构或排序前，先看[本轮验收记录与复测命令](elemental/skills-page.md)。

| 任务 | 如何选命令 |
| --- | --- |
| 项目决策 | `ha-principles` 明确取舍，`ha-goals` 定验收标准，`ha-verify` 用小实验验证假设。 |
| 功能开发 | `ha-clarify` 澄清需求 → `ha-spec` 写规范 → `ha-tasks` 拆工单。一个任务用 `ha-code`，整份规范用 `ha-build`。只想审查时直接用 `ha-review`。 |
| 投资研究 | `ha-stock` 分析公司，`ha-value` 独立估值，`ha-trade` 讨论交易风险。旧入口 `stock-research-expert` 和 `tencent-stock-research-team` 继续指向融合版股票分析。 |
| 项目专用 | 在 BusinessWeb 用 `ha-business` 查重和验证商机，用 `ha-strategy` 登记和回测策略，用 `ha-weekly` 写行情周报。研究、数据和发布要求见 [AGENTS.md](../AGENTS.md)。 |

**在其他项目使用**时，下载 [HA 通用包](../public/ai-skills/ha-skills.zip)，把解压后包含 `SKILL.md` 的各个目录并排放入助手的技能目录，保留同名定制，重新打开会话。包内包含总入口、20 个通用命令、原技能和辅助依赖。团队协作还需要 Orca。只想使用原命令时，可继续使用原有安装方式。

**在本机同步**时，在仓库根目录运行以下命令。同步器把通用入口放到 `~/.agents/skills/`，为能识别的已有用户级技能目录建立相对链接。原技能和辅助依赖只补缺失项，已有差异会列出并保留。其他项目无需逐个改文件。

```sh
npm run skills:sync
npm run skills:sync -- --apply
```

预览报告快捷命令有差异时，先对比项目与中心库的对应目录。确认要更新这些入口后可运行 `npm run skills:sync -- --apply --update-commands`，旧入口备份到 `~/.agents/skill-backups/`。其他助手目录中有同名冲突时先停止，避免覆盖。

**单独升级原技能**时，只选要更新的那一项。例如，预览将项目里的 `code-review` 更新到中心库，核对差异后在命令末尾加 `--apply`。工具会先备份旧目录，其他定制保持原样。升级 `grilling`、`tdd` 或 `setup-matt-pocock-skills` 时还要指定 `--from agent-skills/skills`。

```sh
node .agents/skills/sync-skills/scripts/sync-skills.mjs --only code-review --no-link
```

**维护命令**时，编辑[命令清单](../src/data/haSkills.json)的分组、名称、意图和示例。流程本身改原技能，总入口的选择规则改 [ha/SKILL.md](../.agents/skills/ha/SKILL.md) 表格外的文字，个别命令的补充说明改[生成脚本](../scripts/ha-skills.py)。运行 `npm run skills:generate` 更新命令、链接、手册和下载包，再运行 `npm run skills:check`。网站直接读取清单。完整下载包构建命令是 `npm run skills:package`。

## 项目决策三件套

采用 Frank Chu 的 [Elemental Agent Skills](https://github.com/frankchu91/elemental-agent-skills/tree/668772f4c9a71d6e69d2764d34f6a0ced2f09ff5)（MIT）。用 `design-principles` 确认取舍，用 `project-goals` 确定目标与不能退步的指标，再用 `empirical-research` 验证提案。安装只提供技能，原则与目标由项目负责人确认。

**在 BusinessWeb 使用**时，把 `docs/elemental/` 作为这套工具的文档根目录。例如「用 project-goals 对照现有项目，先给我验收指标草案。决策文档和校验都以 docs/elemental/ 为根目录。」工具会把其下 `docs/research/*.md` 和 `research/*.md` 都视为需要 Verdict 的决策笔记。直接对仓库根目录运行会误查已有的量化研究和登记簿。策略研究仍按 [AGENTS.md](../AGENTS.md) 的流程执行。

**换电脑**时，在仓库根目录预览下列操作，核对后加 `--apply`。它会把三套技能复制到 `~/.agents/skills/`，再链接到已识别的用户级目录。新会话中可用 `$design-principles`（Codex）或 `/design-principles`（Claude Code）。

```bash
node .agents/skills/sync-skills/scripts/sync-skills.mjs --only design-principles,project-goals,empirical-research --all-installed
```

**维护和打包**时只编辑 `.agents/skills/` 下面的三套源文件。`.claude/skills/`、`.opencode/skills/`、`.codebuddy/skills/` 和 `agent-skills/skills/` 都通过相对链接读取同一份。升级时按上游 `scripts/install.sh` 的安装布局，把 `tools/elemental.py` 放进每个技能的 `scripts/elemental.py`，并保留各自的模板和 MIT 许可。上游仓库内原有的同名脚本依赖仓库外层目录，无法单独使用。

用 `python3 scripts/package-elemental-skills.py` 生成[完整 ZIP](../public/ai-skills/elemental-agent-skills.zip)。解压后保留三个并列的技能目录，校验器会跨目录查找模板。下面的冒烟测试只写临时目录。

```bash
work=$(mktemp -d)
unzip -q public/ai-skills/elemental-agent-skills.zip -d "$work/skills"
checker="$work/skills/empirical-research/scripts/elemental.py"
python3 "$checker" init "$work/demo"
python3 "$checker" research new "首页要不要缓存" "$work/demo"
```

填好原则、目标和决策笔记后再执行 `python3 "$checker" check "$work/demo"`。未填写的模板会触发校验错误。

## AI 投研 skills

项目以 `stock-analysis` 融合研究方法、股票研究专家、腾讯自选股投研专家团与 Public Markets Investing，位于「AI 工具」第一项。包含商业模式驱动树、核心假设、预测归因、行业周期及证据追溯；回测与组合风险按需启用。交易分析团队保留独立入口；旧两套名称转入融合版。

从 BusinessWeb 目录启动工具。股票分析已安装到以下项目目录：

| 工具 | 股票分析入口 |
| --- | --- |
| Codex / Antigravity CLI | `.agents/skills/stock-analysis/SKILL.md` |
| Claude Code | `.claude/skills/stock-analysis/SKILL.md` |
| OpenCode | `.opencode/skills/stock-analysis/SKILL.md` |
| CodeBuddy Code | `.codebuddy/skills/stock-analysis/SKILL.md` |

执行 `npm run skills:package` 会从 `.agents/skills/` 同步融合版股票分析及旧两套兼容入口到其他三个目录，并更新下载包。旧名称 ZIP 包含同级 `stock-analysis`，解压后可直接读取融合版。重新打开会话后确认 Skill 列表；普通分析一个 agent 即可，多视角不强制多 agent。

| Skill | 用途 | 何时触发 |
|---|---|---|
| **stock-analysis** | 五步流程：商业模式 / 核心假设 / 盈利预测 / 三情景与盈亏比 / 六专家 / 证据与验证；按需回测与组合风险 | 「用股票分析研究 XX」「商业模式」「核心假设」「估值」「财报解读」「圆桌」 |
| **trading-analysis-team** | 12 角色流水线：技术 / 基本面 / 新闻 / 情绪并行采集 → 多空辩论 → 风险三派挑战 → 拍板 BUY/SELL/HOLD | 「X 该不该买」「多空辩论」「风险诊断」 |

每个 skill 内置研究纪律：数据可追溯、缺失标 `[MISSING]`，研究区间与情景价标明条件，结尾声明不构成投资建议。股票分析优先研究约 2:1 及以上的情景盈亏比，同时核实悲观压力、期限与证据；初筛数字不能直接认证。用户要求更新网站时，可将结果同步到 `src/data/companyCore.ts`（手工行）或 `src/data/details/`（深度页）并显示在 `/research-notes`。

## Orca 开发团队 dev_team

项目内置 [dev-team 技能](../.agents/skills/dev-team/SKILL.md)：当前 agent 作为唯一管理入口，通过 Orca 协调 Codex、Claude、Cursor、Kimi、Antigravity 与 OpenCode MiniMax M3。Android、Web 前端、后端分别生成需求、设计与测试流程，全栈按契约组织并行；按场景加载文档，支持额度不足时交接与替补。

在项目对话中输入 `$dev-team <开发目标>`（Claude Code 用 `/dev-team`，Kimi 用 `/skill:dev-team`）。网站「AI 实验室 › AI 工具 / Skill / Agent」与「AI 工具 › 开发协作」提供介绍、提示词、安装说明和下载入口。[操作与迁移说明](../.agents/skills/dev-team/references/operations.md) 包含初始化、路由、真实派工、M3 兼容启动和恢复步骤。可分享 [独立 ZIP 包](../public/ai-skills/dev-team.zip)，解压后在其他项目安装：

```bash
node /path/to/dev-team/scripts/dev-team.mjs init --project /path/to/other-project
```

依赖 Node 20+、支持 orchestration 的 Orca 和至少一个可用执行器；需在 Orca 打开目标项目后派工。当前网站下载包包含 `dev-team/` 与独立 [README 使用说明](../src/content/dev-team-README.md)，介绍自检、项目配置、日常操作与验证范围。网站 `/ai/dev-team` 渲染完整说明，并提供 ZIP 与 Markdown 原文下载；旧原文阅读链接转向网页说明。`pack` 仅输出技能本体，更新网站下载包时需同时保留独立 README；项目运行记录与凭据不随包发布。

## 按需协作组 dev-swarm

[dev-swarm](../.agents/skills/dev-swarm/SKILL.md) 是 dev-team 之外的另一种组织方式：当前会话是唯一 manager，按任务临时生成 2～4 个 Orca worker，允许已授权的 worker 之间直接沟通技术细节（[协作协议](../.agents/skills/dev-swarm/references/peer.md)），需求、授权和最终验收仍由 manager 掌握。普通开发不会自动切换到 swarm，需要明确使用 `/dev-swarm <目标>`（Codex 用 `$dev-swarm`）。`scripts/swarm_state.py` 只在目标项目的 `.dev-swarm/runs/<id>/` 里写运行记录与带哈希的上下文快照，不改 Orca 状态；本仓库已在 `.gitignore` 里忽略 `.dev-swarm/`。

本仓库已放入 `.agents/skills/dev-swarm/`，并在 `.claude/skills/dev-swarm` 软链，在本项目里打开 agent 即可使用。装到本机全局：

```bash
bash .agents/skills/install-dev-swarm.sh
```

安装脚本会把 `dev-swarm/` 复制到 `~/.agents/skills/dev-swarm`，再建软链 `~/.claude/skills/dev-swarm` 和 `~/.codex/skills/dev-swarm`（设置了 `CODEX_HOME` 时用 `$CODEX_HOME/skills`）。不联网，不删除文件；任一目标已存在且内容不同就不做任何改动并退出。

**写入位置校验（本仓库版本新增，原 zip 没有）**：写入之前，脚本先解析 `~/.agents/skills`、`~/.claude/skills`、`${CODEX_HOME:-~/.codex}/skills` 及其各级上级目录的真实路径（跟随已有的软链），把实际会写入的三个位置打印出来。默认这三个位置都必须落在 `$HOME` 下；用户显式设置了 `CODEX_HOME` 时，codex 的软链允许落在 `$CODEX_HOME` 下。只要有一个解析到授权根目录之外（例如 `~/.claude` 是指向别处的软链），脚本就不写任何东西，退出码 3。确认那些位置没问题后，可以加 `--allow-redirect` 重跑，按打印出的位置写入：

```bash
bash .agents/skills/install-dev-swarm.sh --allow-redirect
```

因此本仓库里的 `install-dev-swarm.sh` 与原 zip 不再一致；`dev-swarm/` 下的 `SKILL.md`、`references/`、`scripts/` 仍与 zip 原样一致。校验的测试在 `.agents/skills/test_install_dev_swarm.py`，全部使用临时 HOME，不碰真实的 `~/.agents`、`~/.claude`、`~/.codex`：`python3 -I .agents/skills/test_install_dev_swarm.py`。

也可以用 [sync-skills](#skills-同步工具) 安装：`node .agents/skills/sync-skills/scripts/sync-skills.mjs --only dev-swarm --apply`（先不加 `--apply` 预览）。两者对已有内容的处理不同：

| | `install-dev-swarm.sh` | `sync-skills --only dev-swarm --apply` |
|---|---|---|
| 中心库已有不同版本 | 不覆盖，不改动任何东西，退出 | 覆盖更新，旧版先备份到 `~/.agents/skill-backups/<时间>/` |
| agent 目录里已有不同内容 | 不覆盖，退出 | 只报告冲突；加 `--force` 才备份后替换 |
| 软链分发到哪里 | 只有 `~/.claude/skills`、`~/.codex/skills`（或 `$CODEX_HOME/skills`），目录不存在就创建 | 本机已存在的各 agent 的 skills 目录（Claude、Codex、Cursor、Kimi、OpenCode、Antigravity、CodeBuddy 等） |
| 写入位置校验 | 有（见上） | 没有，按软链实际指向写入 |

装好后开新会话。skill 自测：`python3 -I -m unittest discover -s .agents/skills/dev-swarm/scripts -p 'test_*.py'`。

## 全栈 AI 开发工作流 fullstack-workflow

[fullstack-workflow](../.agents/skills/fullstack-workflow/SKILL.md) 把 OpenSpec（唯一规范来源）、Matt Skills（需求澄清）、Superpowers（TDD、调试、审查、验证）与多 Agent 分工编排成七阶段流程，按快速 / 标准 / 严格三种模式执行，含质量门禁、审批门与五个模板。用法：`/fullstack-workflow <需求>`，skill 先判定模式，每阶段结束等用户确认。参考文档在 `references/`，模板在 `templates/`，包内 [README](../.agents/skills/fullstack-workflow/README.md) 说明三个工具的安装与缺省替代。网站「AI Skills 工具库 › 开发协作」提供说明与 [ZIP 下载](../public/ai-skills/fullstack-workflow.zip)；执行 `python3 scripts/package-fullstack-workflow.py` 可重新打包。

## kf-deeper Skill

[kf-deeper](../.agents/skills/kf-deeper/SKILL.md) 把现有任务改写得更深而不扩大范围：回答专业补足、原始材料、方法与工具、独立验证四问，给出改写提示词后停下等待确认。用法：`$kf-deeper <任务>`。网站「AI Skills 工具库 › 思考与提问」提供说明与 [ZIP 下载](../public/ai-skills/kf-deeper.zip)；执行 `python3 scripts/package-kf-deeper.py` 可重新打包。

## 任务深挖 Skill

[deepen-task](../agent-skills/skills/deepen-task/SKILL.md) 保持原任务范围，从专家补充工作、一手材料、具体方法与工具、独立验证四方面诊断，再重写提示词。用法：`用 deepen-task 深挖这个任务：<原始提示词和约束>`。网站「AI Skills 工具库 › 思考与提问」提供描述、示例与 [ZIP 下载](../public/ai-skills/deepen-task.zip)；解压后将 `deepen-task/` 放入助手的 Skills 目录。执行 `python3 scripts/package-deepen-task.py` 可从仓库源文件重新打包。

## Skills 同步工具

日常同步 [HA 命令](#ha-命令)用 `npm run skills:sync` 预览。需要单独升级原技能或指定目标时，使用 [sync-skills](../.agents/skills/sync-skills/README.md)。它能把选中的目录同步到全局中心库 `~/.agents/skills`，再用软链接分发给各助手。省略 `--only` 时范围包含项目专用技能，建议先指定名称再预览。

## 子 Agent 模型路由 subagent-routing

[subagent-routing](../.agents/skills/subagent-routing/SKILL.md) 是个人全局的子 Agent 选档规则（Claude Code 的 Agent 工具与 Codex 的 `spawn_agent` 共用一套档位，平台参数在 `references/`）。2026-12-04 起是唯一来源，`~/.claude/CLAUDE.md`、`~/.codex/AGENTS.md` 只留一行指针。换电脑时按 [README](../.agents/skills/subagent-routing/README.md) 用 sync-skills `--only subagent-routing --apply` 安装并补上指针。网站「AI Skills 工具库 › 开发协作」提供说明与 [ZIP 下载](../public/ai-skills/subagent-routing.zip)；执行 `python3 scripts/package-subagent-routing.py` 可重新打包。

## AI 实验室：无货源电商实施方案

AI 实验室的 `/ai/dropshipping` 提供一件代发模式说明、30 天试验步骤、交互利润测算和订单记账模板。正文维护在 [src/content/dropshipping-strategy.md](../src/content/dropshipping-strategy.md)，预算与首页摘要维护在 `src/data/aiLab.ts`；平台规则引用官方资料并标注核对日期。页面保持“未开始”，实际经营后再更新实验日志。
