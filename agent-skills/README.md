# 通用技能归档

在 BusinessWeb 工作时，优先看 [HA 命令手册](../docs/skills/README.md)和[项目技能索引](../.agents/skills/README.md)。这里按用途列出可查阅的通用技能，保留原有目录，按需选用。网站下载包与本机分发见[维护说明](../docs/ai-skills.md)。

- **共用项目源文件**。设计原则、项目目标和实证研究通过相对链接指向项目版。单独迁移这三项时使用[三件套 ZIP](../public/ai-skills/elemental-agent-skills.zip)，可带齐模板和校验器。
- **同名版本**。`code-review`、`grill-me`、`implement`、`retro` 的归档版和项目版内容有差异。`to-spec`、`to-tickets` 也有历史副本。请按需要选择，避免整目录覆盖项目或全局技能。
- **来源**。[原始安装记录](.skill-lock.json)只覆盖由 Skills CLI 安装的归档。项目维护的三件套和任务深挖由仓库管理。

## 项目决策和需求澄清

| 任务 | 技能 |
| --- | --- |
| 明确取舍与目标 | [design-principles](../.agents/skills/design-principles/SKILL.md) · [project-goals](../.agents/skills/project-goals/SKILL.md) · [empirical-research](../.agents/skills/empirical-research/SKILL.md) |
| 打磨任务 | [deepen-task](skills/deepen-task/SKILL.md) · [grill-me](skills/grill-me/SKILL.md) · [grill-with-docs](skills/grill-with-docs/SKILL.md) · [grilling](skills/grilling/SKILL.md) · [ask-matt](skills/ask-matt/SKILL.md) · [research](skills/research/SKILL.md) |
| 梳理范围 | [to-spec](skills/to-spec/SKILL.md) · [to-tickets](skills/to-tickets/SKILL.md) · [domain-modeling](skills/domain-modeling/SKILL.md) · [ubiquitous-language](skills/ubiquitous-language/SKILL.md) · [design-an-interface](skills/design-an-interface/SKILL.md) · [prototype](skills/prototype/SKILL.md) · [wayfinder](skills/wayfinder/SKILL.md) |

## 开发、测试与交付

| 任务 | 技能 |
| --- | --- |
| 代码设计 | [codebase-design](skills/codebase-design/SKILL.md) · [improve-codebase-architecture](skills/improve-codebase-architecture/SKILL.md) · [request-refactor-plan](skills/request-refactor-plan/SKILL.md) · [setup-ts-deep-modules](skills/setup-ts-deep-modules/SKILL.md) · [migrate-to-shoehorn](skills/migrate-to-shoehorn/SKILL.md) |
| 实现与排错 | [implement](skills/implement/SKILL.md) · [tdd](skills/tdd/SKILL.md) · [diagnosing-bugs](skills/diagnosing-bugs/SKILL.md) · [triage](skills/triage/SKILL.md) · [loop-me](skills/loop-me/SKILL.md) · [qa](skills/qa/SKILL.md) · [test-scenarios](skills/test-scenarios/SKILL.md) · [dummy-dataset](skills/dummy-dataset/SKILL.md) |
| 审查与上线 | [code-review](skills/code-review/SKILL.md) · [intended-vs-implemented](skills/intended-vs-implemented/SKILL.md) · [shipping-artifacts](skills/shipping-artifacts/SKILL.md) · [resolving-merge-conflicts](skills/resolving-merge-conflicts/SKILL.md) · [setup-pre-commit](skills/setup-pre-commit/SKILL.md) · [git-guardrails-claude-code](skills/git-guardrails-claude-code/SKILL.md) · [retro](skills/retro/SKILL.md) |
| 前端体验 | [frontend-design](skills/frontend-design/SKILL.md) · [web-design-guidelines](skills/web-design-guidelines/SKILL.md) · [accessibility](skills/accessibility/SKILL.md) |

## 用户研究与产品发现

