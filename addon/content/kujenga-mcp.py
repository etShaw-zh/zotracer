"""Launch kujenga/zotero-mcp over stdio for this Zotero profile only."""

import os
import re
import sys
from pathlib import Path


def local_endpoint():
    # A long-lived MCP process can outlive a Zotero restart or port change.
    port = Path(__file__).with_name("port").read_text(encoding="ascii").strip()
    if not re.fullmatch(r"[1-9][0-9]{0,4}", port) or int(port) > 65535:
        raise ValueError("Invalid ZoTracer profile port")
    return f"http://127.0.0.1:{port}/api"


def main():
    if len(sys.argv) != 1:
        raise SystemExit("Usage: python -IB kujenga-mcp.py")

    # kujenga loads dotenv at import time. Never inherit a cloud library.
    os.environ.update(
        PYTHON_DOTENV_DISABLED="1",
        ZOTERO_LOCAL="true",
        ZOTERO_LIBRARY_ID="0",
        ZOTERO_LIBRARY_TYPE="user",
    )
    os.environ.pop("ZOTERO_API_KEY", None)
    import zotero_mcp
    from zotero_mcp.cli import main as serve

    # All three kujenga tools resolve this factory once per tool invocation.
    # Leave Pyzotero itself and any independently created clients untouched.
    original = zotero_mcp.get_zotero_client

    def local_client():
        endpoint = local_endpoint()
        z = original()
        if not z.local or z.api_key or z.local_api_key:
            raise ValueError("Expected a local read-only Zotero client")
        z.endpoint = endpoint
        allowed = re.compile(re.escape(endpoint) + r"/users/0/[A-Za-z0-9/_-]+(?:\?[^#\s]*)?")

        def mark_request(request):
            # HTTPX runs this hook for each outgoing request, including redirects.
            if request.method != "GET" or not allowed.fullmatch(str(request.url)):
                raise ValueError("Expected a read from this profile's personal library")
            request.headers["X-ZoTracer-Skip"] = "1"
            request.headers["X-ZoTracer-MCP"] = "kujenga"

        z.client.event_hooks["request"].append(mark_request)
        return z

    zotero_mcp.get_zotero_client = local_client
    serve()


if __name__ == "__main__":
    main()
