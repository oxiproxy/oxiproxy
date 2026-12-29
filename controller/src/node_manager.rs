//! 多节点管理器
//!
//! 管理多个 agent server 节点的 gRPC 流连接，实现 ProxyControl trait，
//! 根据客户端所属节点自动路由操作到正确的节点。

use std::collections::HashMap;
use std::sync::{Arc, Weak};
use std::time::Duration;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use chrono::Utc;
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, QueryFilter, Set};
use tokio::sync::{mpsc, Mutex, OwnedMutexGuard, RwLock};
use tracing::{info, warn};

use common::grpc::oxiproxy;
use common::grpc::oxiproxy::controller_to_agent_message::Payload as ControllerPayload;
use common::grpc::oxiproxy::agent_server_response::Result as AgentResult;
use common::grpc::pending_requests::PendingRequests;
use common::protocol::control::{
    ConnectedClient, LogEntry, ProxyControl, ServerStatus,
};

use crate::entity::{node, Node};
use crate::migration::get_connection;

/// 单个节点的 gRPC 流连接
struct NodeStream {
    supports_tunnel_port_update: bool,
    tx: mpsc::Sender<Result<oxiproxy::ControllerToAgentMessage, tonic::Status>>,
    pending: PendingRequests<oxiproxy::AgentServerResponse>,
}

/// 多节点管理器
pub struct NodeManager {
    /// node_id -> gRPC 流连接
    streams: RwLock<HashMap<i64, NodeStream>>,
    tunnel_updates: Mutex<HashMap<i64, Weak<Mutex<()>>>>,
}

impl NodeManager {
    pub fn new() -> Self {
        Self {
            streams: RwLock::new(HashMap::new()),
            tunnel_updates: Mutex::new(HashMap::new()),
        }
    }

    /// 从数据库加载节点（gRPC 模式下仅用于初始化，实际连接由 Agent Server 主动发起）
    pub async fn load_nodes(&self) -> Result<()> {
        let db = get_connection().await;
        let all_nodes = Node::find().all(db).await?;
        info!("数据库中有 {} 个节点（等待 gRPC 连接）", all_nodes.len());
        Ok(())
    }

    /// 同一节点的配置读取、推送和保存需要串行，等待节点响应时不持有流表的锁。
    pub async fn lock_tunnel_update(&self, node_id: i64) -> OwnedMutexGuard<()> {
        let lock = {
            let mut locks = self.tunnel_updates.lock().await;
            locks.retain(|_, lock| lock.strong_count() > 0);
            let entry = locks.entry(node_id).or_default();
            entry.upgrade().unwrap_or_else(|| {
                let lock = Arc::new(Mutex::new(()));
                *entry = Arc::downgrade(&lock);
                lock
            })
        };
        lock.lock_owned().await
    }

    /// 注册一个 Agent Server 的 gRPC 流
    pub async fn register_node_stream(
        &self,
        node_id: i64,
        tx: mpsc::Sender<Result<oxiproxy::ControllerToAgentMessage, tonic::Status>>,
        db: &DatabaseConnection,
        supports_tunnel_port_update: bool,
    ) -> Result<()> {
        let stream = NodeStream {
            supports_tunnel_port_update,
            tx,
            pending: PendingRequests::new(),
        };
        let mut streams = self.streams.write().await;
        streams.insert(node_id, stream);
        info!("节点 #{} gRPC 流已注册", node_id);
        // Keep the database write ordered with cleanup and periodic sync.
        Self::persist_online_status(db, node_id, true).await
    }

    /// Only the current session may remove its stream or mark the node offline.
    pub async fn unregister_node_stream(
        &self,
        node_id: i64,
        tx: &mpsc::Sender<Result<oxiproxy::ControllerToAgentMessage, tonic::Status>>,
        db: &DatabaseConnection,
    ) -> Result<()> {
        let mut streams = self.streams.write().await;
        if !streams
            .get(&node_id)
            .is_some_and(|stream| stream.tx.same_channel(tx))
        {
            return Ok(());
        }
        streams.remove(&node_id);
        info!("节点 #{} gRPC 流已移除", node_id);
        Self::persist_online_status(db, node_id, false).await
    }

