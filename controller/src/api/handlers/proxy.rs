use axum::{
    extract::{Extension, Path},
    http::StatusCode,
    response::{IntoResponse, Json},
};
use sea_orm::{
    ActiveModelTrait, ColumnTrait, Condition, ConnectionTrait, EntityTrait, NotSet, QueryFilter, Set,
    TransactionTrait,
};
use serde::{Deserialize, Deserializer};
use tracing::info;
use uuid::Uuid;

use crate::{
    entity::{proxy, Proxy},
    middleware::AuthUser,
    migration::get_connection,
    AppState,
};

use super::ApiResponse;

#[derive(Deserialize)]
pub struct CreateProxyRequest {
    #[serde(default)]
    pub client_id: Option<String>,
    #[serde(default, rename = "upstreamUrl")]
    pub upstream_url: String,
    pub name: String,
    #[serde(rename = "type")]
    pub proxy_type: String,
    #[serde(default)]
    pub domain: String,
    #[serde(default, rename = "localIP")]
    pub local_ip: String,
    #[serde(default, rename = "localPort")]
    pub local_port: u16,
    #[serde(rename = "remotePort")]
    pub remote_port: u16,
    #[serde(rename = "nodeId")]
    pub node_id: Option<i64>,
}

#[derive(Deserialize)]
pub struct UpdateProxyRequest {
    pub name: Option<String>,
    #[serde(rename = "type")]
    pub proxy_type: Option<String>,
    /// `None` keeps the current Client, `Some(Some(id))` rebinds it, and
    /// `Some(None)` clears it.  Clearing or adding a Client is intentionally
    /// rejected below because switching between tunnel and direct modes needs
    /// the dedicated create endpoints.
    #[serde(default, deserialize_with = "deserialize_tristate")]
    pub client_id: Option<Option<String>>,
    /// Same three-state representation as `client_id` for the target Node.
    #[serde(default, deserialize_with = "deserialize_tristate", rename = "nodeId")]
    pub node_id: Option<Option<i64>>,
    pub domain: Option<String>,
    #[serde(rename = "upstreamUrl")]
    pub upstream_url: Option<String>,
    #[serde(rename = "localIP")]
    pub local_ip: Option<String>,
    #[serde(rename = "localPort")]
    pub local_port: Option<u16>,
    #[serde(rename = "remotePort")]
    pub remote_port: Option<u16>,
    pub enabled: Option<bool>,
}

/// Preserve the difference between an omitted field and an explicit JSON null.
/// Serde normally maps both to `None` for `Option<Option<T>>`.
fn deserialize_tristate<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(Some(Option::<T>::deserialize(deserializer)?))
}

pub async fn list_proxies(Extension(auth_user_opt): Extension<Option<AuthUser>>) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("Not authenticated".to_string())),
    };
    let db = get_connection().await;

    let proxies = if auth_user.is_admin {
        // Admin can see all proxies
        match Proxy::find().all(db).await {
            Ok(proxies) => proxies,
            Err(e) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!(
                        "Failed to list proxies: {}",
                        e
                    )),
                )
            }
        }
    } else {
        // Regular users can only see proxies for their own clients
        let client_ids = match crate::entity::Client::find()
            .filter(crate::entity::client::Column::UserId.eq(auth_user.id))
            .all(db)
            .await
        {
            Ok(clients) => clients.into_iter().map(|c| c.id.to_string()).collect::<Vec<_>>(),
            Err(e) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!(
                        "Failed to get clients: {}",
                        e
                    )),
                )
            }
        };

        match Proxy::find()
            .filter(
                Condition::any()
                    .add(crate::entity::proxy::Column::ClientId.is_in(client_ids))
                    .add(
                        Condition::all()
                            .add(crate::entity::proxy::Column::ClientId.is_null())
                            .add(crate::entity::proxy::Column::UserId.eq(auth_user.id)),
                    ),
            )
            .all(db)
            .await
        {
            Ok(proxies) => proxies,
            Err(e) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!(
                        "Failed to list proxies: {e}"
                    )),
                )
            }
        }
    };

    (StatusCode::OK, ApiResponse::success(proxies))
}

pub async fn list_proxies_by_client(
    Path(client_id): Path<i64>,
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("Not authenticated".to_string())),
    };
    let db = get_connection().await;

    // Check if user has access to this client (via node binding)
    if !auth_user.is_admin {
        // First get the client's node_id
        let client = match crate::entity::Client::find_by_id(client_id).one(db).await {
            Ok(Some(c)) => c,
            Ok(None) => {
                return (
                    StatusCode::NOT_FOUND,
                    ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                        "Client not found".to_string(),
                    ),
                )
            }
            Err(e) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!(
                        "Failed to check access: {}",
                        e
                    )),
                )
            }
        };

        // Check if user owns the client
        if client.user_id != Some(auth_user.id) {
            return (
                StatusCode::FORBIDDEN,
                ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                    "Access denied to this client".to_string(),
                ),
            )
        }
    }

    match Proxy::find()
        .filter(crate::entity::proxy::Column::ClientId.eq(client_id.to_string()))
        .all(db)
        .await
    {
        Ok(proxies) => (StatusCode::OK, ApiResponse::success(proxies)),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!(
                "Failed to list proxies: {}",
                e
            )),
        ),
    }
}

async fn check_route(
    db: &impl ConnectionTrait, node_id: Option<i64>, port: u16,
    kind: &str, domain: &str, exclude: i64,
) -> Result<(), (StatusCode, String)> {
    let mut query = Proxy::find()
        .filter(crate::entity::proxy::Column::RemotePort.eq(port))
        .filter(crate::entity::proxy::Column::Enabled.eq(true))
        .filter(crate::entity::proxy::Column::Id.ne(exclude));
    query = match node_id {
        Some(id) => query.filter(crate::entity::proxy::Column::NodeId.eq(id)),
        None => query.filter(crate::entity::proxy::Column::NodeId.is_null()),
    };
    let existing = query.all(db).await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    for other in existing {
        if common::domain::routes_conflict(kind, domain, &other.proxy_type, &other.domain) {
            return Err((StatusCode::CONFLICT, format!("端口 {} 的协议或域名与代理「{}」冲突", port, other.name)));
        }
    }
    Ok(())
}

