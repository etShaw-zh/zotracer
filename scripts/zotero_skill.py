"""Call Zotero's local API directly or run the installed Zotero Skill."""

import argparse
import http.client
import os
import re
import runpy
import sys
from types import SimpleNamespace
from urllib.parse import urlsplit


AGENTS = (
    "codex", "claude-code", "cursor", "antigravity",
    "deepseek-harness", "grok-build", "gemini-cli",
    "minimax-code", "workbuddy", "trae",
)


def agent_headers(agent=None):
    """Use an explicit label or an unambiguous shell marker, never a session ID."""
    if agent is None:
        # Nested agent shells may inherit their parent's environment.
        shells = (
            ("codex", "CODEX_SHELL", "CODEX_THREAD_ID"),
            ("deepseek-harness", "DSH_SHELL", "DSH_SESSION_ID"),
        )
        candidates = [
            (name, shell, session) for name, shell, session in shells
            if shell in os.environ or session in os.environ
        ]
        if len(candidates) != 1:
            return {}
        agent, shell, session = candidates[0]
        if os.getenv(shell) != "1" or not os.getenv(session, "").strip():
            return {}
    if agent == "workbd":
        agent = "workbuddy"
    if agent not in AGENTS:
        raise ValueError("Unknown agent")
    return {"X-ZoTracer-Agent": agent}


def local_base():
    address = os.getenv("ZOTERO_LOCAL_BASE_URL", "http://127.0.0.1:23119")
    base = urlsplit(address)
    if (
        base.scheme != "http"
        or base.hostname not in {"127.0.0.1", "localhost", "::1"}
        or base.username is not None
        or base.path not in ("", "/")
        or base.query or base.fragment or base.port == 0
    ):
        raise ValueError("Expected a local Zotero HTTP address")
    return base


def local_get(path, agent=None):
    """Fetch a single API response as bytes without a proxy or redirect."""
    base = local_base()
    # Zotero API route components are ASCII IDs and names. Encoded search
    # terms belong in the query string. Never accept an alternative origin.
    if not re.fullmatch(r"/api/[a-zA-Z0-9/_-]*(?:\?[^\s#]*)?", path):
        raise ValueError("Expected a relative /api/ path with an optional query")
    headers = {"Zotero-API-Version": "3", **agent_headers(agent)}
    connection = http.client.HTTPConnection(base.hostname, base.port, timeout=30)
    try:
        connection.request("GET", path, headers=headers)
        response = connection.getresponse()
        if not 200 <= response.status < 300:
            raise ValueError(f"Zotero local API returned HTTP {response.status}")
        return response.read()
    finally:
        connection.close()


def load_skill(helper, agent=None):
    """Expose the stock CLI and its api_get() for custom single-page queries."""
    local_base()
    headers = agent_headers(agent)
    # Use the installed implementation without editing the plugin cache or
    # making a second request. Both header maps are owned by this invocation.
    skill = runpy.run_path(str(helper))
    for name in ("API_VERSION_HEADERS", "CONNECTOR_HEADERS"):
        if not isinstance(skill.get(name), dict):
            raise ValueError("This Zotero Skill version has no " + name)
        skill[name].update(headers)
    return SimpleNamespace(**skill)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agent", choices=(*AGENTS, "workbd"), help="Override shell detection")
    parser.add_argument("--get", metavar="PATH", help="Read one /api/ path without a Skill")
    parser.add_argument("helper", nargs="?", help="Path to the installed Skill's scripts/zotero.py")
    parser.add_argument("args", nargs=argparse.REMAINDER)
    options = parser.parse_args()
    if (options.get is None) == (options.helper is None):
        parser.error("Specify either --get PATH or the installed Skill's script")
    try:
        if options.get is not None:
            sys.stdout.buffer.write(local_get(options.get, options.agent))
            return 0
        skill = load_skill(options.helper, options.agent)
    except (OSError, ValueError, http.client.HTTPException) as error:
        parser.error(str(error))
    return skill.main(options.args)


if __name__ == "__main__":
    raise SystemExit(main())
