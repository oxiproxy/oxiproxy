use super::*;
use common::protocol::client_config::ProxyInfo;
use common::tunnel::{TcpTunnelConnection, TunnelConnection};
use tokio::net::TcpListener;
use tokio::time::timeout;

fn group(protocol: TunnelProtocol) -> ServerProxyGroup {
    ServerProxyGroup {
        node_id: 1,
        server_addr: "127.0.0.1".into(),
        server_port: 17000,
        protocol,
        kcp: None,
        proxies: vec![],
        cert_fingerprints: vec!["first".into(), "second".into()],
    }
}

#[test]
fn only_effective_transport_settings_change_the_connection() {
    let config = |group| TunnelConfig::from_group(group).unwrap();
    let mut quic = group(TunnelProtocol::Quic);
    let original = config(quic.clone());
    quic.kcp = Some(KcpConfig::default());
    quic.cert_fingerprints.reverse();
    assert_eq!(config(quic.clone()), original);
    quic.cert_fingerprints.pop();
    assert_ne!(config(quic), original);

    let mut kcp = group(TunnelProtocol::Kcp);
    let original = config(kcp.clone());
    kcp.kcp = Some(KcpConfig::default());
    kcp.cert_fingerprints.clear();
    assert_eq!(config(kcp.clone()), original);
    kcp.kcp.as_mut().unwrap().resend += 1;
    assert_ne!(config(kcp), original);
}

#[tokio::test]
async fn replaces_only_changed_or_terminated_tasks() {
    let mut manager = ConnectionManager::new("test".into(), LogCollector::new(10));
    let mut first = group(TunnelProtocol::Kcp);
    let mut other = group(TunnelProtocol::Tcp);
    other.node_id = 2;
    manager.reconcile(vec![first.clone(), other.clone()]).await;
    let task = |m: &ConnectionManager, id| m.connections[&id].handle.abort_handle();
    let initial = task(&manager, 1);
    let unchanged = task(&manager, 2);

    first.proxies.push(ProxyInfo {
        proxy_id: 1,
        name: "test".into(),
        proxy_type: "tcp".into(),
        local_ip: "127.0.0.1".into(),
        local_port: 80,
        remote_port: 8080,
        enabled: true,
    });
    manager.reconcile(vec![first.clone(), other.clone()]).await;
    assert_eq!(initial.id(), task(&manager, 1).id());

    first.protocol = TunnelProtocol::Quic;
    manager.reconcile(vec![first.clone(), other.clone()]).await;
    assert!(initial.is_finished());
    let quic = task(&manager, 1);

    first.server_addr = "127.0.0.2".into();
    manager.reconcile(vec![first.clone(), other.clone()]).await;
    assert!(quic.is_finished());
    let moved = task(&manager, 1);

    first.server_port += 1;
    manager.reconcile(vec![first.clone(), other.clone()]).await;
    assert!(moved.is_finished());
    assert_eq!(unchanged.id(), task(&manager, 2).id());

    let stopped = task(&manager, 1);
    stopped.abort();
    tokio::task::yield_now().await;
    assert!(stopped.is_finished());
    manager.reconcile(vec![first]).await;
    assert!(unchanged.is_finished());
    assert_ne!(stopped.id(), task(&manager, 1).id());
    manager.reconcile(vec![]).await;
    assert!(manager.connections.is_empty());
}

#[tokio::test]
async fn cancelling_a_tunnel_also_cancels_an_unanswered_heartbeat() {
    timeout(Duration::from_secs(3), async {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut server = group(TunnelProtocol::Tcp);
        server.server_port = listener.local_addr().unwrap().port();
        let mut manager = ConnectionManager::new("test".into(), LogCollector::new(10));
        manager.reconcile(vec![server]).await;
        let (stream, peer) = listener.accept().await.unwrap();
        let conn = TcpTunnelConnection::new(stream, peer, false);
        let mut token = [0; 6];
        conn.accept_uni()
            .await
            .unwrap()
            .read_exact(&mut token)
            .await
            .unwrap();
        assert_eq!(&token, b"\x00\x04test");

        let (_send, mut recv) = conn.accept_bi().await.unwrap();
        let mut ping = [0];
        recv.read_exact(&mut ping).await.unwrap();
        assert_eq!(&ping, b"h");
        // Removing the node must close the socket without waiting for the 15s timeout.
        manager.reconcile(vec![]).await;
        assert!(conn.accept_bi().await.is_err());
    })
    .await
    .unwrap();
}
