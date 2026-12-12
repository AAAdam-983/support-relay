import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from uuid import uuid4

from support_relay.server import app


class SupportAPITests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        state = patch.dict(os.environ, {"SUPPORT_RELAY_DATABASE": str(Path(directory.name) / "reviews.db")})
        state.start()
        self.addCleanup(state.stop)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_ticket_draft_is_cited_and_requires_review(self):
        result = self.client.post("/api/tickets/SR-104/draft", json={})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["draft"]["evidence_id"], "BL-07")
        self.assertTrue(result.json()["review_required"])

    def test_live_request_requires_provider_configuration(self):
        with patch("support_relay.server.model_ready", return_value=False):
            self.assertEqual(self.client.post("/api/tickets/SR-104/draft", json={"mode":"openai"}).status_code, 503)

    def test_intake_and_validation(self):
        accepted = self.client.post("/api/triage", json={
            "subject":"Need an invoice", "body":"Please share the invoice for last month."
        })
        self.assertEqual(accepted.json()["evidence"]["id"], "BL-02")
        invalid = self.client.post("/api/triage", json={"subject":""})
        self.assertEqual(invalid.status_code, 422)

    def test_revision_and_idempotency_visible_through_http(self):
        url = "/api/tickets/SR-104/review"
        command = {"action": "approve", "request_id": str(uuid4()), "expected_revision": 0}
        first = self.client.post(url, json=command)
        self.assertEqual(first.json()["review"]["decision"], "approved")
        self.assertEqual(first.json()["accepted_revision"], 1)
        self.assertTrue(self.client.post(url, json=command).json()["replayed"])
        self.assertEqual(self.client.post(url, json={**command, "request_id": str(uuid4())}).status_code, 409)
        self.assertEqual(self.client.get("/api/queue").json()["reviews"]["SR-104"]["revision"], 1)
        self.assertEqual(len(self.client.get(url).json()["events"]), 1)

    @unittest.skipUnless(importlib.util.find_spec("agents") is not None, "Install the model SDK to test draft persistence.")
    def test_live_draft_reopens_review_and_retries_skip_generation(self):
        url = "/api/tickets/SR-104"
        self.client.post(url + "/review", json={
            "action": "approve", "request_id": str(uuid4()), "expected_revision": 0,
        })
        command = {"mode": "openai", "request_id": str(uuid4()), "expected_revision": 1}
        draft = {"draft": {"body": "Please send two receipt references.", "evidence_id": "BL-07"}}
        with (
            patch.dict(os.environ, {"OPENAI_API_KEY": "test-key", "OPENAI_MODEL": "test-model"}),
            patch("support_relay.live.draft_with_openai", return_value=draft) as agent,
        ):
            first = self.client.post(url + "/draft", json=command)
            self.assertEqual(first.status_code, 200)
            second = self.client.post(url + "/draft", json=command)
            self.assertTrue(second.json()["replayed"])
            self.assertEqual(agent.await_count, 1)
        review = self.client.get(url + "/review").json()
        self.assertEqual((review["draft_revision"], review["decision"], review["revision"]), (2, "pending", 2))
        self.assertNotEqual(review["events"][0]["draft_hash"], review["events"][1]["draft_hash"])


if __name__ == "__main__":
    unittest.main()
