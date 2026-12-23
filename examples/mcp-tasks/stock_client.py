"""One local stock report across independent MCP client sessions."""

import asyncio
import json
import sys
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def stock(action: str, receipt_id: str | None = None):
    match action, receipt_id:
        case "tools", None:
            name, arguments = None, {}
        case "request", None:
            name, arguments = "request_stock_report", {}
        case "read", "stock-320":
            name, arguments = "read_stock_report", {"id": receipt_id}
        case _:
            raise ValueError("Expected tools, request or read stock-320.")

    server = StdioServerParameters(
        command="node", args=[str(Path(__file__).resolve().with_name("local.ts"))]
    )
    async with (
        asyncio.timeout(30),
        stdio_client(server) as (reader, writer),
        ClientSession(reader, writer) as session,
    ):
        await session.initialize()
        if name is None:
            return [tool.name for tool in (await session.list_tools()).tools]
        result = await session.call_tool(name, arguments)

    # Use the wire names across Python SDK versions.
    reply = result.model_dump(by_alias=True)
    if reply.get("isError"):
        raise RuntimeError(f"{name} failed. Check the local receipt before retrying.")
    data = reply.get("structuredContent")
    if not isinstance(data, dict) or data.get("id") != "stock-320":
        raise RuntimeError("Expected a stock-320 receipt.")
    if data.get("status") == "pending":
        return data
    if data.get("status") != "succeeded":
        raise RuntimeError("Unexpected receipt status.")
    if action == "read" and not isinstance(data.get("report"), dict):
        raise RuntimeError("Missing stock report.")
    return data


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit("Usage: python stock_client.py tools | request | read stock-320")
    try:
        print(json.dumps(asyncio.run(stock(*sys.argv[1:]))))
    except (ValueError, RuntimeError) as error:
        sys.exit(str(error))
    except TimeoutError:
        sys.exit("No reply within 30 seconds. Read stock-320 before retrying.")
