# Support Relay

A support operations workspace that grounds agent drafts in policy and records operator decisions against a specific draft revision.

**[Open the interactive demo](https://aaadam-983.github.io/support-relay/sandbox.html)** · [Architecture](#architecture) · [Run locally](#run-locally)

![Support Relay queue, evidence, and revision history](assets/preview.png)

## Product problem

A support lead needs to see which tickets are at risk, verify the policy behind a proposed reply, and know exactly what another reviewer approved. A draft can change while a reviewer is looking at it. The workflow treats that race as a correctness problem.

| Decision | Evidence and action |
| --- | --- |
| Which ticket should go first? | P1, P2, and P3 have 30-, 90-, and 240-minute first-response targets. Risk begins at 75% of the target. |
| Who should handle the request? | Policy routes select Billing, Account, Product, or Triage. Refunds, access recovery, incidents, and uncertain requests require review. |
| Which version is approved? | Every review identifies the draft revision and fingerprint. A replacement draft starts a new review. |

An operating pilot can measure routing accuracy, grounded citation rate, draft return rate, and first-response SLA attainment. The public workspace uses eight synthetic tickets.

## Architecture

```mermaid
flowchart LR
  T[Ticket] --> P[Policy and SLA routing]
  P --> R[OpenAI triage agent]
  R -->|Permitted handoff| S[Specialist agent]
  S --> E[Read-only evidence tool]
  E --> V[Validate citation]
  V --> L[SQLite review ledger]
  O[Operator] -->|Expected revision and operation ID| L
  L --> H[Review history]
```

- **Bounded agent execution.** Policy constrains the permitted handoff and specialist tool. The final draft must cite the evidence returned by the tool.
- **Concurrency control.** Each write checks the expected revision inside a SQLite transaction. Two operators submitting against the same revision produce one accepted write and one HTTP 409.
- **Idempotency.** An identical operation ID returns its accepted revision and the current state. Reusing an ID with a different command returns a conflict. Retrying a saved model draft can return its stored result.
- **Audit history.** The ledger stores the decision, timestamp, draft revision, and draft fingerprint. When a replacement arrives, the prior approval remains in history and the new draft becomes pending. A delayed model response also has to pass the revision check before saving.

The online demo records review history in the browser. The local API persists it in SQLite. The app generates drafts for human review.

## Run locally

Python 3.11 or later.

```bash
python -m pip install -r requirements.txt
python -m uvicorn support_relay.server:app --host 127.0.0.1 --port 8080
```

Open the [workspace](http://127.0.0.1:8080/sandbox.html) or the [API reference](http://127.0.0.1:8080/api/docs). Set `SUPPORT_RELAY_DATABASE` to choose a SQLite path. The default is `var/reviews.sqlite3`.

| Endpoint | Purpose |
| --- | --- |
| GET /api/queue | Policy-routed tickets and current review state |
| POST /api/triage | Run policy routing on supplied ticket text |
| GET /api/tickets/{id}/review | Current draft, decision, and recent events |
| POST /api/tickets/{id}/review | Approve, return, or reopen using a request ID and expected revision |
| POST /api/tickets/{id}/draft | Generate a policy-grounded draft for a synthetic ticket |

Install `requirements-live.txt` and set `OPENAI_API_KEY` and `OPENAI_MODEL` in the server environment. The workspace then offers **Request OpenAI draft**. The server sends the selected synthetic ticket and the matching policy to the model.

```bash
python -m support_relay live --ticket SR-104
python -m support_relay export
python -m unittest discover -s tests -v
```

The suite covers SDK handoff and tool execution with a scripted model, policy-citation enforcement, stale writes, duplicate commands, draft replacement, and competing SQLite transactions.

## Credits

The handoff integration adapts an OpenAI Agents SDK example. Upstream revision and copyright details are in [Third-party notices](THIRD_PARTY.md) and [LICENSE](LICENSE).