    async fn persist_online_status(
        db: &DatabaseConnection,
        node_id: i64,
        online: bool,
    ) -> Result<()> {
        let now = Utc::now().naive_utc();
        let mut active = node::ActiveModel {
            id: Set(node_id),
            is_online: Set(online),
            updated_at: Set(now),
            ..Default::default()
        };
        if online {
            active.last_online_at = Set(Some(now));
        }
        active.update(db).await?;
        Ok(())
    }

    /// Use live sessions for API responses, even before periodic persistence.
    pub async fn apply_online_status(&self, nodes: &mut [node::Model]) {
        let streams = self.streams.read().await;
        for node in nodes {
            node.is_online = streams
                .get(&node.id)
                .is_some_and(|stream| !stream.tx.is_closed());
        }
    }

    /// Serialize each status write with registration and session cleanup.
    pub async fn sync_online_status(&self, db: &DatabaseConnection) -> Result<()> {
        let nodes = Node::find().all(db).await?;
        for node in nodes {
            let streams = self.streams.read().await;
            let online = streams
                .get(&node.id)
                .is_some_and(|stream| !stream.tx.is_closed());
            Self::persist_online_status(db, node.id, online).await?;
        }
        Ok(())
    }

    /// 完成一个待处理的请求（由 AgentServerResponse 触发）
    pub async fn complete_pending_request(&self, node_id: i64, response: &oxiproxy::AgentServerResponse) {
        let streams = self.streams.read().await;
        if let Some(stream) = streams.get(&node_id) {
            stream.pending.complete(&response.request_id, response.clone()).await;
        }
    }

    /// 向指定节点发送命令并等待响应
    async fn send_command_and_wait(
        &self,
        node_id: i64,
        payload: ControllerPayload,
    ) -> Result<oxiproxy::AgentServerResponse> {
        let (request_id, rx, tx_clone) = {
            let streams = self.streams.read().await;
            let stream = streams.get(&node_id)
                .ok_or_else(|| anyhow!("节点 #{} 未连接", node_id))?;

            if let ControllerPayload::UpdateProtocol(cmd) = &payload {
                if cmd.tunnel_port.is_some() && !stream.supports_tunnel_port_update {
                    return Err(anyhow!("该节点不支持在线修改隧道端口，请先升级节点"));
                }
            }

            let (request_id, rx) = stream.pending.register().await;
            (request_id, rx, stream.tx.clone())
        };

        // 替换 payload 中的 request_id
        let final_payload = replace_request_id(payload, &request_id);

        let msg = oxiproxy::ControllerToAgentMessage {
            payload: Some(final_payload),
        };

        tx_clone.send(Ok(msg)).await
            .map_err(|_| anyhow!("发送命令到节点 #{} 失败", node_id))?;

        PendingRequests::wait(rx, Duration::from_secs(10)).await
    }

    /// 根据 client_id 查找所属节点 ID
    async fn resolve_node_for_client(&self, client_id: &str) -> Result<Option<i64>> {
        let db = get_connection().await;

        // 查找客户端的第一个启用的代理，并获取其节点ID
        let proxy = crate::entity::Proxy::find()
            .filter(crate::entity::proxy::Column::ClientId.eq(client_id))
            .filter(crate::entity::proxy::Column::Enabled.eq(true))
            .one(db)
            .await?;

        Ok(proxy.and_then(|p| p.node_id))
    }

