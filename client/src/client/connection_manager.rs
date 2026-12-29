//! 根据 Controller 下发的代理分组维护每个节点的隧道。

use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::task::JoinHandle;
use tracing::{error, info, warn};

use common::protocol::client_config::ServerProxyGroup;
use common::utils::ReconnectBackoff;
use common::{
    CertVerificationMode, KcpConfig, KcpConnector, QuicConnector, TcpTunnelConnector,
    TunnelConnector, TunnelProtocol,
};

use crate::client::connector;
use crate::client::log_collector::LogCollector;

#[cfg(test)]
#[path = "connection_manager_tests.rs"]
mod tests;

/// 只比较实际用于建连的参数。代理列表由节点独立管理。
#[derive(Clone, Debug, PartialEq, Eq)]
struct TunnelConfig {
    addr: SocketAddr,
    protocol: TunnelProtocol,
    kcp: Option<KcpConfig>,
    cert_fingerprints: HashSet<String>,
}

impl TunnelConfig {
    fn from_group(group: ServerProxyGroup) -> anyhow::Result<Self> {
        let addr = format!("{}:{}", group.server_addr, group.server_port);
        Ok(Self {
            addr: addr
                .parse()
                .map_err(|_| anyhow::anyhow!("地址无效 ({addr})"))?,
            protocol: group.protocol,
            kcp: (group.protocol == TunnelProtocol::Kcp).then(|| group.kcp.unwrap_or_default()),
            cert_fingerprints: if group.protocol == TunnelProtocol::Quic {
                group.cert_fingerprints.into_iter().collect()
            } else {
                HashSet::new()
            },
        })
    }

    fn connector(&self) -> anyhow::Result<Arc<dyn TunnelConnector>> {
        match self.protocol {
            TunnelProtocol::Quic => {
                let verification = if self.cert_fingerprints.is_empty() {
                    CertVerificationMode::SkipVerification
                } else {
                    CertVerificationMode::Fingerprint(self.cert_fingerprints.clone())
                };
                Ok(Arc::new(QuicConnector::new(verification)?))
            }
            TunnelProtocol::Kcp => Ok(Arc::new(KcpConnector::new(self.kcp.clone()))),
            TunnelProtocol::Tcp => Ok(Arc::new(TcpTunnelConnector::new())),
        }
    }
}

struct ServerConnection {
    config: TunnelConfig,
    handle: JoinHandle<()>,
}

pub struct ConnectionManager {
    connections: HashMap<i64, ServerConnection>,
    token: String,
    log_collector: LogCollector,
}

impl ConnectionManager {
    pub fn new(token: String, log_collector: LogCollector) -> Self {
        Self {
            connections: HashMap::new(),
            token,
            log_collector,
        }
    }

    pub async fn reconcile(&mut self, server_groups: Vec<ServerProxyGroup>) {
        let new_node_ids: HashSet<i64> = server_groups.iter().map(|g| g.node_id).collect();
        let removed: Vec<_> = self
            .connections
            .keys()
            .filter(|id| !new_node_ids.contains(id))
            .copied()
            .collect();
        for node_id in removed {
            self.disconnect(node_id).await;
        }

        for group in server_groups {
            let node_id = group.node_id;
            let proxy_count = group.proxies.len();
            let config = match TunnelConfig::from_group(group) {
                Ok(config) => config,
                Err(e) => {
                    error!("节点 #{} {}", node_id, e);
                    self.disconnect(node_id).await;
                    continue;
                }
            };
            if let Some(conn) = self.connections.get(&node_id) {
                if conn.handle.is_finished() {
                    warn!("节点 #{} 连接任务已结束，重新连接", node_id);
                } else if conn.config == config {
                    continue;
                } else if conn.config.protocol != config.protocol || conn.config.addr != config.addr
                {
                    info!(
                        "节点 #{} 隧道变更: {} {} -> {} {}",
                        node_id,
                        conn.config.protocol,
                        conn.config.addr,
                        config.protocol,
                        config.addr
                    );
                } else if conn.config.cert_fingerprints != config.cert_fingerprints {
                    info!("节点 #{} 证书指纹已更新，使用新指纹重连", node_id);
                } else {
                    info!("节点 #{} KCP 参数已更新，重新连接", node_id);
                }
                self.disconnect(node_id).await;
            }

            info!(
                "连接到节点 #{} ({}), 协议: {:?}, 代理数: {}",
                node_id, config.addr, config.protocol, proxy_count
            );
            let handle = tokio::spawn(maintain_connection(
                node_id,
                config.clone(),
                self.token.clone(),
                self.log_collector.clone(),
            ));
            self.connections
                .insert(node_id, ServerConnection { config, handle });
        }
    }

    async fn disconnect(&mut self, node_id: i64) {
        if let Some(conn) = self.connections.remove(&node_id) {
            info!("断开节点 #{} 连接", node_id);
            // 同时取消建连、心跳或退避等待，旧任务退出后再启动新任务。
            conn.handle.abort();
            let _ = conn.handle.await;
        }
    }
}

async fn maintain_connection(
    node_id: i64,
    config: TunnelConfig,
    token: String,
    log_collector: LogCollector,
) {
    let mut backoff = ReconnectBackoff::default_params();
    loop {
        let start = Instant::now();
        let result = match config.connector() {
            Ok(connector) => {
                connector::connect_once(connector, config.addr, &token, log_collector.clone()).await
            }
            Err(e) => Err(e),
        };
        if let Err(e) = result {
            error!("节点 #{} 连接错误: {}", node_id, e);
        }
        if start.elapsed() >= Duration::from_secs(30) {
            backoff.reset();
        }
        let delay = backoff.next_delay();
        warn!(
            "节点 #{} 连接断开，{:.1}s 后重连...",
            node_id,
            delay.as_secs_f32()
        );
        tokio::time::sleep(delay).await;
    }
}