/// Validate that a proxy can use the selected node.  This is shared by create
/// and update flows so rebinding an existing proxy cannot bypass dedicated-node
/// ownership checks.
async fn verify_proxy_node_access(
    auth_user: &AuthUser,
    node_id: i64,
    db: &impl ConnectionTrait,
) -> Result<(), (StatusCode, String)> {
    let node = crate::entity::Node::find_by_id(node_id)
        .one(db)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, format!("查询节点失败: {}", e)))?
        .ok_or((StatusCode::NOT_FOUND, "节点不存在".to_string()))?;

    if node.node_type == "dedicated" && !auth_user.is_admin {
        let assigned = crate::entity::UserNode::find()
            .filter(crate::entity::user_node::Column::UserId.eq(auth_user.id))
            .filter(crate::entity::user_node::Column::NodeId.eq(node_id))
            .one(db)
            .await
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, format!("检查节点权限失败: {}", e)))?;
        if assigned.is_none() {
            return Err((
                StatusCode::FORBIDDEN,
                "此独享节点未分配给您，无法使用".to_string(),
            ));
        }
    }

    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DomainEndpoint {
    remote_port: u16,
    #[serde(default)]
    local_port: u16,
    #[serde(default)]
    upstream_url: String,
}

#[derive(Deserialize)]
pub struct CreateHttpHttpsRequest {
    name: String,
    domain: String,
    #[serde(rename = "nodeId")]
    node_id: i64,
    client_id: Option<String>,
    #[serde(default, rename = "localIP")]
    local_ip: String,
    http: DomainEndpoint,
    https: DomainEndpoint,
}

type CreateError = (StatusCode, Json<ApiResponse<()>>);

fn create_error(status: StatusCode, message: impl Into<String>) -> CreateError {
    (status, ApiResponse::error(message.into()))
}

fn database_error(error: impl std::fmt::Display) -> CreateError {
    create_error(StatusCode::INTERNAL_SERVER_ERROR, error.to_string())
}

pub async fn create_proxy(
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
    Json(req): Json<CreateProxyRequest>,
) -> Result<Json<ApiResponse<proxy::Model>>, CreateError> {
    let user = auth_user_opt.ok_or_else(|| create_error(StatusCode::UNAUTHORIZED, "未认证"))?;
    let proxy = insert_proxy(get_connection().await, &user, req).await?;
    start_created_proxies(&app_state, std::slice::from_ref(&proxy)).await?;
    Ok(ApiResponse::success(proxy))
}

pub async fn create_http_https_proxies(
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
    Json(req): Json<CreateHttpHttpsRequest>,
) -> Result<Json<ApiResponse<[proxy::Model; 2]>>, CreateError> {
    let user = auth_user_opt.ok_or_else(|| create_error(StatusCode::UNAUTHORIZED, "未认证"))?;
    if req.http.remote_port == req.https.remote_port {
        return Err(create_error(
            StatusCode::BAD_REQUEST,
            "HTTP 和 HTTPS 需要不同的节点端口",
        ));
    }
    if req.name.trim().is_empty() {
        return Err(create_error(StatusCode::BAD_REQUEST, "请填写代理名称"));
    }
    if req.client_id.is_some() && req.local_ip.trim().is_empty() {
        return Err(create_error(StatusCode::BAD_REQUEST, "请填写客户端本地 IP"));
    }
    let route = |kind: &str, endpoint: DomainEndpoint| CreateProxyRequest {
        name: format!("{}-{kind}", req.name.trim()),
        proxy_type: kind.into(),
        domain: req.domain.clone(),
        node_id: Some(req.node_id),
        client_id: req.client_id.clone(),
        local_ip: req.local_ip.trim().to_owned(),
        local_port: endpoint.local_port,
        remote_port: endpoint.remote_port,
        upstream_url: endpoint.upstream_url,
    };

    // 第二条规则的配额检查必须计入第一条。节点启动时会回查配置，需先提交事务。
    let txn = get_connection()
        .await
        .begin()
        .await
        .map_err(database_error)?;
    let http = insert_proxy(&txn, &user, route("http", req.http)).await?;
    let https = insert_proxy(&txn, &user, route("https", req.https)).await?;
    txn.commit().await.map_err(database_error)?;

    let proxies = [http, https];
    start_created_proxies(&app_state, &proxies).await?;
    Ok(ApiResponse::success(proxies))
}

async fn insert_proxy(
    db: &impl ConnectionTrait,
    user: &AuthUser,
    req: CreateProxyRequest,
) -> Result<proxy::Model, CreateError> {
    let direct = !req.upstream_url.is_empty();
    let upstream_url = if direct {
        if req.client_id.as_deref().is_some_and(|id| !id.is_empty()) || req.node_id.is_none() {
            return Err(create_error(
                StatusCode::BAD_REQUEST,
                "公网直连需选择节点，且不能绑定 Client",
            ));
        }
        common::upstream::parse_upstream(&req.proxy_type, &req.upstream_url)
            .map_err(|e| create_error(StatusCode::BAD_REQUEST, e.to_string()))?
            .to_string()
    } else {
        let client_id = req
            .client_id
            .as_deref()
            .unwrap_or_default()
            .parse::<i64>()
            .map_err(|_| {
                create_error(
                    StatusCode::BAD_REQUEST,
                    "请选择有效的 Client 或填写公网直连目标",
                )
            })?;
        super::verify_client_ownership(user, client_id, db)
            .await
            .map_err(|(status, msg)| create_error(status, msg))?;
        String::new()
    };

    if !user.is_admin {
        let (allowed, reason) =
            crate::port_limiter::validate_user_port_limit(user.id, req.remote_port, db)
                .await
                .map_err(database_error)?;
        if !allowed {
            return Err(create_error(StatusCode::FORBIDDEN, reason));
        }
    }

    if let Some(node_id) = req.node_id {
        let node = crate::entity::Node::find_by_id(node_id)
            .one(db)
            .await
            .map_err(database_error)?
            .ok_or_else(|| create_error(StatusCode::NOT_FOUND, "节点不存在"))?;
        if node.node_type == "dedicated" && !user.is_admin {
            let assignment = crate::entity::UserNode::find()
                .filter(crate::entity::user_node::Column::UserId.eq(user.id))
                .filter(crate::entity::user_node::Column::NodeId.eq(node_id))
                .one(db)
                .await
                .map_err(database_error)?;
            if assignment.is_none() {
                return Err(create_error(
                    StatusCode::FORBIDDEN,
                    "此独享节点未分配给您，无法使用",
                ));
            }
        }
        let (allowed, reason) =
            crate::node_limiter::validate_node_proxy_limit(node_id, req.remote_port, db)
                .await
                .map_err(database_error)?;
        if !allowed {
            return Err(create_error(StatusCode::FORBIDDEN, reason));
        }
    }

    let domain = common::domain::validate_route(&req.proxy_type, &req.domain)
        .map_err(|msg| create_error(StatusCode::BAD_REQUEST, msg))?;
    if req.remote_port == 0 || (!direct && req.local_port == 0) {
        return Err(create_error(StatusCode::BAD_REQUEST, "端口不能为 0"));
    }
    check_route(
        db,
        req.node_id,
        req.remote_port,
        &req.proxy_type,
        &domain,
        0,
    )
    .await
    .map_err(|(status, msg)| create_error(status, msg))?;

    let now = chrono::Utc::now().naive_utc();
    proxy::ActiveModel {
        id: NotSet,
        client_id: Set(if direct { None } else { req.client_id }),
        user_id: Set(direct.then_some(user.id)),
        upstream_url: Set(upstream_url),
        name: Set(req.name),
        proxy_type: Set(req.proxy_type),
        domain: Set(domain),
        local_ip: Set(req.local_ip),
        local_port: Set(req.local_port),
        remote_port: Set(req.remote_port),
        enabled: Set(true),
        node_id: Set(req.node_id),
        group_id: Set(None),
        total_bytes_sent: Set(0),
        total_bytes_received: Set(0),
        created_at: Set(now),
        updated_at: Set(now),
    }
    .insert(db)
    .await
    .map_err(database_error)
}

