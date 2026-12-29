//! 客户端和节点共用的 QUIC 传输和 UDP 缓冲区配置。

use super::quic_congestion::{bbr_config, GuardedBbr};
use anyhow::Result;
use quinn::{congestion::CubicConfig, Endpoint, ServerConfig, TransportConfig};
use socket2::SockRef;
use std::net::{SocketAddr, UdpSocket};
use std::sync::Arc;
use std::time::Duration;

const MIB: u32 = 1024 * 1024;
// 200 Mbps、100 ms 的链路，单流就需要约 2.5 MB 在途数据。
// 预留多个并发流的空间，同时限制每条连接的收发窗口。
const STREAM_WINDOW: u32 = 8 * MIB;
const CONNECTION_WINDOW: u32 = 32 * MIB;
const SOCKET_BUFFER: usize = (4 * MIB) as usize;

#[derive(Debug, PartialEq, Eq)]
enum Congestion {
    Auto,
    Cubic,
    Bbr,
}

impl Congestion {
    fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "" | "auto" => Self::Auto,
            "bbr" => Self::Bbr,
            "cubic" => Self::Cubic,
            _ => {
                tracing::warn!("未知的 OXIPROXY_QUIC_CC，使用 CUBIC");
                Self::Cubic
            }
        }
    }
}

pub(super) fn transport(
    max_uni_streams: u32,
    keep_alive: u64,
    idle_timeout: u64,
) -> Result<TransportConfig> {
    let mut config = TransportConfig::default();
    config
        .max_concurrent_uni_streams(max_uni_streams.into())
        .keep_alive_interval(Some(Duration::from_secs(keep_alive)))
        .max_idle_timeout(Some(Duration::from_secs(idle_timeout).try_into()?))
        .stream_receive_window(STREAM_WINDOW.into())
        .receive_window(CONNECTION_WINDOW.into())
        .send_window(CONNECTION_WINDOW.into());

    let mode = Congestion::parse(&std::env::var("OXIPROXY_QUIC_CC").unwrap_or_default());
    match mode {
        Congestion::Auto => {
            config.congestion_controller_factory(Arc::new(GuardedBbr));
        }
        Congestion::Bbr => {
            config.congestion_controller_factory(Arc::new(bbr_config()));
        }
        Congestion::Cubic => {
            config.congestion_controller_factory(Arc::new(CubicConfig::default()));
        }
    }
    tracing::info!(
        "QUIC CC={mode:?} 单流窗口={} MiB 连接窗口={} MiB",
        STREAM_WINDOW / MIB,
        CONNECTION_WINDOW / MIB
    );
    Ok(config)
}

pub(super) fn endpoint(addr: SocketAddr, server: Option<ServerConfig>) -> Result<Endpoint> {
    let socket = UdpSocket::bind(addr)?;
    socket.set_nonblocking(true)?;
    let udp = SockRef::from(&socket);
    // 内核可能限制或拒绝增大缓冲区，此时沿用系统实际值。
    if udp.recv_buffer_size().unwrap_or(0) < SOCKET_BUFFER {
        if let Err(e) = udp.set_recv_buffer_size(SOCKET_BUFFER) {
            tracing::warn!("无法增大 QUIC UDP 接收缓冲区: {}", e);
        }
    }
    if udp.send_buffer_size().unwrap_or(0) < SOCKET_BUFFER {
        if let Err(e) = udp.set_send_buffer_size(SOCKET_BUFFER) {
            tracing::warn!("无法增大 QUIC UDP 发送缓冲区: {}", e);
        }
    }
    tracing::debug!(
        "QUIC UDP 缓冲区 recv={:?} send={:?}",
        udp.recv_buffer_size().ok(),
        udp.send_buffer_size().ok()
    );
    let runtime = quinn::default_runtime().ok_or_else(|| anyhow::anyhow!("QUIC 需要异步运行时"))?;
    Ok(Endpoint::new(Default::default(), server, socket, runtime)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn congestion_mode_defaults_and_overrides() {
        assert_eq!(Congestion::parse(""), Congestion::Auto);
        assert_eq!(Congestion::parse("auto"), Congestion::Auto);
        assert_eq!(Congestion::parse(" BBR "), Congestion::Bbr);
        assert_eq!(Congestion::parse("cubic"), Congestion::Cubic);
        assert_eq!(Congestion::parse("invalid"), Congestion::Cubic);
    }

    #[tokio::test]
    async fn endpoint_preserves_bind_errors_for_live_protocol_switches() {
        let addr = SocketAddr::from(([127, 0, 0, 1], 0));
        let listener = UdpSocket::bind(addr).unwrap();
        let error = endpoint(listener.local_addr().unwrap(), None).unwrap_err();
        assert_eq!(
            error.downcast_ref::<std::io::Error>().unwrap().kind(),
            std::io::ErrorKind::AddrInUse
        );
    }
}
