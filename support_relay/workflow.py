from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POLICY_VERSION = "2026.12"


@dataclass(frozen=True)
class Ticket:
    id: str
    company: str
    subject: str
    body: str
    plan: str
    channel: str
    waiting_minutes: int

    def __post_init__(self) -> None:
        if type(self.waiting_minutes) is not int or self.waiting_minutes < 0:
            raise ValueError("Waiting time must be a nonnegative number of minutes.")


@dataclass(frozen=True)
class Policy:
    id: str
    team: str
    title: str
    summary: str
    reply: str
    signals: tuple[str, ...]
    review_reason: str = ""


POLICIES = (
    Policy(
        "AC-04", "Account", "Owner recovery & privileged access",
        "Verify the requester and an existing owner before recovery or an ownership transfer.",
        "We can help recover access. Please confirm the workspace name. An account specialist "
        "will verify authorization and explain the available recovery options.",
        ("sso", "locked out", "workspace owner", "transfer ownership", "owner access"),
        "An account specialist must verify authorization.",
    ),
    Policy(
        "BL-07", "Billing", "Duplicate charges & refunds",
        "Billing verifies two distinct settled charges before approving a refund.",
        "We can check whether both charges settled. Please share the two invoice or receipt "
        "references. Our billing team will review them and confirm the next step.",
        ("duplicate charge", "charged twice", "refund", "same amount appears twice"),
        "A billing specialist must verify the charge before making a refund commitment.",
    ),
    Policy(
        "PR-12", "Product", "Incident intake",
        "Escalate workspace-wide outages and collect the feature, symptom, and timing for incident triage.",
        "Thanks for reporting this. We've prepared the details for incident triage. An operator "
        "will confirm the impact and follow up with a status update.",
        ("all users are blocked", "service unavailable", "workspace-wide outage", "every member"),
        "An on-call operator must confirm incident severity and any customer updates.",
    ),
    Policy(
        "PR-06", "Product", "Integration troubleshooting",
        "Ask for a timestamp and event reference, then compare delivery history with service health.",
        "Please share an affected event ID and the approximate time of the delay. We can compare "
        "the delivery history with the integration health record.",
        ("webhook", "delivery delay", "csv export", "integration"),
    ),
    Policy(
        "BL-02", "Billing", "Invoices & seat estimates",
        "Billing admins can find invoices and review seat estimates under Workspace settings → Billing.",
        "A billing admin can open Workspace settings → Billing to download invoices and preview "
        "seat charges.",
        ("invoice", "seat", "renewal", "billing"),
    ),
)
CLARIFICATION = Policy(
    "TR-01", "Triage", "Clarify the request",
    "Confirm what changed, where it happened, and the user's intended outcome before routing.",
    "Could you share which page or action changed and what you expected to happen? That will help us "
    "get your request to the right team.",
    (),
    "There is insufficient evidence for a confident specialist handoff.",
)


@dataclass(frozen=True)
class Case:
    ticket: Ticket
    policy: Policy
    priority: str
    sla_minutes: int
    sla_status: str
    signal: str

    @property
    def review_required(self) -> bool:
        return bool(self.policy.review_reason)

    def export(self) -> dict:
        return {
            "ticket": asdict(self.ticket),
            "specialist": self.policy.team,
            "priority": self.priority,
            "sla_minutes": self.sla_minutes,
            "sla_status": self.sla_status,
            "review_required": self.review_required,
            "review_reason": self.policy.review_reason,
            "reply": self.policy.reply,
            "evidence": {
                "id": self.policy.id,
                "title": self.policy.title,
                "summary": self.policy.summary,
                "version": POLICY_VERSION,
            },
            "trace": [
                {"step": "Triage", "detail": self.signal},
                {"step": self.policy.team + " review", "detail": f"Retrieved {self.policy.id} · {self.policy.title}"},
                {
                    "step": "Approval gate",
                    "detail": self.policy.review_reason or "Draft is ready for operator review.",
                },
            ],
        }


def triage(ticket: Ticket) -> Case:
    searchable = f"{ticket.subject} {ticket.body}".casefold()
    match = next(
        ((policy, term) for policy in POLICIES for term in policy.signals if term in searchable),
        (CLARIFICATION, ""),
    )
    policy, term = match
    signal = f"Matched “{term}” → {policy.team}." if term else "No reliable specialist signal → clarification."
    priority = "P1" if policy.id == "PR-12" else ("P2" if ticket.plan == "Scale" else "P3")
    sla_minutes = {"P1": 30, "P2": 90, "P3": 240}[priority]
    wait_ratio = ticket.waiting_minutes / sla_minutes
    sla_status = "breached" if wait_ratio >= 1 else ("at risk" if wait_ratio >= 0.75 else "on track")
    return Case(ticket, policy, priority, sla_minutes, sla_status, signal)


def load_tickets(path: Path = ROOT / "examples" / "tickets.json") -> list[Ticket]:
    return [Ticket(**item) for item in json.loads(path.read_text(encoding="utf-8"))]


def snapshot(tickets: list[Ticket]) -> dict:
    cases = [triage(ticket).export() for ticket in tickets]
    return {"cases": cases, "policy_version": POLICY_VERSION}