async fn start_created_proxies(
    state: &AppState,
    proxies: &[proxy::Model],
) -> Result<(), CreateError> {
    let client_id = proxies[0].client_id.as_deref().unwrap_or_default();
    for (index, proxy) in proxies.iter().enumerate() {
        if let Err(error) = state.proxy_control.start_proxy(client_id, proxy.id).await {
            // 先停监听再删记录，stop_proxy 需要通过代理 ID 查询节点。
            for attempted in &proxies[..=index] {
                if let Err(e) = state
                    .proxy_control
                    .stop_proxy(client_id, attempted.id)
                    .await
                {
                    tracing::warn!(proxy_id = attempted.id, %e, "回滚时停止代理监听器失败");
                }
            }
            Proxy::delete_many()
                .filter(proxy::Column::Id.is_in(proxies.iter().map(|p| p.id)))
                .exec(get_connection().await)
                .await
                .map_err(database_error)?;
            return Err(create_error(
                StatusCode::CONFLICT,
                format!("端口 {} 启动代理监听器失败: {error}", proxy.remote_port),
            ));
        }
        info!("代理监听器已动态启动: {} (ID: {})", proxy.name, proxy.id);
    }

    if let Some(client_id) = proxies[0].client_id.clone() {
        let csm = state.client_stream_manager.clone();
        tokio::spawn(async move {
            csm.notify_proxy_change(&client_id).await;
        });
    }
    Ok(())
}