| 任务 | 技能 |
| --- | --- |
| 界定问题 | [problem-framing-canvas](skills/problem-framing-canvas/SKILL.md) · [problem-statement](skills/problem-statement/SKILL.md) · [discovery-process](skills/discovery-process/SKILL.md) · [jobs-to-be-done](skills/jobs-to-be-done/SKILL.md) · [lean-ux-canvas](skills/lean-ux-canvas/SKILL.md) |
| 访谈与反馈 | [discovery-interview-prep](skills/discovery-interview-prep/SKILL.md) · [interview-script](skills/interview-script/SKILL.md) · [summarize-interview](skills/summarize-interview/SKILL.md) · [voice-of-customer-miner](skills/voice-of-customer-miner/SKILL.md) · [analyze-feature-requests](skills/analyze-feature-requests/SKILL.md) · [sentiment-analysis](skills/sentiment-analysis/SKILL.md) |
| 画像与旅程 | [proto-persona](skills/proto-persona/SKILL.md) · [user-personas](skills/user-personas/SKILL.md) · [user-segmentation](skills/user-segmentation/SKILL.md) · [customer-journey-map](skills/customer-journey-map/SKILL.md) · [customer-journey-mapping-workshop](skills/customer-journey-mapping-workshop/SKILL.md) · [storyboard](skills/storyboard/SKILL.md) |
| 创意与假设 | [brainstorm-ideas-new](skills/brainstorm-ideas-new/SKILL.md) · [brainstorm-ideas-existing](skills/brainstorm-ideas-existing/SKILL.md) · [identify-assumptions-new](skills/identify-assumptions-new/SKILL.md) · [identify-assumptions-existing](skills/identify-assumptions-existing/SKILL.md) · [prioritize-assumptions](skills/prioritize-assumptions/SKILL.md) · [opportunity-solution-tree](skills/opportunity-solution-tree/SKILL.md) |
| 设计实验 | [brainstorm-experiments-new](skills/brainstorm-experiments-new/SKILL.md) · [brainstorm-experiments-existing](skills/brainstorm-experiments-existing/SKILL.md) · [derisk-measurement-advisor](skills/derisk-measurement-advisor/SKILL.md) · [pol-probe](skills/pol-probe/SKILL.md) · [pol-probe-advisor](skills/pol-probe-advisor/SKILL.md) |

## 市场与竞争研究

| 任务 | 技能 |
| --- | --- |
| 市场容量 | [market-landscape-scan](skills/market-landscape-scan/SKILL.md) · [market-segments](skills/market-segments/SKILL.md) · [market-sizing](skills/market-sizing/SKILL.md) · [tam-sam-som-calculator](skills/tam-sam-som-calculator/SKILL.md) |
| 公司与竞品 | [company-intel](skills/company-intel/SKILL.md) · [company-research](skills/company-research/SKILL.md) · [competitor-analysis](skills/competitor-analysis/SKILL.md) · [competitive-analysis-process](skills/competitive-analysis-process/SKILL.md) · [competitive-research-snapshot](skills/competitive-research-snapshot/SKILL.md) · [competitive-intel-watch](skills/competitive-intel-watch/SKILL.md) |
| 证据与情报 | [autonomous-investigation](skills/autonomous-investigation/SKILL.md) · [intel-discipline-advisor](skills/intel-discipline-advisor/SKILL.md) · [intelligence-collection-disciplines](skills/intelligence-collection-disciplines/SKILL.md) |
| 战略环境 | [pestel-analysis](skills/pestel-analysis/SKILL.md) · [pestel-delta-monitor](skills/pestel-delta-monitor/SKILL.md) · [pestle-analysis](skills/pestle-analysis/SKILL.md) · [porters-five-forces](skills/porters-five-forces/SKILL.md) · [swot-analysis](skills/swot-analysis/SKILL.md) · [ansoff-matrix](skills/ansoff-matrix/SKILL.md) |

## 战略、增长与经营

