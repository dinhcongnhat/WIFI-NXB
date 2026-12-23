"""Run the deployed CMS rule set in a disposable, loopback-only Caddy container.

Usage: python3 tests/cms-waf-smoke.py <local Caddy/Coraza image>
No database, credentials, user data or live network endpoints are used.
"""
import http.client
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def send(port, method, path, count):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        data = json.dumps({"layoutJson": [{"index": i} for i in range(count)]})
        connection.request(method, path, data, {
            "Host": "wifi.nxbctqg.net", "Content-Type": "application/json",
            "Accept": "application/json", "User-Agent": "CMS regression test",
        })
        return connection.getresponse().status
    finally:
        connection.close()


def check(image):
    config = (Path(__file__).resolve().parents[1] / "deploy/Caddyfile.wifi-domain").read_text()
    snippet = config[config.index("(cms_firewall)"):config.index("(portal_routes)")]
    site = config.split("https://wifi.nxbctqg.net:8445 {", 1)[1]
    rules = site.split("import portal_log", 1)[1].split("\n\troute {", 1)[0]
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "Caddyfile"
        path.write_text("{\n admin off\n order coraza_waf first\n}\n" + snippet
                        + "\n:8091 {\n" + rules + "\n respond 204\n}\n")
        container = docker("run", "--rm", "-d", "--pull=never", "-v",
                           f"{path}:/etc/caddy/Caddyfile:ro", "-p", "127.0.0.1::8091", image)
        try:
            port = int(docker("port", container, "8091/tcp").split(":")[-1])
            for _ in range(80):
                try:
                    if send(port, "POST", "/api/other", 1) == 204:
                        break
                except OSError:
                    pass
                time.sleep(0.25)
            else:
                raise RuntimeError("Test proxy did not become ready")
            for method, endpoint, size, expected in [
                ("POST", "/api/templates", 1650, 204),
                ("PUT", "/api/templates/test-id", 1650, 204),
                ("POST", "/api/other", 1650, 400),
                ("POST", "/api/templates/test-id/publish", 1650, 400),
                ("PATCH", "/api/templates/test-id", 1650, 400),
                ("POST", "/api/templates", 25000, 400),
            ]:
                status = send(port, method, endpoint, size)
                print(method, endpoint, size, status)
                if status != expected:
                    raise RuntimeError(f"Expected HTTP {expected}, received {status}")
        finally:
            docker("stop", "-t", "2", container)


if __name__ == "__main__":
    check(sys.argv[1])
