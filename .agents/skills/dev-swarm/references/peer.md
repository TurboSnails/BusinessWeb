# 受控 Peer 协作协议

## 派工卡：每位 worker 必须收到的最小上下文

```text
Run / Task / Dispatch: <原生 ID；Dispatch 在启动后由 manager 补充>
Context: <snapshot path + manifest context_id>（如果不同 checkout/主机，确认副本可读）
Original goal and acceptance: <原始用户要求、涉及本任务的验收；不能只给 agent 转述>
Task: <输出、修改范围、非目标、约束、验证方式>
Owner: <本任务的编辑范围；共享文件由明确的单一 owner 修改>
Authorized peers: <同 Run 的 exact Dispatch、角色、允许协商的具体边界；未授权为空>
Escalate: <需 manager 决定的契约变化、阻塞、需求变化、权限/风险>
Report: <实际 diff/文件、测试命令和结果、对应 context、局部决定、未验证项>
```

如果 worker 自始至终只需要独立执行，省略 peer 阶段。manager 可先启动独立工作，再使用原生 `send` 告知实际 peer Dispatch（不要伪造 ID）。

## 消息内容

每条影响协作的消息写清：任务 ID、当前 `context_id`、问题或证据、范围内可选方案、需要对方的具体响应以及是否影响共享契约。不传递无关聊天历史、凭据或项目外数据。不另外建立消息服务器，不使用终端 keystroke/日志读取绕过 Orca 消息权限。

例：后端 worker 已确认旧客户端依赖 `status` 字段，向授权前端 peer 提议兼容解析并附上契约文件位置；前端提供实际调用方与验证结果。如果字段语义本身需要调整，双方把证据和方案交 manager，不自行改权威契约。局部实现决定可以自主完成，但影响后续 worker 的决定要汇报。

## 首次通信验证与安全降级

1. manager 明确授权两个已存在并属于同一 Run 的 active Dispatch；确保它们有真实业务理由和同一快照（如联调时的接口问题）。在已授权 worker 内依当前 Orca guide/help 使用 exact dispatch 的定址消息；不在安装阶段开额外运行去做 ping 测试。
2. 记录发送结果和实际接收反馈，两者齐全才可标记 verified。如果发送成功但接收/唤醒未证实，状态仍为 unknown，而不是 false。只按原生 wake/check 指令等待，不用自行轮询；不无限等待 peer。worker 将等待或阻塞报告给 manager。
3. 若 CLI 明确拒绝、版本不支持所需身份/消息类型、peer 已结算，或者业务进展不能依赖未验证的通道，manager 改用 worker 向 coordinator 的原生 `ask` 与 coordinator `send`/`reply` 转发。保留内容 ID、context ID 和消息结果，防止迟到消息导致重复处理。发送失败依原生回执处理，不擅自用新 ID 重发。
4. 任何 worker 看到旧 context 对当前本任务有实质影响，暂停受影响的修改并告知 manager；manager 说明差异并提供可读新快照。未确认已暂停时不得将它的写范围转交给第二个活跃 worker。

## 结束与防空转

横向协商默认只做与任务有关的实质请求、响应（建议最多两轮仍有争议就交 manager）。收到可用答案就继续，不发送无内容的 ACK；不要相互创建任务、不断互问同一问题、增加新 agent 或无限回合。manager 负责释放资源、确认真正的收敛。授权外决定、需改共享契约/需求、存在安全或跨权限风险、并行改动冲突、无法恢复或验证，都交 manager；必要时 manager 问用户。
