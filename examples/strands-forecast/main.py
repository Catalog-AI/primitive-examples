"""Two Strands sessions sharing one saved stock forecast on a private disk."""

import argparse
import json
import subprocess
from pathlib import Path
from subprocess import run

# The application owns this revision and its input, independent of chat history.
PLAN_ID = "winter-1"
EXPECTED = {"seed": 2026, "stock": 350, "trials": 10_000}
ROOT = Path(__file__).resolve().parent / "forecast-worker"
SAMPLE = ROOT / "sample.json"
WORKER = ROOT / "first-job" / "worker.mjs"


def worker(action, payload):
    reply = run(
        ["node", str(WORKER), action, PLAN_ID],
        input=payload,
        capture_output=True,
        check=True,
        timeout=10,
    )
    return json.loads(reply.stdout)


def forecast(*, approve=None):
    """Without an approval callback this can only read the original request."""
    try:
        payload = SAMPLE.read_bytes()
        plan = json.loads(payload)
        if plan != EXPECTED or any(type(n) is not int for n in plan.values()):
            return {"status": "wrong_plan"}

        if approve is None:
            action = "confirm"
        else:
            if approve(f"Save {PLAN_ID} with {plan} for a separate worker? [yes/no] ") is not True:
                return {"status": "declined"}
            action = "request"

        receipt = worker(action, payload)
        if not isinstance(receipt, dict) or receipt.get("id") != PLAN_ID:
            raise ValueError
        status = receipt.get("status")
        if status not in ("pending", "succeeded", "conflict"):
            raise ValueError
        summary = {"id": PLAN_ID, "status": status}
        if action == "request" or status != "succeeded":
            return summary

        result = worker("result-checked", payload)
        if not isinstance(result, dict):
            raise ValueError
        trials, stockouts = result.get("trials"), result.get("stockouts")
        if type(trials) is not int or trials != plan["trials"]:
            raise ValueError
        if type(stockouts) is not int or not 0 <= stockouts <= trials:
            raise ValueError
        return {**summary, "months_simulated": trials, "months_out_of_stock": stockouts}
    except (OSError, ValueError, subprocess.SubprocessError, EOFError):
        # A timeout can happen after SQLite has committed. Never retry a save here.
        return {"id": PLAN_ID, "status": "unconfirmed"}


def make_agent(*, proposing=False):
    from strands import Agent, tool
    from strands.models import Model

    class ToolsOnly(Model):
        """Disable inference and avoid initializing a cloud provider."""

        def get_config(self):
            return {"model_id": "tools-only"}

        def update_config(self, **kwargs):
            raise RuntimeError("No model configured")

        def stream(self, *args, **kwargs):
            raise RuntimeError("Use a direct tool call")

        def structured_output(self, *args, **kwargs):
            raise RuntimeError("Use a direct tool call")

    @tool
    def propose_forecast() -> str:
        """Propose checking whether 350 units cover at least 95% of months."""
        return json.dumps({"id": PLAN_ID, "stock": EXPECTED["stock"]})

    @tool
    def read_forecast() -> str:
        """Check the saved winter plan and report how often stock ran out."""
        return json.dumps(forecast())

    return Agent(
        model=ToolsOnly(),
        tools=[propose_forecast if proposing else read_forecast],
        callback_handler=None,
        record_direct_tool_call=False,
    )


def dispatch(action, approve):
    # The SDK tool proxy holds a weak reference. Keep its agent alive for the call.
    agent = make_agent(proposing=action == "ask")
    if action == "ask":
        reply = agent.tool.propose_forecast()
    else:
        reply = agent.tool.read_forecast()

    if reply["status"] != "success":
        raise SystemExit("Tool failed. Check the original plan with read.")
    data = json.loads(reply["content"][0]["text"])
    if action == "ask":
        # Only this application can ask for consent and save. Never use tool
        # output to construct a command, choose a path or supply approval.
        if data != {"id": PLAN_ID, "stock": EXPECTED["stock"]}:
            raise SystemExit("Unexpected proposal")
        return forecast(approve=approve)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("ask", "read"))
    args = parser.parse_args()
    summary = dispatch(args.action, lambda prompt: input(prompt) == "yes")
    print(json.dumps(summary))
    if summary["status"] not in ("pending", "succeeded", "declined"):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
