//! Quinn 0.11 根据拥塞窗口控制发包间隔。在限制 UDP 突发流量的链路上，
//! 密集到达的 ACK 会使 BBR 高估可用带宽。用 CUBIC 给 BBR 的窗口设置上限。

use quinn::congestion::{Bbr, BbrConfig, Controller, ControllerFactory, Cubic, CubicConfig};
use quinn_proto::RttEstimator;
use std::any::Any;
use std::sync::Arc;
use std::time::{Duration, Instant};

// 初始窗口沿用 Quinn CUBIC 的 10 个 1200 字节报文，防止刚建连就突发 200 个包。
pub(super) fn bbr_config() -> BbrConfig {
    let mut config = BbrConfig::default();
    config.initial_window(12_000);
    config
}

pub(super) struct GuardedBbr;

impl ControllerFactory for GuardedBbr {
    fn build(self: Arc<Self>, now: Instant, mtu: u16) -> Box<dyn Controller> {
        Box::new(Guarded::new(now, mtu))
    }
}

#[derive(Clone)]
struct Guarded {
    bbr: Bbr,
    cubic: Cubic,
    // 建连时同步更新两个控制器，但先用 CUBIC，避免短传输受 BBR 初次 RTT 探测影响。
    // 从第一次丢包或 ECN 开始，对当前路径持续取两个窗口中较小的一个。
    congestion_seen: bool,
    excess_loss: u64,
    last_probe: Instant,
    mtu: u64,
}

impl Guarded {
    fn new(now: Instant, mtu: u16) -> Self {
        Self {
            bbr: Bbr::new(Arc::new(bbr_config()), mtu),
            cubic: Cubic::new(Arc::new(CubicConfig::default()), now, mtu),
            congestion_seen: false,
            excess_loss: 0,
            last_probe: now,
            mtu: mtu.into(),
        }
    }

    fn allow_growth(&mut self, now: Instant, rtt: Duration, min_rtt: Duration) -> bool {
        // 上限紧跟 BBR。排队时每秒只允许一次增长探测，避免路径时延变化后窗口永久停滞。
        let queueing = rtt > min_rtt + (min_rtt / 4).max(Duration::from_millis(6));
        if (self.congestion_seen
            && self.cubic.window() > self.bbr.window().saturating_add(self.mtu))
            || (queueing && now.saturating_duration_since(self.last_probe) < Duration::from_secs(1))
        {
            return false;
        }
        self.last_probe = now;
        true
    }

    fn on_delivery(&mut self, bytes: u64) {
        // 仅按实际确认的字节抵扣丢包，空闲时间不改变丢包判断。
        self.excess_loss = self.excess_loss.saturating_sub(bytes / 20);
    }
}

impl Controller for Guarded {
    fn on_sent(&mut self, now: Instant, bytes: u64, last: u64) {
        self.bbr.on_sent(now, bytes, last);
    }

    fn on_ack(
        &mut self,
        now: Instant,
        sent: Instant,
        bytes: u64,
        app_limited: bool,
        rtt: &RttEstimator,
    ) {
        self.on_delivery(bytes);
        self.bbr.on_ack(now, sent, bytes, app_limited, rtt);
        if !app_limited && self.allow_growth(now, rtt.get(), rtt.min()) {
            self.cubic.on_ack(now, sent, bytes, app_limited, rtt);
        }
    }

    fn on_end_acks(
        &mut self,
        now: Instant,
        in_flight: u64,
        app_limited: bool,
        largest: Option<u64>,
    ) {
        self.bbr.on_end_acks(now, in_flight, app_limited, largest);
    }

    fn on_congestion_event(&mut self, now: Instant, sent: Instant, persistent: bool, bytes: u64) {
        self.bbr.on_congestion_event(now, sent, persistent, bytes);
        self.congestion_seen = true;
        self.excess_loss = self.excess_loss.saturating_add(bytes);
        // 一次 GSO 批量发送可包含 10 个包。为孤立丢包留出余量，累计损失超出
        // 已确认数据的 5% 并达到阈值时收缩上限。持续拥塞和 ECN（bytes == 0）立即响应。
        let threshold = (self.window() / 20).max(16 * self.mtu);
        if persistent || bytes == 0 || self.excess_loss >= threshold {
            self.excess_loss = self.excess_loss.min(threshold);
            self.cubic.on_congestion_event(now, sent, persistent, bytes);
        }
    }

    fn on_mtu_update(&mut self, mtu: u16) {
        self.mtu = mtu.into();
        self.bbr.on_mtu_update(mtu);
        self.cubic.on_mtu_update(mtu);
    }

    fn window(&self) -> u64 {
        if self.congestion_seen {
            self.bbr.window().min(self.cubic.window())
        } else {
            self.cubic.window()
        }
    }

    fn initial_window(&self) -> u64 {
        self.cubic.initial_window().min(self.bbr.initial_window())
    }

    fn clone_box(&self) -> Box<dyn Controller> {
        Box::new(self.clone())
    }

    fn into_any(self: Box<Self>) -> Box<dyn Any> {
        Box::new(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn isolated_batch_loss_recovers_but_sustained_loss_reduces_the_window() {
        let now = Instant::now();
        let mut state = Guarded::new(now, 1200);
        assert!(!state.congestion_seen);
        assert_eq!(state.initial_window(), 12_000);
        assert_eq!(state.window(), state.initial_window());
        state.on_congestion_event(now, now, false, 12_000);
        assert_eq!(state.window(), state.initial_window());
        assert!(state.congestion_seen);
        state.on_delivery(240_000);
        state.on_congestion_event(now, now, false, 12_000);
        assert_eq!(state.window(), state.initial_window());
        state.on_congestion_event(now, now, false, 12_000);
        assert!(state.window() < state.initial_window());
        assert_eq!(state.clone_box().window(), state.window());
    }

    #[test]
    fn ecn_and_persistent_congestion_bypass_loss_threshold() {
        let now = Instant::now();
        for (persistent, lost) in [(false, 0), (true, 1200)] {
            let mut state = Arc::new(GuardedBbr).build(now, 1200);
            state.on_mtu_update(1452);
            state.on_congestion_event(now, now, persistent, lost);
            assert!(state.window() < state.initial_window());
            assert!(state.window() >= 2 * 1452);
        }
    }

    #[test]
    fn queueing_limits_growth_without_permanently_freezing_the_window() {
        let now = Instant::now();
        let mut state = Guarded::new(now, 1200);
        let baseline = Duration::from_millis(20);
        let queued = Duration::from_millis(50);
        assert!(state.allow_growth(now, baseline, baseline));
        assert!(!state.allow_growth(now + baseline, queued, baseline));
        let later = now + Duration::from_secs(1);
        assert!(state.allow_growth(later, queued, baseline));
        assert!(!state.allow_growth(later + baseline, queued, baseline));
        assert!(state.allow_growth(later + baseline, baseline, baseline));
    }
}
