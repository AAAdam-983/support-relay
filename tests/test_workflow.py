import json
import unittest

from support_relay.workflow import ROOT, Ticket, load_tickets, snapshot, triage


class SupportRelayTests(unittest.TestCase):
    def setUp(self):
        self.cases = {t.id: triage(t) for t in load_tickets()}

    def test_incident_breaches_p1_sla(self):
        case = self.cases["SR-108"]
        self.assertEqual((case.policy.id, case.priority, case.sla_status), ("PR-12", "P1", "breached"))
        self.assertTrue(case.review_required)

    def test_policy_citations_and_review_are_server_owned(self):
        billing = self.cases["SR-104"].export()
        self.assertEqual(billing["evidence"]["id"], "BL-07")
        self.assertTrue(billing["review_required"])
        self.assertFalse(self.cases["SR-116"].review_required)

    def test_uncertain_ticket_stays_with_triage(self):
        case = self.cases["SR-124"]
        self.assertEqual(case.policy.team, "Triage")
        self.assertTrue(case.review_required)

    def test_exact_sla_thresholds(self):
        def at(minutes):
            return triage(Ticket("demo", "Demo", "Invoice", "Need an invoice", "Team", "Email", minutes)).sla_status

        self.assertEqual((at(179), at(180), at(240)), ("on track", "at risk", "breached"))

    def test_generated_browser_fixture_matches_workflow(self):
        browser_data = json.loads((ROOT / "docs" / "data.json").read_text(encoding="utf-8"))
        self.assertEqual(browser_data, snapshot(load_tickets()))


if __name__ == "__main__":
    unittest.main()