| 任务 | 技能 |
| --- | --- |
| 产品方向 | [product-vision](skills/product-vision/SKILL.md) · [product-strategy](skills/product-strategy/SKILL.md) · [product-strategy-session](skills/product-strategy-session/SKILL.md) · [strategy-red-team](skills/strategy-red-team/SKILL.md) · [lean-canvas](skills/lean-canvas/SKILL.md) · [startup-canvas](skills/startup-canvas/SKILL.md) · [business-model](skills/business-model/SKILL.md) |
| 价值与定位 | [value-proposition](skills/value-proposition/SKILL.md) · [value-prop-statements](skills/value-prop-statements/SKILL.md) · [positioning-statement](skills/positioning-statement/SKILL.md) · [positioning-ideas](skills/positioning-ideas/SKILL.md) · [positioning-workshop](skills/positioning-workshop/SKILL.md) · [product-name](skills/product-name/SKILL.md) |
| 上市与获客 | [gtm-strategy](skills/gtm-strategy/SKILL.md) · [gtm-motions](skills/gtm-motions/SKILL.md) · [beachhead-segment](skills/beachhead-segment/SKILL.md) · [ideal-customer-profile](skills/ideal-customer-profile/SKILL.md) · [acquisition-channel-advisor](skills/acquisition-channel-advisor/SKILL.md) · [organic-growth-advisor](skills/organic-growth-advisor/SKILL.md) · [marketing-ideas](skills/marketing-ideas/SKILL.md) · [growth-loops](skills/growth-loops/SKILL.md) |
| 销售支持 | [battle-card-builder](skills/battle-card-builder/SKILL.md) · [competitive-battlecard](skills/competitive-battlecard/SKILL.md) · [press-release](skills/press-release/SKILL.md) |
| 定价与变现 | [pricing-strategy](skills/pricing-strategy/SKILL.md) · [pricing-packaging-tracker](skills/pricing-packaging-tracker/SKILL.md) · [monetization-strategy](skills/monetization-strategy/SKILL.md) · [finance-based-pricing-advisor](skills/finance-based-pricing-advisor/SKILL.md) · [feature-investment-advisor](skills/feature-investment-advisor/SKILL.md) |
| 经营诊断 | [business-health-diagnostic](skills/business-health-diagnostic/SKILL.md) · [saas-economics-efficiency-metrics](skills/saas-economics-efficiency-metrics/SKILL.md) · [saas-revenue-growth-metrics](skills/saas-revenue-growth-metrics/SKILL.md) · [finance-metrics-quickref](skills/finance-metrics-quickref/SKILL.md) |
| 数据分析 | [metrics-dashboard](skills/metrics-dashboard/SKILL.md) · [north-star-metric](skills/north-star-metric/SKILL.md) · [sql-queries](skills/sql-queries/SKILL.md) · [cohort-analysis](skills/cohort-analysis/SKILL.md) · [ab-test-analysis](skills/ab-test-analysis/SKILL.md) |

## 需求管理与团队协作

| 任务 | 技能 |
| --- | --- |
| 目标与路线图 | [brainstorm-okrs](skills/brainstorm-okrs/SKILL.md) · [roadmap-planning](skills/roadmap-planning/SKILL.md) · [outcome-roadmap](skills/outcome-roadmap/SKILL.md) · [pre-mortem](skills/pre-mortem/SKILL.md) · [prioritization-advisor](skills/prioritization-advisor/SKILL.md) · [prioritization-frameworks](skills/prioritization-frameworks/SKILL.md) · [prioritize-features](skills/prioritize-features/SKILL.md) · [incoming-request-advisor](skills/incoming-request-advisor/SKILL.md) |
| 需求与拆解 | [create-prd](skills/create-prd/SKILL.md) · [prd-development](skills/prd-development/SKILL.md) · [epic-hypothesis](skills/epic-hypothesis/SKILL.md) · [epic-breakdown-advisor](skills/epic-breakdown-advisor/SKILL.md) · [job-stories](skills/job-stories/SKILL.md) · [user-stories](skills/user-stories/SKILL.md) · [user-story](skills/user-story/SKILL.md) · [user-story-splitting](skills/user-story-splitting/SKILL.md) |
| 计划与发布 | [user-story-mapping](skills/user-story-mapping/SKILL.md) · [user-story-mapping-workshop](skills/user-story-mapping-workshop/SKILL.md) · [sprint-plan](skills/sprint-plan/SKILL.md) · [release-notes](skills/release-notes/SKILL.md) · [wwas](skills/wwas/SKILL.md) · [recommendation-canvas](skills/recommendation-canvas/SKILL.md) |
| 沟通与会议 | [stakeholder-engagement-advisor](skills/stakeholder-engagement-advisor/SKILL.md) · [stakeholder-identification](skills/stakeholder-identification/SKILL.md) · [stakeholder-map](skills/stakeholder-map/SKILL.md) · [stakeholder-mapping](skills/stakeholder-mapping/SKILL.md) · [workshop-facilitation](skills/workshop-facilitation/SKILL.md) · [summarize-meeting](skills/summarize-meeting/SKILL.md) |
| 生命周期 | [lifecycle-play-advisor](skills/lifecycle-play-advisor/SKILL.md) · [product-lifecycle-plays](skills/product-lifecycle-plays/SKILL.md) · [eol-process](skills/eol-process/SKILL.md) · [eol-readiness-advisor](skills/eol-readiness-advisor/SKILL.md) · [eol-checklist](skills/eol-checklist/SKILL.md) · [eol-stakeholder-sequence](skills/eol-stakeholder-sequence/SKILL.md) · [eol-internal-enablement](skills/eol-internal-enablement/SKILL.md) · [eol-message](skills/eol-message/SKILL.md) |
| 职业与管理 | [review-resume](skills/review-resume/SKILL.md) · [product-sense-interview-answer](skills/product-sense-interview-answer/SKILL.md) · [executive-onboarding-playbook](skills/executive-onboarding-playbook/SKILL.md) · [director-readiness-advisor](skills/director-readiness-advisor/SKILL.md) · [vp-cpo-readiness-advisor](skills/vp-cpo-readiness-advisor/SKILL.md) · [altitude-horizon-framework](skills/altitude-horizon-framework/SKILL.md) |
| 协议与隐私 | [draft-nda](skills/draft-nda/SKILL.md) · [privacy-policy](skills/privacy-policy/SKILL.md) |

