"""Exercise the installed LFX loader and one receipt with in-memory HTTP."""

import asyncio
import json
from pathlib import Path
from unittest.mock import patch

import httpx
from lfx.extension.loader import load_seed_extensions
from lfx.schema.data import Data


async def check():
    root = Path(__file__).resolve().parent
    (loaded,) = load_seed_extensions(seed_dir_env=str(root))
    assert loaded.ok, loaded.errors
    classes = {entry.class_name: entry.klass for entry in loaded.components}
    assert set(classes) == {"PrimitiveSubmitJobComponent", "PrimitiveRunStatusComponent"}

    project, version, run_id = "prj_" + "a" * 32, "ver_" + "b" * 32, "run_" + "c" * 32
    payload = {"seed": 41, "stock": 300, "trials": 100000}
    run = {"job": "inventory", "versionId": version, "id": run_id, "status": "queued"}
    calls = []

    def handle(request):
        calls.append(request.method)
        if request.url.path == "/v1/me":
            scopes = ["read"] if "POST" in calls else ["read", "run"]
            return httpx.Response(200, json={"projectId": project, "environment": "development", "scopes": scopes})
        if request.url.path == "/v1/jobs":
            return httpx.Response(200, json={"items": [{"name": "inventory", "activeVersionId": version}]})
        if request.url.path == "/v1/jobs/inventory/runs":
            assert request.headers["Idempotency-Key"] == "stock/week-10"
            assert json.loads(request.content) == {"input": payload}
            return httpx.Response(202, json=run)
        assert request.url.path == f"/v1/runs/{run_id}"
        forecast = {"trials": 100000, "stockouts": 49415, "totalShortfall": 1319085}
        return httpx.Response(200, json={**run, "output": forecast})

    client = httpx.AsyncClient
    with patch("httpx.AsyncClient", lambda **kw: client(transport=httpx.MockTransport(handle), **kw)):
        submit = classes["PrimitiveSubmitJobComponent"]()
        submit.set(
            api_key="offline-placeholder-submit",
            project_id=project,
            version_id=version,
            job_name="inventory",
            request_key="stock/week-10",
            job_input=json.dumps(payload),
            approved=True,
        )
        assert await submit.to_toolkit() == []
        receipt = await submit.submit_job()
        saved = json.loads(json.dumps(receipt.data))
        assert saved == {"project_id": project, "job": "inventory", "version_id": version, "run_id": run_id}

        reader = classes["PrimitiveRunStatusComponent"]()
        reader.set(api_key="offline-placeholder-read", project_id=project, saved_receipt=Data(data=saved))
        (tool,) = await reader.to_toolkit()
        assert set(tool.args) == {"include_output"}
        for status in ("running", "succeeded"):
            run["status"] = status
            result = await tool.ainvoke({"include_output": True})
            assert status in str(result) and "stockouts" not in str(result)
    assert calls == ["GET", "GET", "POST", "GET", "GET", "GET", "GET"]
    print("Loaded both components. One simulated submission, then running and succeeded with output withheld.")


if __name__ == "__main__":
    asyncio.run(check())
