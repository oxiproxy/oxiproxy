#!/usr/bin/env python3
"""Exercise paired HTTP/HTTPS creation with real local origins and a temporary OxiProxy stack."""
from contextlib import ExitStack, contextmanager
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import socket
import ssl
import subprocess
import sys
import tempfile

from direct_proxy_e2e import ROOT, http as request, origin, stop, wait_until


def free_ports(count):
    with ExitStack() as cleanup:
        sockets = [cleanup.enter_context(socket.socket()) for _ in range(count)]
        for sock in sockets:
            sock.bind(("127.0.0.1", 0))
        return [sock.getsockname()[1] for sock in sockets]


@contextmanager
def stack(*, bin_dir=ROOT / "target/debug", tunnel_protocol="tcp", tunnel_port=None):
    with ExitStack() as cleanup:
        work = Path(cleanup.enter_context(tempfile.TemporaryDirectory(dir=ROOT / "target")))
        web, grpc, tunnel = free_ports(3)
        (work / "controller.toml").write_text(f"web_port = {web}\ninternal_port = {grpc}\n")
        env = {**os.environ, "JWT_SECRET": secrets.token_hex(32), "RUST_LOG": "warn"}

        def spawn(binary, *args):
            # Keep tests in the foreground even on hosts with installed systemd services.
            if sys.platform == "linux" and binary in ("node", "client"):
                args = (*args, "--service-name", f"oxiproxy-test-{binary}-{os.getpid()}")
            process = subprocess.Popen([bin_dir / binary, "start", *args],
                                       cwd=work, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
            cleanup.callback(stop, process)

        def api(method, path, data=None, token=None, expected=200):
            headers = {"Authorization": f"Bearer {token}"} if token else {}
            status, body = request(web, method, "/api" + path, data, headers)
            assert status == expected, f"{method} {path} expected {expected}, got {status}"
            result = json.loads(body)
            assert result["success"] == (expected == 200)
            return result["data"]

        spawn("controller")
        wait_until(lambda: request(web, "GET", "/")[0] == 200)
        password = re.search(r"密码: (\S+)", (work / "data/admin_password.txt").read_text())[1]
        admin = api("POST", "/auth/login", {"username": "admin", "password": password})["token"]
        credentials = {"username": "owner", "password": secrets.token_urlsafe(20)}
        user = api("POST", "/users", {**credentials, "max_port_count": 3, "max_client_count": 1,
                                      "traffic_quota_gb": 1}, admin)
        owner = api("POST", "/auth/login", credentials)["token"]
        client = api("POST", "/clients", {"name": "test-client"}, owner)
        node = api("POST", "/nodes", {"name": "test-node", "url": "http://127.0.0.1",
                   "tunnelAddr": "127.0.0.1", "tunnelPort": tunnel_port or tunnel, "tunnelProtocol": tunnel_protocol,
                   "nodeType": "shared", "maxProxyCount": 3}, admin)
        url = f"http://127.0.0.1:{grpc}"
        spawn("node", "--controller-url", url, "--token", node["secret"], "--protocol", tunnel_protocol)
        wait_until(lambda: api("GET", "/nodes", token=owner)[0]["isOnline"])
        spawn("client", "--controller-url", url, "--token", client["token"])
        wait_until(lambda: api("GET", "/clients", token=owner)[0]["is_online"])
        yield work, web, api, admin, owner, user["id"], client["id"], node["id"]


def main():
    with stack() as (work, _, api, admin, owner, user_id, client_id, node_id), ExitStack() as cleanup:
        cert, key = work / "cert.pem", work / "key.pem"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-subj", "/CN=app.test", "-addext", "subjectAltName=DNS:app.test",
                        "-keyout", key, "-out", cert], check=True, stderr=subprocess.DEVNULL)
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(cert, key)
        verify = ssl.create_default_context(cafile=cert)
        plain, secure = origin("http"), origin("https", tls)
        for server in [plain, secure]:
            cleanup.callback(server.server_close)
            cleanup.callback(server.shutdown)

        entry, encrypted = free_ports(2)
        path = "/proxies/http-https"
        base = {"name": "web", "domain": "App.Test.", "nodeId": node_id}
        tunnel = {**base, "client_id": str(client_id), "localIP": "127.0.0.1",
                  "http": {"remotePort": entry, "localPort": plain.server_port},
                  "https": {"remotePort": encrypted, "localPort": secure.server_port}}
        direct = {**base, "domain": "*.TEST.",
                  "http": {"remotePort": entry, "upstreamUrl": f"http://127.0.0.1:{plain.server_port}"},
                  "https": {"remotePort": encrypted, "upstreamUrl": f"https://127.0.0.1:{secure.server_port}"}}

        def check_http():
            status, body = request(entry, "GET", "/", headers={"Host": "app.test"})
            return status == 200 and json.loads(body)["origin"] == "http"

        def check_tls():
            with socket.create_connection(("127.0.0.1", encrypted), timeout=5) as sock:
                with verify.wrap_socket(sock, server_hostname="app.test") as stream:
                    stream.sendall(b"GET / HTTP/1.1\r\nHost: app.test\r\nConnection: close\r\n\r\n")
                    response = http.client.HTTPResponse(stream)
                    response.begin()
                    assert response.status == 200 and json.loads(response.read())["origin"] == "https"

        api("POST", path, tunnel, expected=401)
        api("POST", path, {**tunnel, "https": {**tunnel["https"], "remotePort": entry}}, owner, 400)
        api("POST", path, {**direct, "https": {**direct["https"], "upstreamUrl": "http://app.test"}}, owner, 400)
        api("POST", path, {**tunnel, "https": direct["https"]}, owner, 400)
        api("POST", path, {**tunnel, "https": {**tunnel["https"], "localPort": 0}}, owner, 400)
        private = api("POST", "/nodes", {"name": "private", "url": "http://127.0.0.1",
                      "nodeType": "dedicated"}, admin)
        api("POST", path, {**direct, "nodeId": private["id"]}, owner, 403)
        foreign = api("POST", "/clients", {"name": "foreign-client"}, admin)
        api("POST", path, {**tunnel, "client_id": str(foreign["id"])}, owner, 403)

        # Both quota and port-range failures on the second entry must undo the first insert.
        api("PUT", f"/users/{user_id}", {"max_port_count": 1}, admin)
        assert api("GET", f"/users/{user_id}/quota-info", token=owner)["max_port_count"] == 1
        api("POST", path, tunnel, owner, 403)
        api("PUT", f"/users/{user_id}", {"max_port_count": 3, "allowed_port_range": str(entry)}, admin)
        api("POST", path, direct, owner, 403)
        api("PUT", f"/users/{user_id}", {"allowed_port_range": ""}, admin)
        assert api("GET", "/proxies", token=admin) == []

        # A real bind failure on HTTPS must release the already-started HTTP listener.
        api("POST", path, {**tunnel, "https": {**tunnel["https"], "remotePort": secure.server_port}}, owner, 409)
        assert api("GET", "/proxies", token=admin) == []
        with socket.socket() as probe:
            probe.bind(("0.0.0.0", entry))

        for config, domain in [(direct, "*.test"), (tunnel, "app.test")]:
            pair = api("POST", path, config, owner)
            assert [p["type"] for p in pair] == ["http", "https"]
            assert [p["name"] for p in pair] == ["web-http", "web-https"]
            assert [p["remotePort"] for p in pair] == [entry, encrypted]
            assert all(p["domain"] == domain and p["groupId"] is None and p["enabled"] for p in pair)
            assert all(p["client_id"] == config.get("client_id") for p in pair)
            wait_until(check_http)
            check_tls()
            # Only one node slot left, even for the administrator.
            api("POST", path, {**config, "domain": "other.test"}, admin, 403)
            api("DELETE", f"/proxies/{pair[0]['id']}", token=owner)
            # The existing HTTPS entry conflicts with only the second half of this request.
            api("POST", path, config, owner, 409)
            assert [p["id"] for p in api("GET", "/proxies", token=owner)] == [pair[1]["id"]]
            check_tls()
            api("DELETE", f"/proxies/{pair[1]['id']}", token=owner)
        assert api("GET", "/proxies", token=admin) == []
        print("PASS: HTTP + HTTPS via Client and direct routes, TLS passthrough, ownership, quotas and rollback")


if __name__ == "__main__":
    main()