pub async fn update_proxy(
    Path(id): Path<i64>,
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
    Json(req): Json<UpdateProxyRequest>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<crate::entity::proxy::Model>::error("Not authenticated".to_string())),
    };

    let db = get_connection().await;
    match Proxy::find_by_id(id).one(db).await {
        Ok(Some(proxy)) => {
            // 校验归属权
            if let Err((status, msg)) = super::verify_proxy_ownership(&auth_user, &proxy, db).await {
                return (status, ApiResponse::<crate::entity::proxy::Model>::error(msg));
            }

            let original = proxy.clone();
            if proxy.group_id.is_some() && (req.client_id.is_some() || req.node_id.is_some()) {
                return (
                    StatusCode::BAD_REQUEST,
                    ApiResponse::<crate::entity::proxy::Model>::error(
                        "代理组请使用代理组编辑，不能单独迁移客户端或节点".into(),
                    ),
                );
            }

            // A proxy can be rebound without recreating it.  The two request
            // fields are tri-state so an omitted field keeps its current
            // binding while an explicit null is rejected as a mode switch.
            let new_client_id = match req.client_id.as_ref() {
                None => proxy.client_id.clone(),
                Some(Some(client_id)) => {
                    let client_id = client_id.trim();
                    if client_id.is_empty() {
                        return (
                            StatusCode::BAD_REQUEST,
                            ApiResponse::<crate::entity::proxy::Model>::error(
                                "客户端 ID 不能为空".into(),
                            ),
                        );
                    }
                    Some(client_id.to_string())
                }
                Some(None) => None,
            };

            if new_client_id.is_none() != proxy.client_id.is_none() {
                return (
                    StatusCode::BAD_REQUEST,
                    ApiResponse::<crate::entity::proxy::Model>::error(
                        "不能在编辑时切换公网直连和 Client 隧道，请新建对应类型的代理".into(),
                    ),
                );
            }

            if let Some(client_id) = new_client_id.as_deref() {
                let client_id = match client_id.parse::<i64>() {
                    Ok(id) => id,
                    Err(_) => {
                        return (
                            StatusCode::BAD_REQUEST,
                            ApiResponse::<crate::entity::proxy::Model>::error(
                                "无效的客户端 ID".into(),
                            ),
                        )
                    }
                };
                if let Err((status, msg)) = super::verify_client_ownership(&auth_user, client_id, db).await {
                    return (status, ApiResponse::<crate::entity::proxy::Model>::error(msg));
                }
            }

            let new_node_id = match req.node_id {
                None => proxy.node_id,
                Some(node_id) => node_id,
            };
            if req.node_id.is_some() && new_node_id.is_none() {
                return (
                    StatusCode::BAD_REQUEST,
                    ApiResponse::<crate::entity::proxy::Model>::error(
                        "代理必须绑定节点，不能清空节点".into(),
                    ),
                );
            }
            if let Some(node_id) = new_node_id {
                if let Err((status, msg)) = verify_proxy_node_access(&auth_user, node_id, db).await {
                    return (status, ApiResponse::<crate::entity::proxy::Model>::error(msg));
                }
            }

            let binding_changed = new_client_id != proxy.client_id || new_node_id != proxy.node_id;
            let new_kind = req.proxy_type.as_deref().unwrap_or(&proxy.proxy_type);
            let raw_domain = req.domain.as_deref().unwrap_or(&proxy.domain);
            let domain = match common::domain::validate_route(new_kind, raw_domain) {
                Ok(domain) => domain,
                Err(msg) => return (StatusCode::BAD_REQUEST, ApiResponse::<crate::entity::proxy::Model>::error(msg.into())),
            };
            if proxy.group_id.is_some() && matches!(new_kind, "http" | "https") {
                return (StatusCode::BAD_REQUEST, ApiResponse::<crate::entity::proxy::Model>::error("域名代理请单独创建，不支持代理组".into()));
            }
            let raw_upstream = req.upstream_url.as_deref().unwrap_or(&proxy.upstream_url);
            let upstream_url = if proxy.client_id.is_none() {
                match common::upstream::parse_upstream(new_kind, raw_upstream) {
                    Ok(url) => url.to_string(),
                    Err(error) => {
                        return (
                            StatusCode::BAD_REQUEST,
                            ApiResponse::<crate::entity::proxy::Model>::error(error.to_string()),
                        )
                    }
                }
            } else {
                if !raw_upstream.is_empty() {
                    return (
                        StatusCode::BAD_REQUEST,
                        ApiResponse::<crate::entity::proxy::Model>::error(
                            "请新建公网直连代理，不能将 Client 代理直接转换".into(),
                        ),
                    );
                }
                String::new()
            };
            let upstream_changed = upstream_url != proxy.upstream_url;
            let new_port = req.remote_port.unwrap_or(proxy.remote_port);
            if new_port == 0
                || (proxy.client_id.is_some() && req.local_port.unwrap_or(proxy.local_port) == 0)
            {
                return (
                    StatusCode::BAD_REQUEST,
                    ApiResponse::<crate::entity::proxy::Model>::error("端口不能为 0".into()),
                );
            }
            if proxy.client_id.is_none() {
                if !auth_user.is_admin && new_port != proxy.remote_port {
                    let info = match crate::port_limiter::get_user_port_limit_info(auth_user.id, db).await {
                        Ok(info) => info,
                        Err(error) => {
                            return (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                ApiResponse::<crate::entity::proxy::Model>::error(error.to_string()),
                            )
                        }
                    };
                    if let Some(range) = info.allowed_port_range.filter(|range| !range.is_empty()) {
                        let allowed = crate::port_limiter::parse_port_ranges(&range)
                            .is_ok_and(|ranges| crate::port_limiter::is_port_in_ranges(new_port, &ranges));
                        if !allowed {
                            return (
                                StatusCode::FORBIDDEN,
                                ApiResponse::<crate::entity::proxy::Model>::error(
                                    "节点端口不在用户允许的范围内".into(),
                                ),
                            );
                        }
                    }
                }
            }
            let new_enabled = req.enabled.unwrap_or(proxy.enabled);
            if new_enabled && new_node_id.is_none() {
                return (
                    StatusCode::BAD_REQUEST,
                    ApiResponse::<crate::entity::proxy::Model>::error(
                        "启用代理必须绑定节点".into(),
                    ),
                );
            }
            if let Some(node_id) = new_node_id {
                let node_limit_changed = new_node_id != proxy.node_id
                    || new_port != proxy.remote_port
                    || (!proxy.enabled && new_enabled);
                if node_limit_changed {
                    match crate::node_limiter::validate_node_proxy_limit_excluding(
                        node_id, new_port, db, id,
                    )
                    .await
                    {
                        Ok((true, _)) => {}
                        Ok((false, reason)) => {
                            return (
                                StatusCode::FORBIDDEN,
                                ApiResponse::<crate::entity::proxy::Model>::error(reason),
                            )
                        }
                        Err(error) => {
                            return (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                ApiResponse::<crate::entity::proxy::Model>::error(error.to_string()),
                            )
                        }
                    }
                }
            }
            if new_enabled {
                if let Err((status, msg)) = check_route(db, new_node_id, new_port, new_kind, &domain, id).await {
                    return (status, ApiResponse::<crate::entity::proxy::Model>::error(msg));
                }
            }
            let domain_changed = domain != proxy.domain;
            let old_enabled = proxy.enabled;
            let old_proxy_type = proxy.proxy_type.clone();
            let old_local_ip = proxy.local_ip.clone();
            let old_local_port = proxy.local_port;
            let old_remote_port = proxy.remote_port;
            let old_client_id = proxy.client_id.clone().unwrap_or_default();
            let new_client_id_str = new_client_id.clone().unwrap_or_default();
            let mut proxy: crate::entity::proxy::ActiveModel = proxy.into();

            let mut config_changed = domain_changed || upstream_changed;
            proxy.upstream_url = Set(upstream_url);
            proxy.domain = Set(domain);

            if new_client_id != original.client_id {
                config_changed = true;
            }
            if new_node_id != original.node_id {
                config_changed = true;
            }
            proxy.client_id = Set(new_client_id.clone());
            proxy.node_id = Set(new_node_id);

            if let Some(name) = req.name {
                proxy.name = Set(name);
            }
            if let Some(proxy_type) = req.proxy_type {
                if proxy_type != old_proxy_type {
                    config_changed = true;
                }
                proxy.proxy_type = Set(proxy_type);
            }
            if let Some(local_ip) = req.local_ip {
                if local_ip != old_local_ip {
                    config_changed = true;
                }
                proxy.local_ip = Set(local_ip);
            }
            if let Some(local_port) = req.local_port {
                if local_port != old_local_port {
                    config_changed = true;
                }
                proxy.local_port = Set(local_port);
            }
            if let Some(remote_port) = req.remote_port {
                if remote_port != old_remote_port {
                    config_changed = true;
                }
                proxy.remote_port = Set(remote_port);
            }

            let enabled_changed = if let Some(enabled) = req.enabled {
                proxy.enabled = Set(enabled);
                old_enabled != enabled
            } else {
                false
            };

            proxy.updated_at = Set(chrono::Utc::now().naive_utc());

            let need_restart = enabled_changed || (config_changed && new_enabled);
            if binding_changed && new_enabled {
                let target_node = new_node_id.expect("enabled proxy must have a node");
                if !app_state
                    .node_manager
                    .get_loaded_node_ids()
                    .await
                    .contains(&target_node)
                {
                    return (
                        StatusCode::CONFLICT,
                        ApiResponse::<crate::entity::proxy::Model>::error(
                            "目标节点当前离线，无法热迁移启用中的代理".into(),
                        ),
                    );
                }
            }

            // Stop the old listener before changing the database binding. A
            // node command resolves its route from the database.
            let mut stopped_old = false;
            if need_restart && old_enabled {
                match app_state
                    .proxy_control
                    .stop_proxy(&old_client_id, id)
                    .await
                {
                    Ok(()) => stopped_old = true,
                    Err(error) => {
                        let loaded_nodes = app_state.node_manager.get_loaded_node_ids().await;
                        let old_node_online = original
                            .node_id
                            .is_some_and(|node_id| loaded_nodes.contains(&node_id));
                        if old_node_online {
                            return (
                                StatusCode::CONFLICT,
                                ApiResponse::<crate::entity::proxy::Model>::error(format!(
                                    "停止原代理监听器失败，未执行迁移: {}",
                                    error
                                )),
                            );
                        }
                        tracing::warn!(%error, %id, "原节点离线，继续更新代理绑定");
                    }
                }
            }

            match proxy.update(&*db).await {
                Ok(updated) => {
                    info!("代理已更新: {} (ID: {})", updated.name, updated.id);

                    if need_restart && updated.enabled {
                        // 同步启动新监听器，检测端口占用
                        if let Err(e) = app_state
                            .proxy_control
                            .start_proxy(&new_client_id_str, updated.id)
                            .await
                        {
                            tracing::error!("启动代理监听器失败: {}", e);

                            let mut revert: crate::entity::proxy::ActiveModel = original.clone().into();
                            // Restore configuration without overwriting concurrent traffic counters.
                            use crate::entity::proxy::Column;
                            for column in [
                                Column::Name,
                                Column::ProxyType,
                                Column::Domain,
                                Column::UpstreamUrl,
                                Column::LocalIp,
                                Column::LocalPort,
                                Column::RemotePort,
                                Column::Enabled,
                                Column::ClientId,
                                Column::NodeId,
                            ] {
                                revert.reset(column);
                            }
                            revert.updated_at = Set(chrono::Utc::now().naive_utc());
                            match revert.update(db).await {
                                Ok(_) if original.enabled => {
                                    if let Err(restore_error) = app_state
                                        .proxy_control
                                        .start_proxy(&old_client_id, id)
                                        .await
                                    {
                                        tracing::error!("恢复旧代理监听失败: {}", restore_error);
                                    }
                                }
                                Ok(_) => {}
                                Err(restore_error) => tracing::error!("恢复旧代理配置失败: {}", restore_error),
                            }

                            return (
                                StatusCode::CONFLICT,
                                ApiResponse::<crate::entity::proxy::Model>::error(format!(
                                    "启动代理监听器失败: {}",
                                    e
                                )),
                            );
                        }
                        info!("代理监听器已重启: {}", updated.name);
                    } else if need_restart {
                        info!("代理监听器已停止: {}", updated.name);
                    }

                    // Notify the old client so it removes the route and the
                    // new client so it can create the route from a full list.
                    if enabled_changed || config_changed || binding_changed {
                        let csm = app_state.client_stream_manager.clone();
                        tokio::spawn(async move {
                            let mut notified = std::collections::HashSet::new();
                            for client_id in [old_client_id, new_client_id_str] {
                                if !client_id.is_empty() && notified.insert(client_id.clone()) {
                                    csm.notify_proxy_change(&client_id).await;
                                }
                            }
                        });
                    }

                    (StatusCode::OK, ApiResponse::success(updated))
                }
                Err(e) => {
                    if stopped_old && original.enabled {
                        if let Err(restore_error) = app_state
                            .proxy_control
                            .start_proxy(&old_client_id, id)
                            .await
                        {
                            tracing::error!("恢复数据库失败后启动旧代理监听失败: {}", restore_error);
                        }
                    }
                    (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        ApiResponse::<crate::entity::proxy::Model>::error(format!(
                            "Failed to update proxy: {}",
                            e
                        )),
                    )
                }
            }
        }
        Ok(None) => (
            StatusCode::NOT_FOUND,
            ApiResponse::<crate::entity::proxy::Model>::error("Proxy not found".to_string()),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            ApiResponse::<crate::entity::proxy::Model>::error(format!(
                "Failed to get proxy: {}",
                e
            )),
        ),
    }
}

