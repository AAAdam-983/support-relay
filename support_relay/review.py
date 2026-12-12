from __future__ import annotations

import hashlib
import json
import sqlite3
from contextlib import contextmanager
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

Action = Literal["approve", "return", "reopen", "replace_draft"]


class ReviewConflict(RuntimeError):
    """A stale revision or reused operation ID would change an existing review."""


class InvalidTransition(ValueError):
    """The requested decision is invalid for the active draft."""


def canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


@dataclass(frozen=True)
class Draft:
    body: str
    evidence_id: str
    policy_version: str
    mode: Literal["demo", "openai"]

    @property
    def fingerprint(self) -> str:
        return hashlib.sha256(canonical_json(asdict(self)).encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class ReviewState:
    revision: int
    draft_revision: int
    decision: Literal["pending", "approved", "returned"]
    draft: Draft

    def event_state(self) -> dict:
        state = asdict(self)
        state["draft_hash"] = self.draft.fingerprint
        return state


@dataclass(frozen=True)
class ReviewUpdate:
    action: Action
    request_id: str
    expected_revision: int
    reason: str = ""
    new_draft: Draft | None = None

    def command(self) -> str:
        return canonical_json({
            "action": self.action,
            "expected_revision": self.expected_revision,
            "reason": self.reason,
        })


def transition(state: ReviewState, change: ReviewUpdate) -> ReviewState:
    if change.action == "replace_draft" and change.new_draft is not None:
        return ReviewState(state.revision + 1, state.draft_revision + 1, "pending", change.new_draft)
    if change.action == "reopen" and state.decision != "pending":
        return replace(state, revision=state.revision + 1, decision="pending")
    if state.decision == "pending":
        if change.action == "approve":
            return replace(state, revision=state.revision + 1, decision="approved")
        if change.action == "return" and change.reason:
            return replace(state, revision=state.revision + 1, decision="returned")
    raise InvalidTransition("This action is unavailable for the current draft.")


class ReviewLedger:
    """Appends one event per accepted operation in a short SQLite transaction."""

    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.execute("PRAGMA journal_mode = WAL")
            db.execute("""
                CREATE TABLE IF NOT EXISTS review_events (
                    ticket_id TEXT NOT NULL,
                    revision INTEGER NOT NULL CHECK (revision > 0),
                    request_id TEXT NOT NULL,
                    command TEXT NOT NULL,
                    event_at TEXT NOT NULL,
                    state TEXT NOT NULL,
                    PRIMARY KEY (ticket_id, revision),
                    UNIQUE (ticket_id, request_id)
                )
            """)

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            yield db
        finally:
            db.close()

    @staticmethod
    def latest(db: sqlite3.Connection, ticket_id: str, draft: Draft) -> ReviewState:
        row = db.execute(
            "SELECT state FROM review_events WHERE ticket_id = ? ORDER BY revision DESC LIMIT 1",
            (ticket_id,),
        ).fetchone()
        if row is None:
            return ReviewState(0, 1, "pending", draft)
        state = json.loads(row["state"])
        return ReviewState(state["revision"], state["draft_revision"], state["decision"], Draft(**state["draft"]))

    @staticmethod
    def describe(db: sqlite3.Connection, ticket_id: str, current: ReviewState) -> dict:
        rows = db.execute(
            """SELECT revision, command, event_at, state FROM review_events
               WHERE ticket_id = ? ORDER BY revision DESC LIMIT 12""",
            (ticket_id,),
        )
        events = []
        for row in rows:
            command, state = json.loads(row["command"]), json.loads(row["state"])
            events.append({
                "revision": row["revision"],
                "action": command["action"],
                "reason": command["reason"],
                "draft_revision": state["draft_revision"],
                "draft_hash": state["draft_hash"],
                "at": row["event_at"],
            })
        return {**current.event_state(), "ticket_id": ticket_id, "events": events}

    def snapshot(self, ticket_id: str, initial: Draft) -> dict:
        with self.connection() as db:
            db.execute("BEGIN")
            current = self.latest(db, ticket_id, initial)
            return self.describe(db, ticket_id, current)

    def _previous(self, db: sqlite3.Connection, ticket_id: str, change: ReviewUpdate):
        row = db.execute(
            "SELECT revision, command FROM review_events WHERE ticket_id = ? AND request_id = ?",
            (ticket_id, change.request_id),
        ).fetchone()
        if row is not None and row["command"] != change.command():
            raise ReviewConflict("This operation ID already belongs to a different request.")
        return row

    def verify_draft_request(self, ticket_id: str, initial: Draft, change: ReviewUpdate) -> dict | None:
        with self.connection() as db:
            db.execute("BEGIN")
            previous = self._previous(db, ticket_id, change)
            current = self.latest(db, ticket_id, initial)
            if previous:
                return self._response(db, ticket_id, current, previous["revision"], replayed=True)
            if current.revision != change.expected_revision:
                raise ReviewConflict("The draft or review changed. Reload the ticket before retrying.")
        return None

    def apply(self, ticket_id: str, initial: Draft, change: ReviewUpdate) -> dict:
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            previous = self._previous(db, ticket_id, change)
            current = self.latest(db, ticket_id, initial)
            if previous:
                return self._response(db, ticket_id, current, previous["revision"], replayed=True)
            if current.revision != change.expected_revision:
                raise ReviewConflict("The draft or review changed. Reload the ticket before retrying.")
            updated = transition(current, change)
            db.execute(
                "INSERT INTO review_events VALUES (?, ?, ?, ?, ?, ?)",
                (
                    ticket_id, updated.revision, change.request_id, change.command(),
                    datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    canonical_json(updated.event_state()),
                ),
            )
            response = self._response(db, ticket_id, updated, updated.revision, replayed=False)
            db.execute("COMMIT")
            return response

    def _response(
        self, db: sqlite3.Connection, ticket_id: str, current: ReviewState, accepted: int, *, replayed: bool,
    ) -> dict:
        return {"review": self.describe(db, ticket_id, current), "accepted_revision": accepted, "replayed": replayed}
