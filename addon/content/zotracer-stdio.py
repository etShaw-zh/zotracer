"""Optional Python 3 stdio adapter for local clients without HTTP support."""
import http.client
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

CONF = Path(__file__).with_name("connection.json")


def request(message):
    # Private plugin-generated configuration. No shell, redirects or proxies.
    config = json.loads(CONF.read_text(encoding="utf-8"))
    url = urlsplit(config["url"])
    if (url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port
            or url.path != "/zotracer/research/mcp" or url.username or url.password
            or url.query or url.fragment):
        raise ValueError()
    token = config["headers"]["Authorization"]
    if not re.fullmatch(r"Bearer zt3\.[a-z0-9-]+\.[a-f0-9]{32}", token):
        raise ValueError()
    headers = {"Authorization": token, "Content-Type": "application/json",
               "Accept": "application/json, text/event-stream"}
    params = message.get("params", {})
    version = params.get("_meta", {}).get("io.modelcontextprotocol/protocolVersion")
    if version:
        headers["MCP-Protocol-Version"] = version
        headers["Mcp-Method"] = message["method"]
        if message["method"] in ("tools/call", "resources/read"):
            headers["Mcp-Name"] = params.get("name") or params.get("uri")
    connection = http.client.HTTPConnection("127.0.0.1", url.port, timeout=120)
    try:
        connection.request("POST", url.path, json.dumps(message).encode(), headers)
        response = connection.getresponse()
        if response.status == 202 and "id" not in message:
            return
        result = json.loads(response.read(8 * 1024 * 1024))
        if result.get("jsonrpc") != "2.0" or result.get("id") != message.get("id"):
            raise ValueError()
        return result
    finally:
        connection.close()


def main():
    for line in sys.stdin.buffer:
        message = {}
        try:
            data = json.loads(line)
            if not isinstance(data, dict):
                raise ValueError()
            message = data
            result = request(message)
        except (OSError, http.client.HTTPException, ValueError, KeyError,
                AttributeError, TypeError, OverflowError):
            result = {"jsonrpc": "2.0", "id": message.get("id"),
                      "error": {"code": -32603, "message": "Check Zotero and ZoTracer pairing. Verify any pending write before retrying."}}
        if result and "id" in message:
            print(json.dumps(result, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    main()
