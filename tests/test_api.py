import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from support_relay.server import app


class SupportAPITests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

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


if __name__ == "__main__":
    unittest.main()