pub async fn delete_proxy(
    Path(id): Path<i64>,
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<&str>::error("Not authenticated".to_string())),
    };

    let db = get_connection().await;

    // 先获取代理信息，用于停止监听器
    let proxy = match Proxy::find_by_id(id).one(db).await {
        Ok(Some(p)) => p,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                ApiResponse::<&str>::error("Proxy not found".to_string()),
            )
        }
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                ApiResponse::<&str>::error(format!("Failed to get proxy: {}", e)),
            )
        }
    };

    // 校验归属权
    if let Err((status, msg)) = super::verify_proxy_ownership(&auth_user, &proxy, db).await {
        return (status, ApiResponse::<&str>::error(msg));
    }

    let client_id = proxy.client_id.clone().unwrap_or_default();
    let proxy_name = proxy.name.clone();

    if let Err(error) = app_state.proxy_control.stop_proxy(&client_id, id).await {
        tracing::warn!(%error, %id, "停止代理失败，节点重连时会同步公网代理配置");
    }

    // 删除代理
    match Proxy::delete_by_id(id).exec(db).await {
        Ok(_) => {
            info!("代理已删除: {} (ID: {})", proxy_name, id);

            // 通知 Agent Client 代理配置已变更
            let csm = app_state.client_stream_manager.clone();
            let client_id_notify = proxy.client_id.clone().unwrap_or_default();
            tokio::spawn(async move {
                csm.notify_proxy_change(&client_id_notify).await;
            });

            (StatusCode::OK, ApiResponse::success("Proxy deleted successfully"))
        }
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            ApiResponse::<&str>::error(format!("Failed to delete proxy: {}", e)),
        ),
    }
}

// ============ 批量创建 / 分组操作 ============

#[derive(Deserialize)]
pub struct BatchCreateProxyRequest {
    pub client_id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub proxy_type: String,
    #[serde(rename = "localIP")]
    pub local_ip: String,
    #[serde(rename = "localPorts")]
    pub local_ports: Vec<u16>,
    #[serde(rename = "remotePorts")]
    pub remote_ports: Vec<u16>,
    #[serde(rename = "nodeId")]
    pub node_id: Option<i64>,
}

