//! 统一处理节点注册、重连和在线配置更新时的隧道监听。

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{ensure, Context, Result};
use common::{KcpListener, TcpTunnelListener};
use quinn::Endpoint;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;
use tokio::time::{sleep, Instant};
use tracing::{error, info};

use crate::server::proxy_server::ProxyServer;

pub struct TunnelManager {
    proxy_server: Arc<ProxyServer>,
    current: Mutex<Option<RunningTunnel>>,
}

struct RunningTunnel {
    protocol: String,
    port: u16,
    handle: JoinHandle<Result<()>>,
    quic: Option<Endpoint>,
}

impl RunningTunnel {
    async fn stop(self) {
        self.handle.abort();
        let _ = self.handle.await;
        // 停止 accept 后已有 QUIC 连接仍会持有 UDP 端口。
        if let Some(endpoint) = self.quic {
            endpoint.close(0u32.into(), b"tunnel configuration changed");
        }
    }
}

impl TunnelManager {
    pub fn new(proxy_server: Arc<ProxyServer>) -> Self {
        Self {
            proxy_server,
            current: Mutex::new(None),
        }
    }

    pub async fn configure(&self, protocol: &str, port: Option<u32>) -> Result<()> {
        ensure!(matches!(protocol, "quic" | "kcp" | "tcp"), "无效的隧道协议");
        let mut current = self.current.lock().await;
        let port = match port {
            Some(port) => u16::try_from(port).context("无效的隧道端口")?,
            None => current.as_ref().context("缺少隧道端口")?.port,
        };
        ensure!(port != 0, "无效的隧道端口");

        if let Some(old) = current.as_ref() {
            if old.protocol == protocol && old.port == port && !old.handle.is_finished() {
                return Ok(());
            }
            info!(
                "隧道监听变更: {}:{} -> {}:{}",
                old.protocol, old.port, protocol, port
            );
        }

        // KCP 与 QUIC 共用同一 UDP 端口时，必须先释放旧套接字。
        // 其余情况先绑定新端口，绑定失败时保留原监听。
        let reuse_udp = current
            .as_ref()
            .is_some_and(|old| old.port == port && old.protocol != "tcp" && protocol != "tcp");
        let next = if reuse_udp {
            let old = current.take().unwrap();
            let previous = old.protocol.clone();
            old.stop().await;
            match self.bind_after_close(protocol, port).await {
                Ok(next) => next,
                Err(err) => {
                    match self.bind(&previous, port).await {
                        Ok(restored) => *current = Some(restored),
                        Err(e) => error!("恢复原隧道监听失败: {}", e),
                    }
                    return Err(err);
                }
            }
        } else {
            self.bind(protocol, port).await?
        };
        if let Some(old) = current.replace(next) {
            old.stop().await;
        }
        Ok(())
    }

    async fn bind_after_close(&self, protocol: &str, port: u16) -> Result<RunningTunnel> {
        // QUIC 关闭后仍有短暂的排空期，KCP 也在后台异步释放会话。
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            match self.bind(protocol, port).await {
                Err(e)
                    if Instant::now() < deadline
                        && e.downcast_ref::<std::io::Error>()
                            .is_some_and(|io| io.kind() == std::io::ErrorKind::AddrInUse) =>
                {
                    sleep(Duration::from_millis(50)).await;
                }
                result => return result,
            }
        }
    }

    async fn bind(&self, protocol: &str, port: u16) -> Result<RunningTunnel> {
        let addr = SocketAddr::from(([0, 0, 0, 0], port));
        let server = self.proxy_server.clone();
        let mut quic = None;
        // 绑定成功后才应答 Controller，避免客户端向尚未就绪的端口建连。
        let handle = match protocol {
            "kcp" => {
                let listener = KcpListener::new(addr, None).await?;
                tokio::spawn(async move { server.run_kcp(listener).await })
            }
            "tcp" => {
                let listener = TcpTunnelListener::new(addr).await?;
                tokio::spawn(async move { server.run_tcp(listener).await })
            }
            "quic" => {
                let endpoint = server.bind_quic(addr).await?;
                quic = Some(endpoint.clone());
                tokio::spawn(async move { server.run_quic(&endpoint).await })
            }
            _ => anyhow::bail!("无效的隧道协议"),
        };
        info!("{} 隧道已监听: {}", protocol, addr);
        Ok(RunningTunnel {
            protocol: protocol.into(),
            port,
            handle,
            quic,
        })
    }
}
