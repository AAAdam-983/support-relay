from __future__ import annotations

import asyncio
import os
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from .review import Draft, InvalidTransition, ReviewConflict, ReviewLedger, ReviewUpdate
from .workflow import POLICY_VERSION, ROOT, Case, Ticket, load_tickets, snapshot, triage

app = FastAPI(title="Support Relay", docs_url="/api/docs", openapi_url="/api/openapi.json")
TICKETS = {item.id: item for item in load_tickets()}


class Intake(BaseModel):
    subject: str = Field(min_length=3, max_length=160)
    body: str = Field(min_length=5, max_length=2400)
    plan: Literal["Team", "Scale"] = "Team"
    waiting_minutes: int = Field(default=0, ge=0, le=10080)


class DraftRequest(BaseModel):
    mode: Literal["demo", "openai"] = "demo"
    request_id: UUID | None = None
    expected_revision: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def check_review_fields(self):
        if (self.request_id is None) != (self.expected_revision is None):
            raise ValueError("Supply both the operation ID and expected revision to save a draft.")
        if self.mode == "demo" and self.request_id is not None:
            raise ValueError("The queue already supplies the initial policy draft.")
        return self


class ReviewRequest(BaseModel):
    action: Literal["approve", "return", "reopen"]
    request_id: UUID
    expected_revision: int = Field(ge=0)
    reason: str = Field(default="", max_length=200)

    @model_validator(mode="after")
    def check_reason(self):
        if self.action == "return" and not self.reason.strip():
            raise ValueError("A returned draft requires a reason.")
        return self


@lru_cache(maxsize=4)
def ledger_for(path: Path) -> ReviewLedger:
    return ReviewLedger(path)


def get_ledger() -> ReviewLedger:
    path = Path(os.environ.get("SUPPORT_RELAY_DATABASE", ROOT / "var" / "reviews.sqlite3")).resolve()
    return ledger_for(path)


Ledger = Annotated[ReviewLedger, Depends(get_ledger)]


def get_case(ticket_id: str) -> Case:
    ticket = TICKETS.get(ticket_id)
    if ticket is None:
        raise HTTPException(status_code=404, detail="Demo ticket not found.")
    return triage(ticket)


def initial_draft(case: Case) -> Draft:
    return Draft(case.policy.reply, case.policy.id, POLICY_VERSION, "demo")


def model_ready() -> bool:
    return bool(os.environ.get("OPENAI_API_KEY") and os.environ.get("OPENAI_MODEL"))


@app.get("/api/status")
def status() -> dict:
    return {"service": "support-relay", "openai_ready": model_ready(), "review_ledger": True}


@app.get("/api/queue")
def queue(store: Ledger) -> dict:
    return {
        **snapshot(list(TICKETS.values())),
        "reviews": {ticket_id: store.snapshot(ticket_id, initial_draft(get_case(ticket_id))) for ticket_id in TICKETS},
    }


@app.post("/api/triage")
def intake(request: Intake) -> dict:
    ticket = Ticket("PREVIEW", "Local preview", request.subject, request.body, request.plan, "API", request.waiting_minutes)
    return triage(ticket).export()


@app.get("/api/tickets/{ticket_id}/review")
def review_state(ticket_id: str, store: Ledger) -> dict:
    return store.snapshot(ticket_id, initial_draft(get_case(ticket_id)))


@app.post("/api/tickets/{ticket_id}/review")
def review(ticket_id: str, request: ReviewRequest, store: Ledger) -> dict:
    seed = initial_draft(get_case(ticket_id))
    change = ReviewUpdate(request.action, str(request.request_id), request.expected_revision, request.reason.strip())
    try:
        return store.apply(ticket_id, seed, change)
    except ReviewConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except InvalidTransition as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/tickets/{ticket_id}/draft")
async def draft(ticket_id: str, request: DraftRequest, store: Ledger) -> dict:
    case = get_case(ticket_id)
    if request.mode == "demo":
        return {
            "mode": "demo", "state": "draft", "review_required": case.review_required,
            "draft": {"body": case.policy.reply, "evidence_id": case.policy.id},
            "trace": case.export()["trace"],
        }
    saved_request = request.request_id is not None and request.expected_revision is not None
    seed = initial_draft(case)
    if saved_request:
        change = ReviewUpdate("replace_draft", str(request.request_id), request.expected_revision)
        try:
            previous = await asyncio.to_thread(store.verify_draft_request, ticket_id, seed, change)
        except ReviewConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        if previous:
            return {
                "mode": "openai", "state": "draft", "review_required": case.review_required,
                "draft": previous["review"]["draft"], **previous,
            }
    if not model_ready():
        raise HTTPException(status_code=503, detail="Configure the server's OpenAI key and model.")
    from .live import draft_with_openai
    try:
        result = await asyncio.wait_for(draft_with_openai(case, os.environ["OPENAI_MODEL"]), timeout=40)
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail="The provider draft timed out.") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="The provider could not produce an approved draft.") from exc
    if not saved_request:
        return result
    generated = Draft(
        result["draft"]["body"], result["draft"]["evidence_id"], POLICY_VERSION, "openai",
    )
    change = ReviewUpdate("replace_draft", str(request.request_id), request.expected_revision, new_draft=generated)
    try:
        return {**result, **await asyncio.to_thread(store.apply, ticket_id, seed, change)}
    except ReviewConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


app.mount("/", StaticFiles(directory=ROOT / "docs", html=True), name="web")