pub async fn batch_create_proxies(
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
    Json(req): Json<BatchCreateProxyRequest>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("未认证".to_string())),
    };

    if !matches!(req.proxy_type.as_str(), "tcp" | "udp") {
        return (StatusCode::BAD_REQUEST, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("批量代理仅支持 TCP/UDP；域名代理请单独创建".into()));
    }

    if req.remote_ports.is_empty() {
        return (StatusCode::BAD_REQUEST, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("远程端口列表不能为空".to_string()));
    }

    if req.local_ports.len() != 1 && req.local_ports.len() != req.remote_ports.len() {
        return (StatusCode::BAD_REQUEST, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
            format!("本地端口数量（{}）必须为 1 或与远程端口数量（{}）一致", req.local_ports.len(), req.remote_ports.len()),
        ));
    }

    let db = get_connection().await;

    // 验证客户端
    let parsed_client_id: i64 = match req.client_id.parse() {
        Ok(id) => id,
        Err(_) => return (StatusCode::BAD_REQUEST, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("无效的客户端 ID: {}", req.client_id))),
    };
    let client = match crate::entity::Client::find_by_id(parsed_client_id)
        .one(db)
        .await
    {
        Ok(Some(c)) => c,
        Ok(None) => return (StatusCode::NOT_FOUND, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("客户端不存在".to_string())),
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("查询客户端失败: {}", e))),
    };

    // 验证端口限制（仅对非管理员）
    if !auth_user.is_admin {
        if let Some(user_id) = client.user_id {
            for &remote_port in &req.remote_ports {
                match crate::port_limiter::validate_user_port_limit(user_id, remote_port, db).await {
                    Ok((allowed, reason)) => {
                        if !allowed {
                            return (StatusCode::FORBIDDEN, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(reason));
                        }
                    }
                    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("验证端口限制失败: {}", e))),
                }
            }
        }
    }

    // 验证节点权限
    if let Some(node_id) = req.node_id {
        let node = match crate::entity::Node::find_by_id(node_id).one(db).await {
            Ok(Some(n)) => n,
            Ok(None) => return (StatusCode::NOT_FOUND, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("节点不存在".to_string())),
            Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("查询节点失败: {}", e))),
        };

        if node.node_type == "dedicated" && !auth_user.is_admin {
            if client.user_id != Some(auth_user.id) {
                return (StatusCode::FORBIDDEN, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("无权访问此客户端".to_string()));
            }

            let user_node = crate::entity::UserNode::find()
                .filter(crate::entity::user_node::Column::UserId.eq(auth_user.id))
                .filter(crate::entity::user_node::Column::NodeId.eq(node_id))
                .one(db)
                .await;

            match user_node {
                Ok(Some(_)) => {}
                Ok(None) => return (StatusCode::FORBIDDEN, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("此独享节点未分配给您，无法使用".to_string())),
                Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("检查节点权限失败: {}", e))),
            }
        }
    }

    // 验证所有端口（节点限制 + 端口唯一性）
    for &remote_port in &req.remote_ports {
        if let Some(node_id) = req.node_id {
            match crate::node_limiter::validate_node_proxy_limit(node_id, remote_port, db).await {
                Ok((allowed, reason)) => {
                    if !allowed {
                        return (StatusCode::FORBIDDEN, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(reason));
                    }
                }
                Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("验证节点限制失败: {}", e))),
            }
        }

        // 检查端口唯一性
        let mut port_query = Proxy::find()
            .filter(crate::entity::proxy::Column::RemotePort.eq(remote_port))
            .filter(crate::entity::proxy::Column::Enabled.eq(true));

        if let Some(node_id) = req.node_id {
            port_query = port_query.filter(crate::entity::proxy::Column::NodeId.eq(node_id));
        } else {
            port_query = port_query.filter(crate::entity::proxy::Column::NodeId.is_null());
        }

        match port_query.one(db).await {
            Ok(Some(existing)) => {
                return (StatusCode::CONFLICT, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                    format!("远程端口 {} 已被代理「{}」占用", remote_port, existing.name),
                ));
            }
            Ok(None) => {}
            Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("检查端口占用失败: {}", e))),
        }
    }

    // 所有验证通过，开始创建
    let group_id = if req.remote_ports.len() > 1 {
        Some(Uuid::new_v4().to_string())
    } else {
        None
    };

    let now = chrono::Utc::now().naive_utc();
    let mut created_proxies: Vec<crate::entity::proxy::Model> = Vec::new();

    for (i, &remote_port) in req.remote_ports.iter().enumerate() {
        let local_port = if req.local_ports.len() == 1 { req.local_ports[0] } else { req.local_ports[i] };
        let proxy_name = if req.remote_ports.len() == 1 {
            req.name.clone()
        } else {
            format!("{}-{}", req.name, remote_port)
        };

        let new_proxy = crate::entity::proxy::ActiveModel {
            id: NotSet,
            client_id: Set(Some(req.client_id.clone())),
            user_id: Set(None),
            upstream_url: Set(String::new()),
            name: Set(proxy_name),
            proxy_type: Set(req.proxy_type.clone()),
            domain: Set(String::new()),
            local_ip: Set(req.local_ip.clone()),
            local_port: Set(local_port),
            remote_port: Set(remote_port),
            enabled: Set(true),
            node_id: Set(req.node_id),
            group_id: Set(group_id.clone()),
            total_bytes_sent: Set(0),
            total_bytes_received: Set(0),
            created_at: Set(now),
            updated_at: Set(now),
        };

        match new_proxy.insert(db).await {
            Ok(proxy) => {
                // 启动代理监听器
                if let Err(e) = app_state.proxy_control.start_proxy(&req.client_id, proxy.id).await {
                    tracing::warn!("批量创建：启动代理监听器失败，回滚全部: {}", e);
                    // 回滚：删除已创建的所有代理并停止监听器
                    for p in &created_proxies {
                        let _ = app_state.proxy_control.stop_proxy(&req.client_id, p.id).await;
                        let _ = Proxy::delete_by_id(p.id).exec(db).await;
                    }
                    let _ = Proxy::delete_by_id(proxy.id).exec(db).await;
                    return (StatusCode::CONFLICT, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                        format!("端口 {} 启动代理监听器失败: {}", remote_port, e),
                    ));
                }
                created_proxies.push(proxy);
            }
            Err(e) => {
                // 回滚已创建的代理
                for p in &created_proxies {
                    let _ = app_state.proxy_control.stop_proxy(&req.client_id, p.id).await;
                    let _ = Proxy::delete_by_id(p.id).exec(db).await;
                }
                return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                    format!("创建代理失败: {}", e),
                ));
            }
        }
    }

    info!("批量创建 {} 个代理 (group_id: {:?}, 客户端: {})", created_proxies.len(), group_id, req.client_id);

    // 通知客户端（只通知一次）
    let csm = app_state.client_stream_manager.clone();
    let client_id_notify = req.client_id.clone();
    tokio::spawn(async move {
        csm.notify_proxy_change(&client_id_notify).await;
    });

    (StatusCode::OK, ApiResponse::success(created_proxies))
}

#[derive(Deserialize)]
pub struct ToggleGroupRequest {
    pub enabled: bool,
}

