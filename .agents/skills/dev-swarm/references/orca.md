# Orca 运行协议

此文件只记录 Dev Swarm 的额外约束和原生能力使用边界，不替代安装版本自带文档。

## CLI 与版本

- 若有 `ORCA_CLI_COMMAND`，使用该可执行路径；开发 checkout 且有 `ORCA_DEV_REPO_ROOT` 时按 Orca 指南选择 `orca-dev`；Linux 非 Orca 会话使用 `orca-ide` 而非 GNOME 屏幕阅读器 `orca`；macOS 等其他场景使用 `orca`。选定后始终一致。失败报告错误，不切换到其他构建。
- 在首次发送消息、开 Worker 或修改状态之前加载该二进制的 `skills get orchestration` 文档；需要终端、handoff、工作区操作再加载 `skills get orca-cli`。按原生文档条件加载版本匹配的 `references/coordinator-loop.md`、`references/messaging-and-gates.md`、`references/placement-and-remote.md`、`references/parallel-start.md`、`references/recovery-and-cleanup.md` 等。若版本不支持 reference 参数，按原生 discovery stub 的方式读取 `--full`。未覆盖的具体命令先看 `--help`；不能自行猜测参数或使用其他二进制。
- 安装脚本/Skill 不会开启 Orca、启动模型、修改项目配置或替代用户的 dev-team。

## Run 生命周期

在所选 Orca 环境创建 Run，按任务注册 Task，保存原生 Run / Task / Dispatch ID 到 `WORKERS.md`；归属、分支、修改范围、peer 授权、最新 context 版本也写在这里。记录是恢复索引，不手改 Orca 状态。后续按确切 ID 调用原生操作，不能扫描无关的 Run、会话或终端。用户指定其他主机/项目时先按 placement 规则选定主机。

任务 DAG 只表达真实依赖。独立任务分组启动，通常不超过 4 个活跃 worker。调用 `worker-start` 时给自包含 spec；如需多行使用 Orca 指南支持的 `--spec-file`。模板见 [协作协议](peer.md)。派发后记下回执；`next`、失败阶段和恢复动作以真实回执为准。当前原生版本采用事件驱动唤醒：派工之后结束当前轮次，收到完整消息或明确的 check 指示后再处理。**不要将旧 Dev-Team 中的主动 check/poll 循环直接复制到这套模式。** 如果以后版本执行机制不同，以当前指南为准。

原生消息示例（可执行名写作 `orca` 仅供 macOS 示例，按已解析路径替换；实际支持看本机帮助）：

```text
orca orchestration send --to dispatch:<已授权且活跃的ID> --type question --subject '<具体技术问题>' --body-file <问题文件>
orca orchestration reply --id <消息ID> --body-file <回答文件>
```

`ask` 的原生语义是询问 coordinator，不将它误用为 peer 定址。`send` 允许的地址和消息类型不等于所有身份都被允许向该地址发信，也不保证唤醒；首次真实通信按照 peer 协议验证，不支持就走 manager relay。不要使用 status 期待唤醒对方；不要使用 handoff 让 peer 接手全局产品或未经授权的新任务。若确需任务所有权真正转交，manager 用原生生命周期管理，不能仅以消息替代 Task/Dispatch 归属。发送失败按 CLI 回执处理，不能擅自重复消息或新建 ID。

Worker 的 `worker_done succeeded` 表示执行阶段成功完成报告，可能仍报告发现的错误、失败测试或未通过检查；是否通过验收由 manager 决定。使用原生恢复/回收机制、检查 exact Dispatch 和 liveness；没有退出证据不得另起重复写入者，不能绕过断路器。用户保留或未知归属的终端不关闭。