    async fn proxy_on_node(
        &self,
        client_id: &str,
        proxy_id: i64,
    ) -> Result<crate::entity::proxy::Model> {
        let proxy = crate::entity::Proxy::find_by_id(proxy_id)
            .one(get_connection().await)
            .await?
            .ok_or_else(|| anyhow!("代理 #{} 不存在", proxy_id))?;
        anyhow::ensure!(
            proxy.client_id.as_deref().unwrap_or_default() == client_id,
            "代理与 Client 不匹配"
        );
        anyhow::ensure!(proxy.node_id.is_some(), "代理未关联节点");
        Ok(proxy)
    }

    pub async fn send_direct_snapshot(&self, node_id: i64) -> Result<()> {
        let proxies = crate::entity::Proxy::find()
            .filter(crate::entity::proxy::Column::NodeId.eq(node_id))
            .filter(crate::entity::proxy::Column::ClientId.is_null())
            .filter(crate::entity::proxy::Column::Enabled.eq(true))
            .all(get_connection().await)
            .await?;
        let message = oxiproxy::ControllerToAgentMessage {
            payload: Some(ControllerPayload::SyncDirectProxies(
                oxiproxy::SyncDirectProxiesCommand {
                    proxies: proxies.iter().map(|p| p.config().into()).collect(),
                },
            )),
        };
        let streams = self.streams.read().await;
        let stream = streams.get(&node_id).ok_or_else(|| anyhow!("节点未连接"))?;
        stream
            .tx
            .send(Ok(message))
            .await
            .map_err(|_| anyhow!("同步公网代理失败"))
    }

    /// 获取所有已连接的节点 ID
    pub async fn get_loaded_node_ids(&self) -> Vec<i64> {
        let streams = self.streams.read().await;
        streams
            .iter()
            .filter_map(|(&id, stream)| (!stream.tx.is_closed()).then_some(id))
            .collect()
    }

