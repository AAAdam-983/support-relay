from __future__ import annotations

import argparse
import asyncio
import json
import os
from pathlib import Path

from .workflow import load_tickets, snapshot, triage


def main() -> None:
    parser = argparse.ArgumentParser(description="Inspect a synthetic support queue or test a draft agent.")
    parser.add_argument("command", choices=("queue", "export", "live"))
    parser.add_argument("--out", type=Path, default=Path("docs/data.json"))
    parser.add_argument("--ticket", default="SR-104")
    parser.add_argument("--model", default=os.environ.get("OPENAI_MODEL"))
    args = parser.parse_args()
    tickets = load_tickets()

    if args.command == "live":
        ticket = next((item for item in tickets if item.id == args.ticket), None)
        if ticket is None or not args.model or not os.environ.get("OPENAI_API_KEY"):
            parser.error("Live mode requires a demo ticket, an OpenAI API key and a model.")
        from .live import draft_with_openai
        print(json.dumps(asyncio.run(draft_with_openai(triage(ticket), args.model)), indent=2, ensure_ascii=False))
        return

    report = json.dumps(snapshot(tickets), indent=2, ensure_ascii=False) + "\n"
    if args.command == "export":
        args.out.write_text(report, encoding="utf-8", newline="\n")
    else:
        print(report)


if __name__ == "__main__":
    main()