## 写作、教学与视频

| 任务 | 技能 |
| --- | --- |
| 构思与表达 | [writing-beats](skills/writing-beats/SKILL.md) · [writing-fragments](skills/writing-fragments/SKILL.md) · [writing-shape](skills/writing-shape/SKILL.md) · [copywriting](skills/copywriting/SKILL.md) |
| 润色与校对 | [edit-article](skills/edit-article/SKILL.md) · [grammar-check](skills/grammar-check/SKILL.md) · [humanizer](skills/humanizer/SKILL.md) |
| 知识与教学 | [obsidian-vault](skills/obsidian-vault/SKILL.md) · [teach](skills/teach/SKILL.md) · [scaffold-exercises](skills/scaffold-exercises/SKILL.md) |
| 视频制作 | [hyperframes](skills/hyperframes/SKILL.md) · [hyperframes-creative](skills/hyperframes-creative/SKILL.md) · [hyperframes-animation](skills/hyperframes-animation/SKILL.md) · [hyperframes-keyframes](skills/hyperframes-keyframes/SKILL.md) · [media-use](skills/media-use/SKILL.md) |
| 运行与组件 | [hyperframes-core](skills/hyperframes-core/SKILL.md) · [hyperframes-cli](skills/hyperframes-cli/SKILL.md) · [hyperframes-registry](skills/hyperframes-registry/SKILL.md) |

## AI 工具与技能维护

| 任务 | 技能 |
| --- | --- |
| 助手协作 | [agent-orchestration-advisor](skills/agent-orchestration-advisor/SKILL.md) · [context-engineering-advisor](skills/context-engineering-advisor/SKILL.md) · [ai-shaped-readiness-advisor](skills/ai-shaped-readiness-advisor/SKILL.md) · [claude-handoff](skills/claude-handoff/SKILL.md) · [handoff](skills/handoff/SKILL.md) |
| Orca 工具 | [orca-cli](skills/orca-cli/SKILL.md) · [computer-use](skills/computer-use/SKILL.md) · [orchestration](skills/orchestration/SKILL.md) |
| 命令行向导 | [wizard](skills/wizard/SKILL.md) |
| 发现与安装 | [find-skills](skills/find-skills/SKILL.md) · [setup-matt-pocock-skills](skills/setup-matt-pocock-skills/SKILL.md) |
| 编写技能 | [pm-skill-creator](skills/pm-skill-creator/SKILL.md) · [skill-authoring-workflow](skills/skill-authoring-workflow/SKILL.md) · [writing-great-skills](skills/writing-great-skills/SKILL.md) |
