"""Run the installed Zotero Skill with a local ZoTracer agent label."""

import argparse
import os
import runpy
from types import SimpleNamespace
from urllib.parse import urlsplit


AGENTS = (
    "codex", "claude-code", "cursor", "antigravity",
    "deepseek-harness", "grok-build", "gemini-cli",
)


def load_skill(helper, agent):
    """Expose the stock CLI and its api_get() for custom single-page queries."""
    if agent not in AGENTS:
        raise ValueError("Unknown agent")
    base = urlsplit(os.environ.get("ZOTERO_LOCAL_BASE_URL", "http://127.0.0.1:23119"))
    if base.scheme != "http" or base.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("Expected a local Zotero HTTP address")
    # Use the installed implementation without editing the plugin cache or
    # making a second request. Both header maps are owned by this invocation.
    skill = runpy.run_path(str(helper))
    for name in ("API_VERSION_HEADERS", "CONNECTOR_HEADERS"):
        if not isinstance(skill.get(name), dict):
            raise ValueError("This Zotero Skill version has no " + name)
        skill[name]["X-ZoTracer-Agent"] = agent
    return SimpleNamespace(**skill)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agent", required=True, choices=AGENTS)
    parser.add_argument("helper", help="Path to the installed Skill's scripts/zotero.py")
    parser.add_argument("args", nargs=argparse.REMAINDER)
    options = parser.parse_args()
    try:
        skill = load_skill(options.helper, options.agent)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    return skill.main(options.args)


if __name__ == "__main__":
    raise SystemExit(main())