pub async fn toggle_proxy_group(
    Path(group_id): Path<String>,
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
    Json(req): Json<ToggleGroupRequest>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<&str>::error("Not authenticated".to_string())),
    };

    let db = get_connection().await;

    let proxies = match super::verify_proxy_group_ownership(&auth_user, &group_id, db).await {
        Ok(p) => p,
        Err((status, msg)) => return (status, ApiResponse::<&str>::error(msg)),
    };

    let client_id = proxies[0].client_id.clone().unwrap_or_default();
    let now = chrono::Utc::now().naive_utc();

    for proxy in &proxies {
        let old_enabled = proxy.enabled;
        if old_enabled == req.enabled {
            continue;
        }

        let mut active: crate::entity::proxy::ActiveModel = proxy.clone().into();
        active.enabled = Set(req.enabled);
        active.updated_at = Set(now);

        if let Err(e) = active.update(db).await {
            tracing::error!("更新代理 {} 状态失败: {}", proxy.id, e);
            continue;
        }

        if req.enabled {
            if let Err(e) = app_state.proxy_control.start_proxy(&client_id, proxy.id).await {
                tracing::warn!("启动代理监听器失败 (ID: {}): {}", proxy.id, e);
            }
        } else if let Err(e) = app_state.proxy_control.stop_proxy(&client_id, proxy.id).await {
            tracing::warn!("停止代理监听器失败 (ID: {}): {}", proxy.id, e);
        }
    }

    info!("代理组 {} 已{}", group_id, if req.enabled { "启用" } else { "禁用" });

    // 通知客户端
    let csm = app_state.client_stream_manager.clone();
    let client_id_notify = client_id.clone();
    tokio::spawn(async move {
        csm.notify_proxy_change(&client_id_notify).await;
    });

    (StatusCode::OK, ApiResponse::success("操作成功"))
}

pub async fn delete_proxy_group(
    Path(group_id): Path<String>,
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<&str>::error("Not authenticated".to_string())),
    };

    let db = get_connection().await;

    let proxies = match super::verify_proxy_group_ownership(&auth_user, &group_id, db).await {
        Ok(p) => p,
        Err((status, msg)) => return (status, ApiResponse::<&str>::error(msg)),
    };

    let client_id = proxies[0].client_id.clone().unwrap_or_default();
    let count = proxies.len();

    for proxy in &proxies {
        if let Err(error) = app_state
            .proxy_control
            .stop_proxy(&client_id, proxy.id)
            .await
        {
            tracing::warn!(%error, proxy_id = proxy.id, "停止代理监听器失败");
        }
        let _ = Proxy::delete_by_id(proxy.id).exec(db).await;
    }

    info!("代理组 {} 已删除（共 {} 个）", group_id, count);

    // 通知客户端
    let csm = app_state.client_stream_manager.clone();
    let client_id_notify = client_id.clone();
    tokio::spawn(async move {
        csm.notify_proxy_change(&client_id_notify).await;
    });

    (StatusCode::OK, ApiResponse::success("代理组删除成功"))
}

#[derive(Deserialize)]
pub struct UpdateGroupRequest {
    pub name: Option<String>,
    #[serde(rename = "type")]
    pub proxy_type: Option<String>,
    #[serde(rename = "localIP")]
    pub local_ip: Option<String>,
    #[serde(rename = "localPort")]
    pub local_port: Option<u16>,
}

pub async fn update_proxy_group(
    Path(group_id): Path<String>,
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
    Json(req): Json<UpdateGroupRequest>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<&str>::error("Not authenticated".to_string())),
    };

    if req.proxy_type.as_deref().is_some_and(|kind| !matches!(kind, "tcp" | "udp")) {
        return (StatusCode::BAD_REQUEST, ApiResponse::<&str>::error("代理组仅支持 TCP/UDP".into()));
    }

    let db = get_connection().await;

    let proxies = match super::verify_proxy_group_ownership(&auth_user, &group_id, db).await {
        Ok(p) => p,
        Err((status, msg)) => return (status, ApiResponse::<&str>::error(msg)),
    };

    let client_id = proxies[0].client_id.clone().unwrap_or_default();
    let now = chrono::Utc::now().naive_utc();
    let mut config_changed = false;

    for proxy in &proxies {
        let mut active: crate::entity::proxy::ActiveModel = proxy.clone().into();
        let mut changed = false;

        if let Some(ref name) = req.name {
            // 更新名称：保留 -port 后缀
            let new_name = if proxies.len() > 1 {
                format!("{}-{}", name, proxy.remote_port)
            } else {
                name.clone()
            };
            active.name = Set(new_name);
            changed = true;
        }
        if let Some(ref proxy_type) = req.proxy_type {
            if proxy_type != &proxy.proxy_type {
                config_changed = true;
            }
            active.proxy_type = Set(proxy_type.clone());
            changed = true;
        }
        if let Some(ref local_ip) = req.local_ip {
            if local_ip != &proxy.local_ip {
                config_changed = true;
            }
            active.local_ip = Set(local_ip.clone());
            changed = true;
        }
        if let Some(local_port) = req.local_port {
            if local_port != proxy.local_port {
                config_changed = true;
            }
            active.local_port = Set(local_port);
            changed = true;
        }

        if changed {
            active.updated_at = Set(now);
            if let Err(e) = active.update(db).await {
                tracing::error!("更新代理 {} 失败: {}", proxy.id, e);
            }
        }
    }

    // 如果配置变更且代理已启用，重启监听器
    if config_changed {
        for proxy in &proxies {
            if proxy.enabled {
                let _ = app_state.proxy_control.stop_proxy(&client_id, proxy.id).await;
                if let Err(e) = app_state.proxy_control.start_proxy(&client_id, proxy.id).await {
                    tracing::error!("重启代理监听器失败 (ID: {}): {}", proxy.id, e);
                }
            }
        }

        // 通知客户端
        let csm = app_state.client_stream_manager.clone();
        let client_id_notify = client_id.clone();
        tokio::spawn(async move {
            csm.notify_proxy_change(&client_id_notify).await;
        });
    }

    info!("代理组 {} 已更新", group_id);
    (StatusCode::OK, ApiResponse::success("代理组更新成功"))
}

#[derive(Deserialize)]
pub struct AddPortsToGroupRequest {
    #[serde(rename = "localPorts")]
    pub local_ports: Vec<u16>,
    #[serde(rename = "remotePorts")]
    pub remote_ports: Vec<u16>,
}