    /// 获取节点日志
    pub async fn get_node_logs(&self, node_id: i64, lines: u32) -> Result<Vec<LogEntry>> {
        let cmd = ControllerPayload::GetNodeLogs(oxiproxy::GetNodeLogsCommand {
            request_id: String::new(),
            lines,
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::NodeLogs(logs)) => {
                Ok(logs.logs.into_iter().map(|l| LogEntry {
                    timestamp: l.timestamp,
                    level: l.level,
                    message: l.message,
                }).collect())
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    /// 将协议和端口作为一次监听变更下发。
    pub async fn update_tunnel(&self, node_id: i64, protocol: &str, port: Option<u16>) -> Result<()> {
        let cmd = ControllerPayload::UpdateProtocol(oxiproxy::UpdateProtocolCommand {
            request_id: String::new(),
            tunnel_protocol: protocol.to_string(),
            tunnel_port: port.map(u32::from),
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::CommandAck(ack)) => {
                if ack.success {
                    Ok(())
                } else {
                    Err(anyhow!("隧道监听更新失败: {}", ack.error.unwrap_or_default()))
                }
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    pub async fn send_update_speed_limit(&self, node_id: i64, speed_limit: i64) -> Result<()> {
        let cmd = ControllerPayload::UpdateSpeedLimit(oxiproxy::UpdateSpeedLimitCommand {
            request_id: String::new(),
            speed_limit,
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::CommandAck(ack)) => {
                if ack.success {
                    Ok(())
                } else {
                    Err(anyhow!("速度限制更新失败: {}", ack.error.unwrap_or_default()))
                }
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    /// 向节点发送软件更新指令
    pub async fn send_software_update(&self, node_id: i64) -> Result<oxiproxy::SoftwareUpdateResponse> {
        let cmd = ControllerPayload::SoftwareUpdate(oxiproxy::SoftwareUpdateCommand {
            request_id: String::new(),
        });

        // 使用自定义超时（120秒，等待下载）
        let (request_id, rx, tx_clone) = {
            let streams = self.streams.read().await;
            let stream = streams.get(&node_id)
                .ok_or_else(|| anyhow!("节点 #{} 未连接", node_id))?;

            let (request_id, rx) = stream.pending.register().await;
            (request_id, rx, stream.tx.clone())
        };

        let final_payload = replace_request_id(cmd, &request_id);
        let msg = oxiproxy::ControllerToAgentMessage {
            payload: Some(final_payload),
        };

        tx_clone.send(Ok(msg)).await
            .map_err(|_| anyhow!("发送命令到节点 #{} 失败", node_id))?;

        let resp = PendingRequests::wait(rx, Duration::from_secs(120)).await?;

        match resp.result {
            Some(AgentResult::SoftwareUpdate(update_resp)) => Ok(update_resp),
            Some(AgentResult::CommandAck(ack)) if !ack.success => {
                Err(anyhow!("软件更新失败: {}", ack.error.unwrap_or_default()))
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    /// 向节点发送重启指令
    pub async fn send_restart(&self, node_id: i64) -> Result<()> {
        let cmd = ControllerPayload::Restart(oxiproxy::RestartCommand {
            request_id: String::new(),
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::CommandAck(ack)) => {
                if ack.success {
                    Ok(())
                } else {
                    Err(anyhow!("重启失败: {}", ack.error.unwrap_or_default()))
                }
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    /// 向节点推送证书更新
    pub async fn push_certificate_update(
        &self,
        node_id: i64,
        certificate: oxiproxy::NodeCertificate,
    ) -> Result<()> {
        info!("🔄 向节点 #{} 推送证书更新", node_id);

        let cmd = ControllerPayload::UpdateCertificate(oxiproxy::UpdateCertificateCommand {
            request_id: String::new(),
            certificate: Some(certificate),
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::UpdateCertificate(update_resp)) => {
                if update_resp.success {
                    info!("✅ 节点 #{} 证书更新成功", node_id);
                    Ok(())
                } else {
                    Err(anyhow!("证书更新失败: {}", update_resp.error.unwrap_or_default()))
                }
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }
}

/// 替换 payload 中的 request_id
fn replace_request_id(payload: ControllerPayload, request_id: &str) -> ControllerPayload {
    match payload {
        ControllerPayload::StartProxy(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::StartProxy(cmd)
        }
        ControllerPayload::StopProxy(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::StopProxy(cmd)
        }
        ControllerPayload::GetStatus(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::GetStatus(cmd)
        }
        ControllerPayload::GetClientLogs(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::GetClientLogs(cmd)
        }
        ControllerPayload::GetNodeLogs(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::GetNodeLogs(cmd)
        }
        ControllerPayload::UpdateProtocol(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::UpdateProtocol(cmd)
        }
        ControllerPayload::UpdateSpeedLimit(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::UpdateSpeedLimit(cmd)
        }
        ControllerPayload::SoftwareUpdate(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::SoftwareUpdate(cmd)
        }
        ControllerPayload::Restart(mut cmd) => {
            cmd.request_id = request_id.to_string();
            ControllerPayload::Restart(cmd)
        }
        other => other,
    }
}

#[async_trait]
impl ProxyControl for NodeManager {
    async fn start_proxy(&self, client_id: &str, proxy_id: i64) -> Result<()> {
        let proxy = self.proxy_on_node(client_id, proxy_id).await?;
        let node_id = proxy.node_id.ok_or_else(|| anyhow!("代理未关联节点"))?;

        let cmd = ControllerPayload::StartProxy(oxiproxy::StartProxyCommand {
            request_id: String::new(),
            client_id: client_id.to_string(),
            proxy_id,
            config: if proxy.client_id.is_none() {
                Some(proxy.config().into())
            } else {
                None
            },
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::CommandAck(ack)) => {
                if ack.success {
                    Ok(())
                } else {
                    Err(anyhow!("启动代理失败: {}", ack.error.unwrap_or_default()))
                }
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    async fn stop_proxy(&self, client_id: &str, proxy_id: i64) -> Result<()> {
        let proxy = self.proxy_on_node(client_id, proxy_id).await?;
        let node_id = proxy.node_id.ok_or_else(|| anyhow!("代理未关联节点"))?;

        let cmd = ControllerPayload::StopProxy(oxiproxy::StopProxyCommand {
            request_id: String::new(),
            client_id: client_id.to_string(),
            proxy_id,
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::CommandAck(ack)) => {
                if ack.success {
                    Ok(())
                } else {
                    Err(anyhow!("停止代理失败: {}", ack.error.unwrap_or_default()))
                }
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    async fn get_connected_clients(&self) -> Result<Vec<ConnectedClient>> {
        let node_ids = self.get_loaded_node_ids().await;
        let mut all_clients = Vec::new();

        for node_id in node_ids {
            let cmd = ControllerPayload::GetStatus(oxiproxy::GetStatusCommand {
                request_id: String::new(),
            });

            match self.send_command_and_wait(node_id, cmd).await {
                Ok(resp) => {
                    if let Some(AgentResult::ServerStatus(status)) = resp.result {
                        for c in status.connected_clients {
                            all_clients.push(ConnectedClient {
                                client_id: c.client_id,
                                remote_address: c.remote_address,
                                protocol: c.protocol,
                            });
                        }
                    }
                }
                Err(e) => {
                    warn!("从节点 #{} 获取状态失败: {}", node_id, e);
                }
            }
        }

        Ok(all_clients)
    }

    async fn fetch_client_logs(&self, client_id: &str, count: u16) -> Result<Vec<LogEntry>> {
        let node_id = self.resolve_node_for_client(client_id).await?
            .ok_or_else(|| anyhow!("客户端 {} 未关联任何节点", client_id))?;

        let cmd = ControllerPayload::GetClientLogs(oxiproxy::GetClientLogsCommand {
            request_id: String::new(),
            client_id: client_id.to_string(),
            count: count as u32,
        });

        let resp = self.send_command_and_wait(node_id, cmd).await?;

        match resp.result {
            Some(AgentResult::ClientLogs(logs)) => {
                Ok(logs.logs.into_iter().map(|l| LogEntry {
                    timestamp: l.timestamp,
                    level: l.level,
                    message: l.message,
                }).collect())
            }
            Some(AgentResult::CommandAck(ack)) if !ack.success => {
                Err(anyhow!("{}", ack.error.unwrap_or_else(|| "未知错误".to_string())))
            }
            _ => Err(anyhow!("收到意外的响应类型")),
        }
    }

    async fn get_server_status(&self) -> Result<ServerStatus> {
        let node_ids = self.get_loaded_node_ids().await;
        let mut all_clients = Vec::new();
        let mut total_proxy_count = 0;

        for node_id in node_ids {
            let cmd = ControllerPayload::GetStatus(oxiproxy::GetStatusCommand {
                request_id: String::new(),
            });

            match self.send_command_and_wait(node_id, cmd).await {
                Ok(resp) => {
                    if let Some(AgentResult::ServerStatus(status)) = resp.result {
                        total_proxy_count += status.active_proxy_count as usize;
                        for c in status.connected_clients {
                            all_clients.push(ConnectedClient {
                                client_id: c.client_id,
                                remote_address: c.remote_address,
                                protocol: c.protocol,
                            });
                        }
                    }
                }
                Err(e) => {
                    warn!("从节点 #{} 获取状态失败: {}", node_id, e);
                }
            }
        }

        Ok(ServerStatus {
            connected_clients: all_clients,
            active_proxy_count: total_proxy_count,
        })
    }

    async fn update_certificate(&self, _cert_pem: String, _key_pem: String) -> Result<()> {
        // Controller 端不需要实现此方法（仅 Node 端需要）
        Err(anyhow!("Controller 不支持证书更新操作"))
    }
}

#[cfg(test)]
mod tests;
