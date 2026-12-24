# Can a PraisonAI agent check a job after the caller exits?

A customer paid 125 cents. Could two of their invoices explain the payment? A Python worker checks the amounts. The agent can ask whether the answer is ready, even if the original caller missed the reply.

[PrimitiveRunTool](primitive_praisonai.py) gives the agent one tool with no arguments. The application chooses the owner, request and fields the agent may see. There is no way to submit a job through this tool.

## Install and check discovery

Use a new private folder, Bash or Zsh, and Python 3.11+ with SQLite. The install downloads dependencies. This example uses [PraisonAI Agents 1.9.12](https://pypi.org/project/praisonaiagents/1.9.12/) and [PraisonAI Tools 0.2.50](https://pypi.org/project/praisonai-tools/0.2.50/). The [Primitive wheel](https://github.com/primitivesystemsdev/examples/releases/tag/praisonai-v0.1.0) is a separate package published by Primitive Systems.

```sh
python3 -m venv .venv &&
. .venv/bin/activate &&
python -m pip install --only-binary=:all: 'praisonaiagents==1.9.12' 'praisonai-tools==0.2.50' \
  'https://github.com/primitivesystemsdev/examples/releases/download/praisonai-v0.1.0/primitive_praisonai-0.1.0-py3-none-any.whl#sha256=a08882241601ed2013a8db754df62e822371ac44e47dbca5c0975d26873b7cd4'
```

Stop if setup fails. In this environment, check the catalog and resolve the installed entry point without calling a model.

```sh
python - <<'PY'
from praisonai_tools import list_tools
from praisonaiagents.tools.registry import ToolRegistry
from primitive_praisonai import PrimitiveRunTool

name = "primitive_run_status"
assert any(item.name == name for item in list_tools())
tool = ToolRegistry().get(name)
assert isinstance(tool, PrimitiveRunTool)
print(tool.name, tool.get_schema()["function"]["parameters"]["properties"])
PY
```

Expect `primitive_run_status {}`. The registry constructs a tool without an account, key or receipt. It cannot read anything yet.

## Try a local invoice

Stay in the same directory. [Download the example ZIP](https://github.com/primitivesystemsdev/examples/releases/download/praisonai-v0.1.0/primitive-invoice-check-0.1.0.zip) there. Review [the handler](check_invoice.py), [the queue](../first_worker/app_jobs/jobs.py) and [the calculation](../first_worker/app_jobs/calculation.py) before running them. The example uses only synthetic amounts. It needs no model, API key or hosted run.

```sh
archive=primitive-invoice-check-0.1.0.zip
printf '%s  %s\n' 'a7d3cc4f9983dd8dabe76ac73bae012b6d9d06c7540ea7651fa77f45f774c7cf' "$archive" |
  shasum -a 256 -c - &&
  mkdir trial &&
  python -m zipfile -e "$archive" trial &&
  cd trial/invoice-check
```

Stop on any error. Save a request and deliberately discard its reply. Each command starts a fresh process.

```sh
db="$PWD/invoices.sqlite"
python -B -m praisonai_worker.check_invoice init "$db" &&
python -B -m praisonai_worker.check_invoice approve-submit "$db" &&
python -B -m praisonai_worker.check_invoice check "$db"
```

Expect `{"status": "pending"}`. To continue in another terminal, activate the same environment, return to `trial/invoice-check` and set `db="$PWD/invoices.sqlite"`. Keep the original database. Run the approved request and check again.

```sh
python -B -m praisonai_worker.check_invoice work "$db" &&
python -B -m praisonai_worker.check_invoice check "$db"
```

Expect `{"status": "succeeded", "output": {"minimumInvoices": 2}}`. The two invoices were 50 and 75 cents. Now check the same ID against three different amounts that also add up to 125.

```sh
python -B -m praisonai_worker.check_invoice check-changed "$db"
```

This should exit with an error and return no count. The app compares the approved amounts in order, the request ID and the calculation revision before sharing a result. A second `check` still returns two.

## Connect one approved run

For a local worker, pass a trusted, zero-argument lookup to `PrimitiveRunTool.for_local` as in [check_invoice.py](check_invoice.py). For a deployed Primitive job, authenticate the user and look up the receipt for that user on your server. Create a fresh tool for that request.

```python
from primitive_praisonai import PrimitiveRunTool

def status_for_receipt(receipt, read_key):
    return PrimitiveRunTool.for_run(
        api_key=read_key,
        project_id=receipt["projectId"],
        run_id=receipt["id"],
        version_id=receipt["versionId"],
    )
```

Pass the returned instance in the agent’s `tools` list.

```python
from praisonaiagents import Agent

def invoice_agent(authorized_receipt, read_key):
    bound = status_for_receipt(authorized_receipt, read_key)
    return Agent(name="Invoices", tools=[bound])
```

Calling `agent.execute_tool("primitive_run_status", {})` performs the lookup directly. Calling a model is a separate step. Keep the bound tool out of global registries and logs. Use a key with only the `read` scope. Each call checks the project with `GET /v1/me`, then reads the saved run and verifies its version. See the [API contract](https://primitivesystems.dev/openapi.json). Keep the key and receipt on the server.

The default response contains only a status. If the agent may see a specific number, set `result_fields=("stockouts",)` for a completed stock forecast. Only named, finite top-level numbers can be returned. If a read fails, investigate the original receipt. A failed lookup cannot tell you whether to run a second job.

## Check the installed package from source

In the activated environment, from this directory in the source checkout, install `pytest` and run `python -I -B -m pytest --import-mode=importlib test_tool.py`. The tests use the installed wheel, the real PraisonAI registry and simulated hosted responses.