/// 向已有代理组追加端口（继承组的 client/name/type/localIP/nodeId）
pub async fn add_ports_to_proxy_group(
    Path(group_id): Path<String>,
    Extension(auth_user_opt): Extension<Option<AuthUser>>,
    Extension(app_state): Extension<AppState>,
    Json(req): Json<AddPortsToGroupRequest>,
) -> impl IntoResponse {
    let auth_user = match auth_user_opt {
        Some(user) => user,
        None => return (StatusCode::UNAUTHORIZED, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("未认证".to_string())),
    };

    if req.remote_ports.is_empty() {
        return (StatusCode::BAD_REQUEST, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("远程端口列表不能为空".to_string()));
    }
    if req.local_ports.len() != 1 && req.local_ports.len() != req.remote_ports.len() {
        return (StatusCode::BAD_REQUEST, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
            format!("本地端口数量（{}）必须为 1 或与远程端口数量（{}）一致", req.local_ports.len(), req.remote_ports.len()),
        ));
    }

    let db = get_connection().await;

    let existing = match super::verify_proxy_group_ownership(&auth_user, &group_id, db).await {
        Ok(p) => p,
        Err((status, msg)) => return (status, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(msg)),
    };

    let template = &existing[0];
    let client_id = template.client_id.clone().unwrap_or_default();
    let proxy_type = template.proxy_type.clone();
    let local_ip = template.local_ip.clone();
    let node_id = template.node_id;
    // 取去掉 -port 后缀的基础名（与 batch_create 保持一致）
    let base_name = {
        let n = &template.name;
        if let Some(idx) = n.rfind('-') {
            let suffix = &n[idx + 1..];
            if suffix.chars().all(|c| c.is_ascii_digit()) {
                n[..idx].to_string()
            } else {
                n.clone()
            }
        } else {
            n.clone()
        }
    };

    // 端口限制 + 节点限制 + 唯一性
    let parsed_client_id: i64 = match client_id.parse() {
        Ok(id) => id,
        Err(_) => return (StatusCode::BAD_REQUEST, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("无效的客户端 ID: {}", client_id))),
    };
    let client = match crate::entity::Client::find_by_id(parsed_client_id).one(db).await {
        Ok(Some(c)) => c,
        Ok(None) => return (StatusCode::NOT_FOUND, ApiResponse::<Vec<crate::entity::proxy::Model>>::error("客户端不存在".to_string())),
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("查询客户端失败: {}", e))),
    };

    if !auth_user.is_admin {
        if let Some(user_id) = client.user_id {
            for &remote_port in &req.remote_ports {
                match crate::port_limiter::validate_user_port_limit(user_id, remote_port, db).await {
                    Ok((allowed, reason)) => {
                        if !allowed {
                            return (StatusCode::FORBIDDEN, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(reason));
                        }
                    }
                    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("验证端口限制失败: {}", e))),
                }
            }
        }
    }

    for &remote_port in &req.remote_ports {
        if let Some(nid) = node_id {
            match crate::node_limiter::validate_node_proxy_limit(nid, remote_port, db).await {
                Ok((allowed, reason)) => {
                    if !allowed {
                        return (StatusCode::FORBIDDEN, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(reason));
                    }
                }
                Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("验证节点限制失败: {}", e))),
            }
        }

        let mut port_query = Proxy::find()
            .filter(crate::entity::proxy::Column::RemotePort.eq(remote_port))
            .filter(crate::entity::proxy::Column::Enabled.eq(true));
        if let Some(nid) = node_id {
            port_query = port_query.filter(crate::entity::proxy::Column::NodeId.eq(nid));
        } else {
            port_query = port_query.filter(crate::entity::proxy::Column::NodeId.is_null());
        }
        match port_query.one(db).await {
            Ok(Some(existing_proxy)) => {
                return (StatusCode::CONFLICT, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                    format!("远程端口 {} 已被代理「{}」占用", remote_port, existing_proxy.name),
                ));
            }
            Ok(None) => {}
            Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(format!("检查端口占用失败: {}", e))),
        }
    }

    let now = chrono::Utc::now().naive_utc();
    let mut created_proxies: Vec<crate::entity::proxy::Model> = Vec::new();

    for (i, &remote_port) in req.remote_ports.iter().enumerate() {
        let local_port = if req.local_ports.len() == 1 { req.local_ports[0] } else { req.local_ports[i] };
        let new_proxy = crate::entity::proxy::ActiveModel {
            id: NotSet,
            client_id: Set(Some(client_id.clone())),
            user_id: Set(None),
            upstream_url: Set(String::new()),
            name: Set(format!("{}-{}", base_name, remote_port)),
            proxy_type: Set(proxy_type.clone()),
            domain: Set(String::new()),
            local_ip: Set(local_ip.clone()),
            local_port: Set(local_port),
            remote_port: Set(remote_port),
            enabled: Set(true),
            node_id: Set(node_id),
            group_id: Set(Some(group_id.clone())),
            total_bytes_sent: Set(0),
            total_bytes_received: Set(0),
            created_at: Set(now),
            updated_at: Set(now),
        };
        match new_proxy.insert(db).await {
            Ok(proxy) => {
                if let Err(e) = app_state.proxy_control.start_proxy(&client_id, proxy.id).await {
                    tracing::warn!("追加端口：启动监听器失败，回滚: {}", e);
                    for p in &created_proxies {
                        let _ = app_state.proxy_control.stop_proxy(&client_id, p.id).await;
                        let _ = Proxy::delete_by_id(p.id).exec(db).await;
                    }
                    let _ = Proxy::delete_by_id(proxy.id).exec(db).await;
                    return (StatusCode::CONFLICT, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                        format!("端口 {} 启动监听器失败: {}", remote_port, e),
                    ));
                }
                created_proxies.push(proxy);
            }
            Err(e) => {
                for p in &created_proxies {
                    let _ = app_state.proxy_control.stop_proxy(&client_id, p.id).await;
                    let _ = Proxy::delete_by_id(p.id).exec(db).await;
                }
                return (StatusCode::INTERNAL_SERVER_ERROR, ApiResponse::<Vec<crate::entity::proxy::Model>>::error(
                    format!("创建代理失败: {}", e),
                ));
            }
        }
    }

    info!("向代理组 {} 追加 {} 个端口", group_id, created_proxies.len());

    let csm = app_state.client_stream_manager.clone();
    let client_id_notify = client_id.clone();
    tokio::spawn(async move {
        csm.notify_proxy_change(&client_id_notify).await;
    });

    (StatusCode::OK, ApiResponse::success(created_proxies))
}

#[cfg(test)]
mod tests {
    use super::UpdateProxyRequest;

    #[test]
    fn update_proxy_binding_fields_are_tri_state() {
        let omitted: UpdateProxyRequest = serde_json::from_str(r#"{"name":"kept"}"#).unwrap();
        assert!(omitted.client_id.is_none());
        assert!(omitted.node_id.is_none());

        let changed: UpdateProxyRequest = serde_json::from_str(
            r#"{"client_id":"42","nodeId":7}"#,
        )
        .unwrap();
        assert_eq!(changed.client_id, Some(Some("42".to_string())));
        assert_eq!(changed.node_id, Some(Some(7)));

        let cleared: UpdateProxyRequest =
            serde_json::from_str(r#"{"client_id":null,"nodeId":null}"#).unwrap();
        assert_eq!(cleared.client_id, Some(None));
        assert_eq!(cleared.node_id, Some(None));
    }
}
