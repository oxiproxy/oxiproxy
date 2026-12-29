#!/usr/bin/env python3
"""Check both directions over a real QUIC tunnel. Bandwidth is reported, never asserted.

Build the dashboard and run cargo build --workspace first. For throughput measurements
use cargo build --release --workspace, then run this script with --bin-dir target/release.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import hashlib
import os
from pathlib import Path
import socket
import socketserver
import threading
import time

from direct_proxy_e2e import ROOT, wait_until
from http_https_proxy_e2e import free_ports, stack


def send_file(sock, payload):
    view = memoryview(payload)
    for pos in range(0, len(view), 65536):
        sock.sendall(view[pos:pos + 65536])
    sock.shutdown(socket.SHUT_WR)


def receive_file(sock):
    digest = hashlib.sha256()
    size = 0
    previous = time.monotonic()
    worst = 0
    while data := sock.recv(65536):
        now = time.monotonic()
        worst = max(worst, now - previous)
        previous = now
        size += len(data)
        digest.update(data)
    return digest.digest(), size, worst


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin-dir", type=Path, default=ROOT / "target/debug")
    parser.add_argument("--mib", type=int, default=12, help="MiB per stream")
    parser.add_argument("--tunnel-port", type=int, help="fixed UDP port for a traffic shaper")
    args = parser.parse_args()
    if not 1 <= args.mib <= 256:
        parser.error("--mib must be between 1 and 256")
    payload = os.urandom(1024 * 1024 * args.mib)
    expected = hashlib.sha256(payload).digest()

    class Backend(socketserver.BaseRequestHandler):
        def handle(self):
            self.request.settimeout(15)
            mode = self.request.recv(1)
            if mode == b"D":
                send_file(self.request, payload)
            elif mode == b"U":
                digest, _, _ = receive_file(self.request)
                send_file(self.request, digest)

    with ExitStack() as cleanup:
        backend = cleanup.enter_context(socketserver.ThreadingTCPServer(("127.0.0.1", 0), Backend))
        threading.Thread(target=backend.serve_forever, daemon=True).start()
        cleanup.callback(backend.shutdown)
        _, _, api, admin, owner, _, client, node = cleanup.enter_context(stack(
            bin_dir=args.bin_dir.resolve(), tunnel_protocol="quic", tunnel_port=args.tunnel_port))
        entry, = free_ports(1)
        api("POST", "/proxies", {"name": "test", "type": "tcp", "client_id": str(client),
            "nodeId": node, "localIP": "127.0.0.1", "localPort": backend.server_address[1],
            "remotePort": entry}, owner)
        def ready():
            status = api("GET", f"/nodes/{node}/status", token=admin)
            return status["active_proxy_count"] == 1 and any(
                c["protocol"] == "quic" and c["client_id"] == str(client)
                for c in status["connected_clients"])

        wait_until(ready)

        def transfer(mode):
            with socket.create_connection(("127.0.0.1", entry), timeout=15) as sock:
                sock.sendall(mode)
                if mode == b"U":
                    send_file(sock, payload)
                    with sock.makefile("rb") as result:
                        assert result.read(33) == expected
                    return 0
                digest, size, worst = receive_file(sock)
                assert size == len(payload) and digest == expected
                return worst

        for modes in ([b"D"], [b"U"], [b"D", b"D", b"U"]):
            start = time.monotonic()
            with ThreadPoolExecutor(len(modes)) as pool:
                worst = max(pool.map(transfer, modes))
            seconds = time.monotonic() - start
            rate = len(modes) * len(payload) * 8 / seconds / 1e6
            gap = f" max download gap {worst * 1000:.1f} ms" if worst else ""
            print(f"PASS: QUIC {b''.join(modes).decode()} {rate:.2f} Mbit/s{gap}")


if __name__ == "__main__":
    main()
