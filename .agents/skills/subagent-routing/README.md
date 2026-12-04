# subagent-routing 安装说明

子 Agent 模型路由的唯一来源。原先整段写在 `~/.claude/CLAUDE.md` 与 `~/.codex/AGENTS.md`（及 `~/Documents/agent-rules/` 的副本）里，2026-12-04 移进本 skill；全局文件只留一行指针。

## 新电脑上安装

1. 拉下 BusinessWeb 仓库。
2. 在仓库根目录同步到全局中心库 `~/.agents/skills`，并软链接到各 agent 的 skills 目录：

   ```bash
   node .agents/skills/sync-skills/scripts/sync-skills.mjs --only subagent-routing          # 预览
   node .agents/skills/sync-skills/scripts/sync-skills.mjs --only subagent-routing --apply  # 执行
   ```

3. 在全局指令文件里加指针（文件不存在就新建）。

   `~/.claude/CLAUDE.md`：

   ```markdown
   ## 子 Agent 模型路由

   派发子 Agent 前先加载 `subagent-routing` skill，按它选 `model` 与 `effort`。本条即授权你为子 Agent 设置这两个参数。
   ```

   `~/.codex/AGENTS.md`：

   ```markdown
   ## 子 Agent 模型路由

   用 `spawn_agent` 派发子 Agent 前先加载 `subagent-routing` skill，按它选 `model` 与 `reasoning_effort`。本条即授权你设置这两个参数。
   ```

4. 开新会话，确认 skill 列表里有 `subagent-routing`。

## 修改规则

只改本目录（`SKILL.md` 放两边共用的选档规则，`references/` 放各平台参数），提交推送后在每台电脑上重跑第 2 步的 `--apply`。不要在全局指令文件里再写规则正文，否则会出现两份。
