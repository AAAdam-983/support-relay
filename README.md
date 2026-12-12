# Support Relay

客服团队的 Agent 工单工作台。它把「模型写一封回复」扩展成工单分流、政策取证、SLA 排队和人工审核的流程。

**[在线试玩](https://aaadam-983.github.io/support-relay/)** · [上游与许可证](THIRD_PARTY.md)

![Support Relay 的工单队列、SLA 指标和规则证据](assets/preview.png)

## 产品与运营

- **用户与任务**。面向 B2B SaaS 客服班组长。打开队列后能优先找到超时、高风险或需要审核的工单，查看依据后再安排回复。
- **路由与审核**。工单进入 Billing、Account、Product 或 Triage。退款、所有权变更、工作区事故和意图不明确的工单进入人工审核。
- **SLA 口径**。P1 为 30 分钟，P2 为 90 分钟，P3 为 240 分钟。用时达到预算的 75% 后进入风险队列，达到 100% 后标记超时。
- **运营评估**。样例覆盖重复扣款、SSO 锁定、事故、发票等场景。上线试点可以记录路由准确率、政策引用正确率、人工退回率和首响 SLA 达成率。

## Agent 工作流

```mermaid
flowchart LR
  T[Ticket] --> P[Policy routing and SLA]
  P --> R[OpenAI triage Agent]
  R -->|Approved handoff| S[Specialist Agent]
  S --> E[Read-only policy tool]
  S --> V[Validate evidence and draft]
  V --> O[Operator review]
```

在线试玩使用 8 条合成工单。浏览器可以切换队列、查看证据并在本地记录审批。运行 OpenAI 模式时，SDK 完成交接和政策读取，服务端再校验输出引用。应用只生成待审核草稿。

## 运行

Python 3.11+。下列命令从仓库根目录运行。

```bash
python -m pip install -r requirements.txt
python -m uvicorn support_relay.server:app --host 127.0.0.1 --port 8080
```

打开本地 [工作台](http://127.0.0.1:8080/) 或 [OpenAPI 文档](http://127.0.0.1:8080/api/docs)。

| API | 保持明确的职责 |
| --- | --- |
| GET /api/queue | 返回示例队列、路由、证据和 SLA |
| POST /api/triage | 对传入的工单文本执行本地策略分流 |
| POST /api/tickets/{id}/draft | 为合成工单生成规则草稿，或调用 OpenAI 生成草稿 |

安装 `requirements-live.txt`，在运行服务器的环境中设置 `OPENAI_API_KEY` 和 `OPENAI_MODEL`。连接后，工作台会提供 **Request OpenAI draft**。模型模式只发出所选合成工单的文本与匹配到的政策证据，密钥保存在服务端。

```bash
python -m support_relay live --ticket SR-104
python -m support_relay export
python -m unittest discover -s tests -v
```

## 改造范围

保留 OpenAI Agents SDK 客服示例中的 Agent 交接和 typed context，用 B2B SaaS 工单、版本化证据、SLA、审批状态、FastAPI 接口和队列界面重做了完整场景。固定上游版本及署名见 [THIRD_PARTY.md](THIRD_PARTY.md)。

*English summary.* Support Relay is a policy-first support workbench with OpenAI Agents SDK handoffs, a read-only evidence tool, an SLA queue, and operator review.
