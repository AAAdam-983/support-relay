from __future__ import annotations

import asyncio
import os
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .workflow import ROOT, Ticket, load_tickets, snapshot, triage

app = FastAPI(title="Support Relay", docs_url="/api/docs", openapi_url="/api/openapi.json")
TICKETS = {item.id: item for item in load_tickets()}


class Intake(BaseModel):
    subject: str = Field(min_length=3, max_length=160)
    body: str = Field(min_length=5, max_length=2400)
    plan: Literal["Team", "Scale"] = "Team"
    waiting_minutes: int = Field(default=0, ge=0, le=10080)


class DraftRequest(BaseModel):
    mode: Literal["demo", "openai"] = "demo"


def model_ready() -> bool:
    return bool(os.environ.get("OPENAI_API_KEY") and os.environ.get("OPENAI_MODEL"))


@app.get("/api/status")
def status() -> dict:
    return {"service": "support-relay", "openai_ready": model_ready()}


@app.get("/api/queue")
def queue() -> dict:
    return snapshot(list(TICKETS.values()))


@app.post("/api/triage")
def intake(request: Intake) -> dict:
    ticket = Ticket("PREVIEW", "Local preview", request.subject, request.body, request.plan, "API", request.waiting_minutes)
    return triage(ticket).export()


@app.post("/api/tickets/{ticket_id}/draft")
async def draft(ticket_id: str, request: DraftRequest) -> dict:
    ticket = TICKETS.get(ticket_id)
    if ticket is None:
        raise HTTPException(status_code=404, detail="Demo ticket not found.")
    case = triage(ticket)
    if request.mode == "demo":
        return {
            "mode": "demo", "state": "draft", "review_required": case.review_required,
            "draft": {"body": case.policy.reply, "evidence_id": case.policy.id},
            "trace": case.export()["trace"],
        }
    if not model_ready():
        raise HTTPException(status_code=503, detail="Configure the server's OpenAI key and model.")
    from .live import draft_with_openai
    try:
        return await asyncio.wait_for(draft_with_openai(case, os.environ["OPENAI_MODEL"]), timeout=40)
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail="The provider draft timed out.") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="The provider could not produce an approved draft.") from exc


app.mount("/", StaticFiles(directory=ROOT / "docs", html=True), name="web")
