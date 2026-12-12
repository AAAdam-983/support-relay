import importlib.util
import json
import unittest

from support_relay.workflow import load_tickets, triage

if importlib.util.find_spec("agents") is not None:
    from agents import Model, ModelResponse, Usage
    from openai.types.responses import ResponseFunctionToolCall, ResponseOutputMessage, ResponseOutputText

    from support_relay.live import draft_with_openai

    class ScriptedModel(Model):
        def __init__(self, evidence_id: str):
            self.evidence_id = evidence_id
            self.turns = 0

        async def get_response(self, system_instructions, input, model_settings, tools, output_schema,
                               handoffs, tracing, **kwargs):
            self.turns += 1
            if self.turns == 1:
                name = handoffs[0].tool_name
            elif self.turns == 2:
                name = tools[0].name
            else:
                if "BL-07" not in str(input):
                    raise AssertionError("The specialist did not receive ground-truth evidence.")
                structured = json.dumps({"body": "Please share both receipt references.", "evidence_id": self.evidence_id})
                message = ResponseOutputMessage(
                    id="msg_demo", type="message", role="assistant", status="completed",
                    content=[ResponseOutputText(type="output_text", text=structured, annotations=[])],
                )
                return ModelResponse([message], Usage(requests=1), None)
            tool = ResponseFunctionToolCall(
                type="function_call", name=name, call_id=f"call_demo_{self.turns}", arguments="{}",
            )
            return ModelResponse([tool], Usage(requests=1), None)

        def stream_response(self, *args, **kwargs):
            raise NotImplementedError


@unittest.skipUnless(importlib.util.find_spec("agents") is not None, "Install requirements-live.txt to test the SDK.")
class OpenAIWorkflowTests(unittest.IsolatedAsyncioTestCase):
    async def test_sdk_executes_handoff_and_policy_tool(self):
        result = await draft_with_openai(triage(load_tickets()[0]), ScriptedModel("BL-07"))
        self.assertEqual(result["trace"], ["handoff:Billing", "evidence:BL-07"])
        self.assertTrue(result["review_required"])

    async def test_wrong_policy_citation_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "rejected"):
            await draft_with_openai(triage(load_tickets()[0]), ScriptedModel("UNSUPPORTED"))
