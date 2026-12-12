import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

from support_relay.review import Draft, InvalidTransition, ReviewConflict, ReviewLedger, ReviewUpdate


class ReviewLedgerTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "reviews.sqlite3"
        self.store = ReviewLedger(self.path)
        self.seed = Draft("Please share your receipt.", "BL-07", "2026.12", "demo")

    def test_state_and_audit_survive_reopening_database(self):
        rejected = ReviewUpdate("return", "first", 0, "Add both receipt references.")
        self.store.apply("ticket", self.seed, rejected)
        restarted = ReviewLedger(self.path).snapshot("ticket", self.seed)
        self.assertEqual(restarted["decision"], "returned")
        self.assertEqual(restarted["events"][0]["reason"], rejected.reason)
        self.assertEqual(restarted["events"][0]["draft_hash"], self.seed.fingerprint)

    def test_replayed_operation_does_not_replace_current_snapshot(self):
        approve = ReviewUpdate("approve", "once", 0)
        self.store.apply("ticket", self.seed, approve)
        self.store.apply("ticket", self.seed, ReviewUpdate("reopen", "reopen", 1))
        retry = self.store.apply("ticket", self.seed, approve)
        self.assertTrue(retry["replayed"])
        self.assertEqual(retry["accepted_revision"], 1)
        self.assertEqual(retry["review"]["decision"], "pending")
        self.assertEqual(retry["review"]["revision"], 2)
        with self.assertRaises(ReviewConflict):
            self.store.apply("ticket", self.seed, ReviewUpdate("approve", "once", 2))

    def test_racing_edits_are_serialized(self):
        barrier = Barrier(2)

        def attempt(change):
            barrier.wait(timeout=5)
            try:
                self.store.apply("ticket", self.seed, change)
            except ReviewConflict:
                return "conflict"
            return "committed"

        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = [
                pool.submit(attempt, change) for change in (
                    ReviewUpdate("approve", "approve", 0),
                    ReviewUpdate("return", "return", 0, "Insufficient evidence."),
                )
            ]
            self.assertCountEqual([item.result(timeout=10) for item in attempts], ["committed", "conflict"])
        self.assertEqual(self.store.snapshot("ticket", self.seed)["revision"], 1)

    def test_invalid_transition_appends_no_event(self):
        with self.assertRaises(InvalidTransition):
            self.store.apply("ticket", self.seed, ReviewUpdate("reopen", "noop", 0))
        self.assertEqual(self.store.snapshot("ticket", self.seed)["events"], [])
