#!/usr/bin/env python3
"""Hot-switch a live Client tunnel. Run after building the dashboard and cargo build --workspace."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import json
import socket

from direct_proxy_e2e import http as request, origin, wait_until
from http_https_proxy_e2e import free_ports, stack


def main():
    with stack() as (_, _, api, admin, owner, _, client_id, node_id), ExitStack() as cleanup:
        server = origin("tunnel")
        cleanup.callback(server.server_close)
        cleanup.callback(server.shutdown)
        node = f"/nodes/{node_id}"
        entry, = free_ports(1)

        def connected():
            clients = api("GET", node + "/status", token=admin)["connected_clients"]
            if len(clients) == 1 and clients[0]["client_id"] == str(client_id):
                return clients[0]

        def forwarded():
            status, body = request(entry, "GET", "/", headers={"Host": "app.test"})
            return status == 200 and json.loads(body)["origin"] == "tunnel"

        def switch(data, protocol=None):
            previous = wait_until(connected)
            api("PUT", node, data, admin)

            def replaced():
                current = connected()
                return (current and current != previous
                        and (protocol is None or current["protocol"] == protocol))

            wait_until(replaced)
            wait_until(forwarded)

        def free_udp_port():
            with socket.socket(type=socket.SOCK_DGRAM) as udp:
                udp.bind(("0.0.0.0", 0))
                return udp.getsockname()[1]

        port = free_udp_port()
        api("PUT", node, {"tunnelPort": port, "tunnelProtocol": "kcp"}, admin)
        api("POST", "/proxies", {"name": "test", "type": "http", "domain": "app.test",
            "client_id": str(client_id), "nodeId": node_id, "localIP": "127.0.0.1",
            "localPort": server.server_port, "remotePort": entry}, owner)
        wait_until(forwarded)
        assert wait_until(connected)["protocol"] == "kcp"

        # Both protocols must take over the very same live UDP port.
        switch({"tunnelProtocol": "quic"}, "quic")
        switch({"tunnelProtocol": "kcp"}, "kcp")
        switch({"kcpConfig": '{"interval":20}'}, "kcp")
        switch({"tunnelPort": free_udp_port()}, "kcp")
        with socket.socket(type=socket.SOCK_DGRAM) as released:
            released.bind(("0.0.0.0", port))

        # Partial edits must be applied on top of one another, even when they overlap.
        new_port = free_udp_port()
        with ThreadPoolExecutor(max_workers=2) as pool:
            changes = [{"tunnelPort": new_port}, {"tunnelProtocol": "quic"}]
            list(pool.map(lambda data: api("PUT", node, data, admin), changes))
        saved = api("GET", node, token=admin)
        assert (saved["tunnelPort"], saved["tunnelProtocol"]) == (new_port, "quic")
        wait_until(lambda: (connected() or {}).get("protocol") == "quic")
        wait_until(forwarded)

        tcp_port, = free_ports(1)
        switch({"tunnelProtocol": "tcp", "tunnelPort": tcp_port})
        switch({"tunnelAddr": "127.0.0.2"})
        stable = wait_until(connected)
        api("PUT", node, {"name": "renamed", "tunnelPort": tcp_port}, admin)
        api("PUT", node, {"tunnelPort": 65536}, admin, 400)
        api("PUT", node, {"tunnelPort": server.server_port}, admin, 409)
        assert api("GET", node, token=admin)["tunnelPort"] == tcp_port
        assert connected() == stable
        assert forwarded()
        print("PASS: live KCP/QUIC/TCP forwarding, KCP options, address, port and failed bind")


if __name__ == "__main__":
    main()
