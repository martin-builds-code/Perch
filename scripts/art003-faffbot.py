#!/usr/bin/env python3
"""Direct Aero Pane publisher for the approved Faffbot cloud workspace."""

import json
import os
import re
import stat
import sys
import urllib.error
import urllib.request
from pathlib import Path

ORIGIN = "https://www.aeropane.app/api/artwork-publish"
TOKEN = Path("/workspace/.faffbot/private/art003-production.token")
MAX_REQUEST = 2_820_000
MAX_RESPONSE = 512 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def read_token(path=TOKEN):
    for directory in (path.parent.parent, path.parent):
        meta = directory.lstat()
        if not stat.S_ISDIR(meta.st_mode) or meta.st_uid != os.getuid() or stat.S_IMODE(meta.st_mode) != 0o700:
            raise ValueError("Publisher credential directories must be owned and mode 0700.")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as handle:
        meta = os.fstat(handle.fileno())
        if (not stat.S_ISREG(meta.st_mode) or meta.st_uid != os.getuid()
                or stat.S_IMODE(meta.st_mode) != 0o600 or meta.st_nlink != 1):
            raise ValueError("Publisher credential must be a regular owned file with mode 0600.")
        data = handle.read(66)
    if not re.fullmatch(rb"[0-9a-f]{64}\n?", data):
        raise ValueError("Publisher credential file is malformed.")
    return data.strip().decode("ascii")


def main():
    if len(sys.argv) not in (2, 3) or sys.argv[1] not in ("queue", "request") or (
            sys.argv[1] == "request") != (len(sys.argv) == 3):
        raise SystemExit("Usage: art003-faffbot.py queue | request operation.json")
    token = read_token()
    body = None
    if sys.argv[1] == "request":
        with Path(sys.argv[2]).open("rb") as command:
            body = command.read(MAX_REQUEST + 1)
        if len(body) > MAX_REQUEST or not isinstance(json.loads(body), dict):
            raise ValueError("Expected a bounded JSON operation object.")
    req = urllib.request.Request(ORIGIN, data=body, headers={
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
    })
    client = urllib.request.build_opener(NoRedirect)
    try:
        with client.open(req, timeout=40) as response:
            result = response.read(MAX_RESPONSE + 1)
            if len(result) > MAX_RESPONSE:
                raise ValueError("Publisher response is too large.")
            print(json.dumps(json.loads(result)))
    except urllib.error.HTTPError as error:
        if error.headers.get_content_type() == "application/json":
            message = json.loads(error.read(4096)).get("error")
            if isinstance(message, str) and re.fullmatch(r"[a-z-]{1,64}", message):
                sys.exit(f"Publisher returned HTTP {error.code} ({message}).")
        sys.exit(f"Publisher returned HTTP {error.code}.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, urllib.error.URLError) as error:
        sys.exit(f"Publisher request failed ({type(error).__name__}).")
