<div align="center">

# OxiProxy

**基于 Rust 的高性能内网穿透工具**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Rust](https://img.shields.io/badge/Rust-2021_Edition-orange.svg)](https://www.rust-lang.org/)
[![QUIC](https://img.shields.io/badge/Protocol-QUIC%2FKCP%2FTCP-blue.svg)](https://quicwg.org/)

一个现代化的内网穿透解决方案，采用 Rust + QUIC/KCP/TCP + React 技术栈，提供三层架构的高性能反向代理服务。

[快速开始](#-快速开始) | [安装教程](#-安装教程) | [配置说明](#-配置说明) | [Web 管理界面](#-web-管理界面) | [架构](#-架构)

</div>

## 特性

| 特性 | 说明 |
|------|------|
| **高性能** | 基于 Rust + QUIC/KCP/TCP 协议，低延迟、高并发 |
| **安全可靠** | 自动化证书管理 + TLS 加密传输 + Token/JWT 认证 |
| **三层架构** | Controller + Node + Client 灵活部署 |
| **跨平台** | 支持 Linux、Windows、macOS (amd64/arm64) |
| **易于使用** | 一键安装脚本 + Web 可视化管理界面 |
| **多协议** | 支持 QUIC（默认）、KCP、TCP 三种隧道协议，适配不同网络环境 |
| **证书管理** | 自动生成、分发、验证证书，零配置安全连接 |
| **自动重连** | 客户端/节点断线自动重连，服务稳定 |
| **自动更新** | 支持远程自动更新所有组件，运维便捷 |
| **流量管控** | 实时流量统计，支持用户配额管理 |
| **多用户** | 支持多用户、多节点、多客户端、多隧道管理 |
| **公网反向代理** | Node 直接连接 HTTP/HTTPS 目标，无需安装或创建 Client |
| **订阅套餐** | 支持订阅套餐，灵活分配节点和流量配额 |

<details>
<summary><b>功能详情</b></summary>

**Controller（控制器）**：Web 管理界面、RESTful API、gRPC 服务、SQLite 持久化、JWT 认证、流量统计、用户权限管理、订阅套餐、在线状态监控

**Node（节点服务器）**：QUIC/KCP/TCP 隧道服务、gRPC 连接 Controller、流量记录与批量上报、内存日志缓冲、自动更新

**Client（客户端）**：gRPC 连接 Controller、TCP/UDP 代理、多隧道并发、自动重连、Windows 服务模式、Unix 守护进程模式、自动更新

**Dashboard（Web 界面）**：React 19 + TypeScript + shadcn/ui + Tailwind CSS 4，仪表盘、用户管理、客户端管理、节点管理、隧道管理、流量统计、订阅套餐管理

</details>

## 快速开始

只需三步，即可完成内网穿透部署。

### 1. 安装 Controller（服务端）

在公网服务器上执行：

```bash
curl -fsSL https://raw.githubusercontent.com/oxiproxy/oxiproxy/master/install.sh | bash
```

国内网络也可以使用 jsDelivr 镜像仓库：

```bash
curl -fsSL https://cdn.jsdelivr.net/gh/oxiproxy/oxiproxy@master/install.sh | bash
```

如果 jsDelivr 不可用，可使用 GitHub 代理：

```bash
curl -fsSL https://gh-proxy.com/https://raw.githubusercontent.com/oxiproxy/oxiproxy/master/install.sh | bash
```

选择安装 `controller`，安装完成后启动：

```bash
cd /opt/oxiproxy
./controller
```

首次启动会自动生成 admin 密码，保存在 `data/admin_password.txt`。

### 2. 登录 Web 管理界面

打开 `http://your-server-ip:3000`，使用 admin 账号和生成的密码登录。

在管理界面中完成以下操作：
1. **节点管理** → 创建节点 → 复制节点 Token
2. 在同一台服务器上安装并启动 Node（见下方）
3. **客户端管理** → 创建客户端 → 复制客户端 Token
4. **隧道管理** → 创建隧道 → 配置端口映射

### 3. 安装 Node 和 Client

**安装 Node（节点服务器，与 Controller 可部署在同一台或不同服务器）：**

```bash
curl -fsSL https://raw.githubusercontent.com/oxiproxy/oxiproxy/master/install.sh | bash
# 选择安装 node

/opt/oxiproxy/node start --controller-url http://your-server-ip:3100 --token <node-token>
```

**安装 Client（内网机器上）：**

```bash
curl -fsSL https://raw.githubusercontent.com/oxiproxy/oxiproxy/master/install.sh | bash
# 选择安装 client

/opt/oxiproxy/client start --controller-url http://your-server-ip:3100 --token <client-token>
```

Client 和 Node 每 15 秒向 Controller 发送心跳，连续 45 秒未收到心跳响应会关闭旧连接并自动重连。
首次连接失败也会持续重试；重试间隔从 1 秒指数增长至 60 秒，并加入 ±20% 抖动。
升级重连逻辑需要更新 Client 和 Node 二进制，仅更新 Controller 不会改变旧版本客户端的行为。

### 在线修改隧道配置

在「节点管理」修改隧道协议、地址或端口后，Client 会自动重建受影响的隧道。切换时该节点的连接可能短暂中断。修改 KCP 参数或 QUIC 证书指纹时，只有使用对应协议的连接需要重建。

建议先升级 Client 和 Node，再升级 Controller。旧版 Client 可能继续使用原协议，需要重启才能重新加载配置。在线更换端口需要 Node 支持，若新端口已被占用，系统会保留原监听。请提前在防火墙和端口映射中放行目标端口，QUIC 和 KCP 使用 UDP，TCP 隧道使用 TCP。

在「代理管理」编辑单条代理时，可以直接更换绑定的 Client 或 Node。Controller 会先停止旧监听器，校验新节点和端口限制，保存新绑定并启动目标监听器，然后向旧、新 Client 推送完整代理列表。迁移期间该代理会短暂中断；目标节点离线、端口冲突或新监听启动失败时会保留原绑定并尝试恢复旧监听器。代理组需使用组级编辑，暂不支持只迁移组内部分端口。

### 使用示例

在 Web 管理界面创建隧道后，即可通过 Node 的公网 IP 访问内网服务：

| 场景 | 本地端口 | 远程端口 | 访问方式 |
|------|---------|---------|----------|
| SSH | 22 | 2222 | `ssh -p 2222 user@node-ip` |
| 远程桌面 | 3389 | 33389 | RDP 连接 `node-ip:33389` |
| Web 服务 | 80 | 8080 | 访问 `http://node-ip:8080` |
| MySQL | 3306 | 13306 | 连接 `node-ip:13306` |

## 安装教程

| 方式 | 适用场景 | 难度 |
|------|---------|------|
| [一键安装脚本](#一键安装脚本推荐) | Linux/macOS 快速部署，推荐 | ⭐ |
| [Docker Compose](#docker-compose-安装) | 容器化部署 | ⭐⭐ |
| [Docker](#docker-安装) | 单容器部署 | ⭐⭐ |
| [原生安装](#原生安装) | 手动下载或源码编译 | ⭐⭐⭐ |

### 一键安装脚本（推荐）

适用于 Linux 和 macOS，支持镜像加速（国内服务器友好）：

```bash
curl -fsSL https://raw.githubusercontent.com/oxiproxy/oxiproxy/master/install.sh | bash
```

脚本支持：

- **交互式选择** 安装组件（controller / node / client / 全部）
- **自动检测架构**（x86_64 / ARM64）
- **多镜像源** 自动切换（GitHub、ghfast.top、gh-proxy.com、ghproxy.cc）
- **指定版本** 和安装目录
- **更新** 已安装的组件

安装完成后启动服务：

```bash
# Controller
/opt/oxiproxy/controller

# Node（隧道端口由 Controller 下发，无需手动指定）
/opt/oxiproxy/node start --controller-url http://controller-ip:3100 --token <node-token>

# Client
/opt/oxiproxy/client start --controller-url http://controller-ip:3100 --token <client-token>
```

<details>
<summary><b>守护进程模式（后台运行）</b></summary>

```bash
# Linux/macOS —— 使用 daemon 子命令
/opt/oxiproxy/node daemon --controller-url http://controller-ip:3100 --token <token>
/opt/oxiproxy/client daemon --controller-url http://controller-ip:3100 --token <token>

# 或配置为 systemd 服务（见下方）
```

</details>

<details>
<summary><b>配置为 systemd 服务 (Linux)</b></summary>

**Controller 服务：**
```bash
sudo tee /etc/systemd/system/oxiproxy-controller.service > /dev/null << EOF
[Unit]
Description=OxiProxy Controller
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/oxiproxy
ExecStart=/opt/oxiproxy/controller
Restart=always

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now oxiproxy-controller
```

**Node 服务：**
```bash
sudo tee /etc/systemd/system/oxiproxy-node.service > /dev/null << EOF
[Unit]
Description=OxiProxy Node
After=network.target

[Service]
Type=simple
ExecStart=/opt/oxiproxy/node start --controller-url http://controller-ip:3100 --token your-node-token
Restart=always

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now oxiproxy-node
```

**Client 服务：**
```bash
sudo tee /etc/systemd/system/oxiproxy-client.service > /dev/null << EOF
[Unit]
Description=OxiProxy Client
After=network.target

[Service]
Type=simple
ExecStart=/opt/oxiproxy/client start --controller-url http://controller-ip:3100 --token your-client-token
Restart=always

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now oxiproxy-client
```

</details>

<details>
<summary><b>Windows 服务模式</b></summary>

```powershell
# 安装为 Windows 服务（需要管理员权限）
.\client.exe install-service --controller-url http://your-server-ip:3100 --token your-client-token

# 启动/停止服务
sc start OxiProxyClient
sc stop OxiProxyClient

# 卸载服务
.\client.exe uninstall-service
```

</details>

---

### Docker Compose 安装

<details>
<summary><b>前置要求：安装 Docker</b></summary>

**Linux (Ubuntu/Debian/CentOS):**
```bash
curl -fsSL https://get.docker.com | sh
sudo systemctl enable --now docker
sudo usermod -aG docker $USER && newgrp docker
```

**Windows/macOS:** 下载安装 [Docker Desktop](https://www.docker.com/products/docker-desktop/)

</details>

#### 部署 Controller + Node

```bash
mkdir -p /opt/oxiproxy && cd /opt/oxiproxy

# 下载配置文件
curl -O https://raw.githubusercontent.com/oxiproxy/oxiproxy/master/docker/docker-compose.yml

# 启动服务
mkdir -p data && docker compose up -d

# 获取 admin 初始密码
docker compose logs controller
```

> **重要**: 首次启动后查看日志获取 admin 密码，访问 `http://your-server-ip:3000` 登录。密码也保存在 `data/admin_password.txt` 中。

#### 部署 Client

```bash
mkdir -p /opt/oxiproxy-client && cd /opt/oxiproxy-client

cat > docker-compose.yml << 'EOF'
services:
  client:
    image: ghcr.io/oxiproxy/oxiproxy:latest
    container_name: oxiproxy-client
    restart: unless-stopped
    network_mode: host
    environment:
      - TZ=Asia/Shanghai
      - RUST_LOG=info,tokio_kcp=off
    command:
      - /app/client
      - start
      - --controller-url
      - http://your-server-ip:3100
      - --token
      - your-client-token
EOF

docker compose up -d
```

<details>
<summary><b>常用命令</b></summary>

```bash
docker compose up -d                          # 启动
docker compose stop                           # 停止
docker compose restart                        # 重启
docker compose logs -f                        # 查看日志
docker compose pull && docker compose up -d   # 更新
```

</details>

---

### Docker 安装

<details>
<summary><b>Controller</b></summary>

```bash
mkdir -p /opt/oxiproxy/data && cd /opt/oxiproxy

docker run -d --name oxiproxy-controller --restart unless-stopped \
  -p 3000:3000/tcp -p 3100:3100/tcp \
  -v $(pwd)/data:/app/data \
  -e TZ=Asia/Shanghai -e RUST_LOG=info,tokio_kcp=off \
  ghcr.io/oxiproxy/oxiproxy:latest /app/controller

docker logs -f oxiproxy-controller  # 获取 admin 初始密码
```

</details>

<details>
<summary><b>Node</b></summary>

```bash
docker run -d --name oxiproxy-node --restart unless-stopped \
  -p 7000:7000/udp -p 7000:7000/tcp \
  -e TZ=Asia/Shanghai -e RUST_LOG=info,tokio_kcp=off \
  ghcr.io/oxiproxy/oxiproxy:latest \
  /app/node start --controller-url http://your-controller-ip:3100 --token your-node-token
```

> Node 隧道端口由 Controller 下发，默认使用 QUIC (UDP)。如使用 TCP 协议，需同时放行 TCP 端口。

</details>

<details>
<summary><b>Client</b></summary>

```bash
docker run -d --name oxiproxy-client --restart unless-stopped \
  --network host \
  -e TZ=Asia/Shanghai -e RUST_LOG=info,tokio_kcp=off \
  ghcr.io/oxiproxy/oxiproxy:latest \
  /app/client start --controller-url http://your-controller-ip:3100 --token your-client-token
```

</details>

---

### 原生安装

<details>
<summary><b>预编译二进制文件</b></summary>

从 [Releases](https://github.com/oxiproxy/oxiproxy/releases) 下载对应平台的压缩包：

| 平台 | 下载文件 |
|------|---------|
| Linux x86_64 | `*-x86_64-unknown-linux-gnu.tar.gz` |
| Linux ARM64 | `*-aarch64-unknown-linux-gnu.tar.gz` |
| Windows x86_64 | `*-x86_64-pc-windows-msvc.zip` |
| macOS Intel | `*-x86_64-apple-darwin.tar.gz` |
| macOS Apple Silicon | `*-aarch64-apple-darwin.tar.gz` |

每个组件（controller / node / client）独立打包。

</details>

<details>
<summary><b>从源码编译</b></summary>

**环境要求**: Rust 1.85+, Bun 1.0+, Protobuf Compiler, Git

```bash
git clone https://github.com/oxiproxy/oxiproxy.git && cd oxiproxy

# 构建后端
cargo build --release

# 构建前端
cd dashboard && bun install && bun run build

# 可执行文件位于: target/release/controller, target/release/node, target/release/client
# 前端静态文件输出到: dist/
```

</details>

## 配置说明

### 端口说明

| 端口 | 协议 | 组件 | 说明 |
|------|------|------|------|
| 3000 | TCP | Controller | Web 管理界面 |
| 3100 | TCP | Controller | gRPC 服务（Node/Client 连接） |
| 7000 | UDP/TCP | Node | QUIC/KCP (UDP) 或 TCP 隧道服务（端口由 Controller 下发） |

<details>
<summary><b>配置防火墙</b></summary>

```bash
# Ubuntu/Debian (ufw)
sudo ufw allow 3000/tcp   # Web 界面
sudo ufw allow 3100/tcp   # gRPC 服务
sudo ufw allow 7000/udp   # QUIC/KCP 隧道端口
sudo ufw allow 7000/tcp   # TCP 隧道端口（可选）
sudo ufw reload

# CentOS/RHEL (firewalld)
sudo firewall-cmd --permanent --add-port=3000/tcp
sudo firewall-cmd --permanent --add-port=3100/tcp
sudo firewall-cmd --permanent --add-port=7000/udp
sudo firewall-cmd --permanent --add-port=7000/tcp
sudo firewall-cmd --reload
```

</details>

### Controller 配置

配置优先级：环境变量 → 数据库 SystemConfig 表 → TOML 配置文件 → 默认值。

| 环境变量 | 说明 | 默认值 |
|----------|------|--------|
| `JWT_SECRET` | JWT 签名密钥 | 自动生成 |
| `DATABASE_URL` | SQLite 数据库路径 | `data/oxiproxy.db` |
| `RUST_LOG` | 日志级别 | `info` |

### QUIC 传输设置

升级 Client 和 Node 后，新建的 QUIC 隧道默认使用 `auto`。从内网下载文件时主要由 Client 发送，向内网上传时主要由 Node 发送。两端可分别设置环境变量，重启对应进程后生效。此优化不需要更新 Controller 或修改数据库。

| 环境变量 | 默认值 | 作用 |
|---|---|---|
| `OXIPROXY_QUIC_CC` | `auto` | 选择本端的拥塞控制策略，可设为 `auto`、`cubic` 或 `bbr`。无效值会记录警告并使用 `cubic`。 |
| `OXIPROXY_QUIC_STATS` | 关闭 | 设为 `1` 后，在现有的心跳或健康检查周期内记录 INFO 级别的连接统计。 |

`auto` 以 CUBIC 启动，同时采集 BBR 的带宽估计。发生丢包或收到显式拥塞通知后，取两个拥塞窗口的较小值。零星丢包由 BBR 处理，密集丢包会同时收紧 CUBIC 上限。往返延迟明显增加时会放慢窗口增长，减少排队。Quinn 的 BBR 实现仍为实验性功能。若某条线路表现不佳，可用 `cubic` 单独对照原有的拥塞控制算法，或用 `bbr` 测试不带 CUBIC 上限的效果。

单流接收窗口为 8 MiB，每条连接的收发窗口上限各为 32 MiB。窗口按需使用，高并发时需留意内存占用。UDP 套接字会尝试将收发缓冲区分别增大到 4 MiB，实际值由操作系统决定。以上设置不会修改内核参数，也不会取消节点的总带宽限制。

排查下载停顿时，查看发送端同一连接的相邻两条统计日志。`rtt` 是当前往返延迟，`cwnd` 和 `mtu` 以字节计。比较 `sent`、`lost`、`lost_bytes`、`congestion`、`black_holes` 的增量，可以判断是否出现集中丢包、拥塞或路径 MTU 问题。`tx_bytes` 和 `rx_bytes` 统计 UDP 传输量，包含协议开销和重传数据。重连后计数重新开始。

### Node 命令行参数

Node 使用子命令模式：`node <子命令> [参数]`

| 子命令 | 说明 |
|--------|------|
| `start` | 前台运行节点服务器 |
| `daemon` | 以守护进程模式运行（含 `--pid-file`、`--log-dir`） |
| `stop` | 停止运行中的守护进程（含 `--pid-file`） |
| `restart` | 重启已安装的 systemd 服务（仅 Linux，支持 `--service-name`） |
| `update` | 自动更新到最新版本 |

**`start` / `daemon` 通用参数：**

| 参数 | 说明 | 必需 |
|------|------|------|
| `--controller-url` | Controller gRPC 地址（如 `http://server:3100`） | 是 |
| `--token` | 节点认证令牌 | 是 |
| `--protocol` | 隧道协议（quic/kcp/tcp），默认 quic | 否 |
| `--tls-ca-cert` | 自定义 CA 证书文件路径（PEM 格式） | 否 |
| `--log-dir` | 日志目录路径（按天自动分割） | 否 |

### Client 命令行参数

Client 使用子命令模式：`client <子命令> [参数]`

| 子命令 | 说明 |
|--------|------|
| `start` | 前台运行客户端 |
| `daemon` | 以守护进程模式运行（含 `--pid-file`、`--log-dir`） |
| `stop` | 停止运行中的守护进程（含 `--pid-file`） |
| `restart` | 重启已安装的 systemd 服务（仅 Linux，支持 `--service-name`） |
| `install-service` | 安装为 Windows 服务（仅 Windows） |
| `uninstall-service` | 卸载 Windows 服务（仅 Windows） |
| `update` | 自动更新到最新版本 |

**`start` / `daemon` 通用参数：**

| 参数 | 说明 | 必需 |
|------|------|------|
| `--controller-url` | Controller gRPC 地址（如 `http://server:3100`） | 是 |
| `--token` | 客户端认证令牌 | 是 |
| `--tls-ca-cert` | 自定义 CA 证书文件路径（PEM 格式） | 否 |
| `--log-dir` | 日志目录路径（按天自动分割） | 否 |

## Web 管理界面

### 功能模块

| 模块 | 功能 |
|------|------|
| **仪表盘** | 总览统计、流量统计、实时在线状态监控 |
| **节点管理** | 查看在线状态、管理 Token、分配节点给用户 |
| **客户端管理** | 创建/删除客户端、生成 Token、查看流量统计 |
| **隧道管理** | 创建/编辑/删除隧道、支持 TCP/UDP、代理组和子代理 |
| **用户管理** | 创建/编辑/删除用户、分配节点和流量配额（管理员） |
| **订阅套餐** | 创建/编辑套餐、配置节点/客户端/流量配额 |

<details>
<summary><b>API 接口</b></summary>

Controller 提供 RESTful API，前缀为 `/api`：

| 端点 | 方法 | 说明 |
|------|------|------|
| `/auth/login` | POST | 用户登录 |
| `/auth/me` | GET | 获取当前用户信息 |
| `/dashboard/stats/{user_id}` | GET | 仪表盘统计 |
| `/clients` | GET/POST | 客户端列表/创建 |
| `/clients/{id}` | GET/DELETE | 客户端详情/删除 |
| `/proxies` | GET/POST | 隧道列表/创建 |
| `/proxies/http-https` | POST | 为同一域名同时创建 HTTP 和 HTTPS 代理 |
| `/proxies/{id}` | PUT/DELETE | 隧道更新/删除 |
| `/nodes` | GET/POST | 节点列表/创建 |
| `/nodes/{id}` | PUT/DELETE | 节点更新/删除 |
| `/traffic/overview` | GET | 流量概览 |
| `/users` | GET/POST | 用户列表/创建（管理员） |
| `/users/{id}` | PUT/DELETE | 用户更新/删除（管理员） |
| `/subscriptions` | GET/POST | 订阅套餐管理（管理员） |

</details>

## 架构

```
┌──────────────────────────────────────────────────────────────────┐
│                     OxiProxy 三层架构                             │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Dashboard (React) ──HTTP/REST──> Controller (Axum)              │
│                                        │                         │
│                                        ├──gRPC Stream──> Node    │
│                                        │                  │      │
│                                        │              QUIC/KCP/TCP   │
│                                        │                  │      │
│  本地服务 <──TCP/UDP── Client <──gRPC Stream──┘         公网服务  │
│                                                                  │
│                                 ┌──────────────┐                 │
│                                 │  SQLite DB   │                 │
│                                 └──────────────┘                 │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

### 核心组件

| 组件 | 说明 |
|------|------|
| **Controller** | 中央控制器，提供 Web 管理界面、RESTful API 和 gRPC 服务，管理所有节点和客户端 |
| **Node** | 节点服务器，提供 QUIC/KCP/TCP 隧道服务，通过 gRPC 注册到 Controller |
| **Client** | 客户端，通过 gRPC 连接 Controller 获取配置，建立到 Node 的隧道连接 |
| **Dashboard** | React 19 + TypeScript + shadcn/ui 前端管理界面 |

### 技术栈

**后端：**
- [Rust](https://www.rust-lang.org/) 2021 Edition - 系统编程语言
- [quinn](https://github.com/quinn-rs/quinn) - QUIC 协议实现
- [rcgen](https://github.com/rustls/rcgen) - 自签名证书生成
- [rustls](https://github.com/rustls/rustls) - TLS 实现（证书指纹验证）
- [tokio-kcp](https://github.com/Matrix-Zhang/tokio_kcp) + [yamux](https://github.com/libp2p/rust-yamux) - KCP/TCP 协议 + 多路复用
- [tokio](https://tokio.rs/) - 异步运行时
- [tonic](https://github.com/hyperium/tonic) - gRPC 框架
- [axum](https://github.com/tokio-rs/axum) - Web 框架
- [sea-orm](https://www.sea-ql.org/SeaORM/) - ORM 框架 (SQLite)

**前端：**
- [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [shadcn/ui](https://ui.shadcn.com/) + [Radix UI](https://www.radix-ui.com/) - UI 组件
- [Tailwind CSS 4](https://tailwindcss.com/) - 样式框架
- [Lucide](https://lucide.dev/) - 图标库
- [rolldown-vite](https://rolldown.rs/) - 构建工具

## 安全性

- **自动化证书管理**：Controller 自动为每个 Node 生成唯一证书，通过 gRPC 自动分发
- **证书指纹验证**：Client 使用 SHA-256 指纹验证 Node 证书，防止中间人攻击
- **证书自动续期**：证书有效期 10 年，提前 30 天自动更新，零配置管理
- **TLS 加密**：QUIC 协议内置 TLS 加密，隧道通信安全
- **多路复用**：KCP 和 TCP 隧道使用 yamux 多路复用，TCP 隧道适用于 UDP 受限网络
- **Token 认证**：Node 和 Client 使用 Token 进行身份验证
- **JWT 认证**：Web 界面使用 JWT 进行用户认证
- **密码加密**：用户密码使用 bcrypt 加密存储
- **权限校验**：管理员接口和资源归属权校验，防止越权访问

## 故障排除

<details>
<summary><b>Controller 启动失败</b></summary>

- 检查端口 3000 和 3100 是否被占用
- 检查数据库文件权限：`ls -la data/`
- 查看日志：`docker compose logs controller` 或控制台输出

</details>

<details>
<summary><b>Node/Client 无法连接到 Controller</b></summary>

- 确认 Controller gRPC 端口（3100）可访问
- 检查 Token 是否正确
- 检查防火墙是否放行 3100/tcp
- 查看日志排查连接错误

</details>

<details>
<summary><b>忘记 admin 密码</b></summary>

```bash
# 查看首次生成的密码
cat data/admin_password.txt

# 如果文件不存在，可以删除数据库重新生成（会清空所有数据）
rm -f data/oxiproxy.db
# 重启 controller，查看日志获取新密码
```

</details>

<details>
<summary><b>如何更新</b></summary>

已支持新下载参数的版本可在命令行选择更新包下载线路（`controller`、`node`、`client` 通用）：

```bash
# 默认手动模式：显示 GitHub 直连和默认镜像，输入编号后开始下载
./controller update

# 自定义镜像会替换默认镜像
./controller update --mirror https://your-trusted-proxy.example

# 多条候选线路，手动选择（将示例域名替换为你信任的 GitHub 下载代理）
./controller update --mirror https://proxy-a.example --mirror https://proxy-b.example

# 强制直连 / 仅在指定镜像之间选择
./controller update --source direct
./controller update --source mirror  # 仅使用默认镜像
./controller update --source mirror --mirror https://your-trusted-proxy.example

# 显式启用自动模式：并行测速，优先使用最快线路，失败时自动切换
./controller update --source auto

# 保存到 shell 环境，之后直接执行 update
export OXIPROXY_UPDATE_MIRRORS=https://proxy-a.example,https://proxy-b.example
export OXIPROXY_UPDATE_SOURCE=manual
./controller update
```

默认模式会列出线路菜单，等待输入编号；输入 `0` 可取消，直接回车不会选择任何线路。手动选择后只尝试该线路，下载失败时退出，可重新运行命令选择其他线路。`--source mirror` 配置多个镜像时也需要手动选择。脚本或非交互环境请使用 `--source direct`，或用 `--source mirror` 指定单个镜像；需要自动测速和失败切换时，显式设置 `--source auto` 或 `OXIPROXY_UPDATE_SOURCE=auto`。

镜像采用 `https://代理前缀/https://github.com/...` 拼接格式，仅支持 HTTPS 前缀，最多 8 条。默认镜像为 `https://gh-proxy.com`；`--mirror` 或 `OXIPROXY_UPDATE_MIRRORS` 会替换默认镜像；`--source direct` 可禁用镜像。请仅配置可信代理，它们会提供可执行更新包。仅自动模式会并行测速，每条读取最多 256 KiB、最多 5 秒，测速失败的线路保留为备用；完整下载每条最多等待 300 秒。该设置只影响命令行更新包下载，版本查询仍使用 GitHub API，面板远程更新和安装脚本暂不受影响。

旧版更新器的默认行为取决于已安装版本，需要先更新到包含手动选择功能的版本。若旧版尚不识别这些参数，可使用下方安装脚本更新；更新完成后仍需重启相应服务。


```bash
# 脚本安装方式 —— 重新运行安装脚本，选择「更新已安装的组件」
curl -fsSL https://raw.githubusercontent.com/oxiproxy/oxiproxy/master/install.sh | bash

# Docker 方式
docker compose pull && docker compose up -d
```

</details>

<details>
<summary><b>如何备份数据</b></summary>

```bash
tar -czf oxiproxy-backup-$(date +%Y%m%d).tar.gz data/
```

</details>

## 生产环境建议

1. **使用反向代理**：为 Web 界面配置 Nginx + HTTPS

```nginx
server {
    listen 443 ssl http2;
    server_name oxiproxy.example.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

2. **Docker 日志轮转**

```yaml
logging:
  driver: "json-file"
  options:
    max-size: "10m"
    max-file: "3"
```

3. **定期备份数据**

```bash
# 添加到 crontab
0 2 * * * cd /opt/oxiproxy && tar -czf backup/oxiproxy-$(date +\%Y\%m\%d).tar.gz data/
```

## 开发

<details>
<summary><b>开发环境搭建</b></summary>

**环境要求**: Rust 1.85+, Bun 1.0+, Protobuf Compiler (protoc)

```bash
git clone https://github.com/oxiproxy/oxiproxy.git
cd oxiproxy

# 构建所有组件
cargo build --release

# 运行 Controller
cargo run --release -p controller

# 运行 Node
cargo run --release -p node -- start --controller-url http://localhost:3100 --token <token>

# 运行 Client
cargo run --release -p client -- start --controller-url http://localhost:3100 --token <token>

# 开发 Dashboard
cd dashboard && bun install && bun run dev
```

</details>

<details>
<summary><b>测试与检查</b></summary>

```bash
cargo test                                             # 运行测试
cargo fmt                                              # 格式化代码
cargo clippy --all-targets --all-features -- -D warnings  # 静态分析
cd dashboard && bun run lint                           # 前端检查
```

构建 Dashboard 和三个 Rust 程序后，在仓库根目录运行 QUIC 端到端测试。脚本会启动临时实例，校验下载、上传和三个并发流的内容，输出吞吐量和下载时相邻两次读取的最大间隔。可用 `--tunnel-port` 固定隧道 UDP 端口，方便在独立测试网络中模拟延迟与丢包。

```bash
python3 tests/quic_transfer_e2e.py --bin-dir target/release --mib 16
OXIPROXY_QUIC_CC=cubic python3 tests/quic_transfer_e2e.py --bin-dir target/release --mib 16
```

</details>

## 贡献

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## 许可证

本项目采用 [MIT](LICENSE) 许可证。

## 致谢

- [frp](https://github.com/fatedier/frp) - 灵感来源
- [quinn](https://github.com/quinn-rs/quinn) - QUIC 协议实现
- [Tokio](https://tokio.rs/) - 异步运行时
- [shadcn/ui](https://ui.shadcn.com/) - UI 组件库

---

<div align="center">

**如果这个项目对你有帮助，请给一个 Star！**

</div>

### HTTP 域名分流与 HTTPS SNI 透传

在「代理」→「新建代理」中选择 **HTTP + HTTPS**，填写一次名称和域名，即可同时开启两个入口。HTTP 默认将节点的 80 端口转发到本地 80，HTTPS 默认将 443 转发到本地 443。两组端口都可修改，节点上的两个端口必须不同。HTTPS 透传到目标网站，由目标网站提供匹配域名的证书。

例如填写名称 `web` 后，列表会出现 `web-http` 和 `web-https` 两条规则，各占一个代理配额，可分别编辑、停用或删除。如果已创建其中一条，选择另一种单协议补齐即可。双协议创建遇到冲突或配额不足时不会覆盖已有规则，也不会只保存一条。

多个 Client 可以使用不同域名共享同一 Node 的 80、443 端口。下表的四条规则可通过两次双协议创建完成。

| 类型 | 域名 | 节点端口 | Client | 本地目标 |
|------|------|----------|--------|----------|
| HTTP | a.example.com | 80 | A | 127.0.0.1:80 |
| HTTP | b.example.com | 80 | B | 127.0.0.1:80 |
| HTTPS | a.example.com | 443 | A | 127.0.0.1:443 |
| HTTPS | b.example.com | 443 | B | 127.0.0.1:443 |

将两个域名的 DNS A 记录指向 Node 的公网 IPv4，并开放节点入口端口。若 80/443 已被普通 TCP/UDP 代理或其他服务占用，需要先迁移或停用原监听。节点隧道监听端口也不能与这些入口重叠。

- HTTP 支持 HTTP/1.0、HTTP/1.1 和 WebSocket 升级，逐个请求按 Host 选路；同一长连接切换 Host 也会重新选择 Client。保留 Host，处理逐跳头，流式传输请求和响应。未知域名返回 404，无效 Host 返回 400，已匹配但离线的 Client 返回 503，上游连接失败返回 502。
- HTTPS 从 TLS ClientHello 的可见 SNI 选择 Client，原样透传握手及后续加密数据。网站证书和私钥始终由 Client 上的网站管理；Node 不终止网站 TLS。支持握手跨 TCP 数据包及 TLS 记录分片。HTTPS 内部的 HTTP/2 等应用协议由客户端网站决定。每条 TLS 连接固定到最初 SNI 对应的 Client，无法读取加密后的 Host / :authority；不同 Client 共用覆盖多个域名的证书时，需避免浏览器 HTTP/2 跨域连接合并（例如使用各自的单域名证书）。
- 同一节点、同一端口仅允许同协议的不同域名共享。相同域名可分别配置在 80 和 443；禁用的规则不占用路由，重新启用时再次检查冲突。停止一个 Client 不会停止其他 Client 的共享监听，最后一条路由移除后释放端口。
- 域名不区分大小写，接受末尾单个点；支持精确域名和开头为 `*.` 的通配符域名，国际化域名使用 Punycode，不支持路径路由或代理组批量配置。域名代理仍按代理条目计入已有配额。
- HTTPS 缺少 SNI、SNI 未匹配或无效握手会关闭连接，无默认回退 Client。ECH 隐藏的真实域名无法用于分流。此功能不提供 UDP 443 / HTTP/3 分流，也不提供明文 HTTP/2 入口。
- 初始 HTTP 请求头等待上限为 10 秒、缓冲上限为 32 KiB；TLS ClientHello 等待上限为 10 秒、读取上限为 64 KiB；每个共享端口最多同时接收 1024 条连接。

从不支持域名分流的旧版升级时，需同时更新 Controller（含新版面板）和 Node，再创建域名代理。Controller 启动时自动迁移数据库，为旧代理填入空域名；Client 的隧道数据协议不变，无须为此功能更新 Client。Node 版本过旧时不能使用域名代理。升级前请按现有运维流程备份数据库。

#### 一次创建两个入口

向 `POST /api/proxies/http-https` 提交以下配置，成功时按 HTTP、HTTPS 的顺序返回两条代理。此接口支持与单协议相同的精确域名和通配符域名。

```json
{
  "name": "web",
  "domain": "app.example.com",
  "nodeId": 1,
  "client_id": "2",
  "localIP": "127.0.0.1",
  "http": { "remotePort": 80, "localPort": 8080 },
  "https": { "remotePort": 443, "localPort": 8443 }
}
```

使用公网直连时，省略 `client_id` 和 `localIP`，将两个入口的 `localPort` 分别换为 `upstreamUrl`。HTTPS 入口的目标必须使用 `https://`。

已支持相应单协议的部署只需更新 Controller（含面板）。本地验证可在构建面板并执行 `cargo build -p controller -p node -p client` 后运行 `python3 tests/http_https_proxy_e2e.py`。脚本通过 OpenSSL 生成临时测试证书，验证两种连接方式、端口冲突和配额回滚。

#### 公网直连（无需 Client）

在「代理」→「新建代理」将**目标连接方式**设为 **公网直连（无需 Client）**，选择 Node，填写入口域名、节点端口及目标地址。域名解析到 Node IP；Node 直接连接目标，不需要创建客户端或安装 Client。

| 入口类型 | 入口域名 / 节点端口 | 目标地址 | 行为 |
|----------|--------------------|----------|------|
| HTTP | app.example.com / 80 | `http://origin.example.net:8080` | 转发到 HTTP 目标 |
| HTTP | app.example.com / 80 | `https://origin.example.net` | Node 与目标建立 TLS，并校验目标证书 |
| HTTPS | app.example.com / 443 | `https://origin.example.net:443` | 按入口 SNI 选择目标，原样透传 TLS |

- 目标可填写域名、IPv4 或带方括号的 IPv6，端口省略时使用 HTTP 80 / HTTPS 443。地址仅包含协议、主机和端口，不包含路径前缀、查询参数、片段或登录凭据。请求路径、查询参数和正文会保留，HTTP 支持流式传输及 WebSocket。
- HTTP 直连使用目标地址作为上游 `Host`，HTTPS 上游连接使用目标主机验证证书；同时设置 `X-Forwarded-Host`、`X-Forwarded-For`、`X-Forwarded-Proto`，覆盖请求中同名的值。
- HTTPS 入口仍是 SNI 透传，Node 不终止网站 TLS，也不改写 SNI。目标服务必须能处理入口域名，且网站证书必须覆盖入口域名。不能通过此模式把 HTTPS 入口转为明文 HTTP 目标；公网直连也不提供节点网站证书终止或 HTTP/3。
- 公网直连可与同协议的 Client 域名代理共享节点端口，仍支持精确域名和通配符及已有冲突检查。TCP/UDP 和代理组使用 Client 隧道模式。
- 规则归创建用户所有，计入用户端口配额和节点代理配额；流量计入代理、每日统计、所属用户和 Node，不创建虚拟 Client。新请求会检查用户及节点流量配额，超限时 HTTP 返回 403；Controller 无法完成检查时返回 503，上游连接或 TLS 失败返回 502。
- 修改目标、启用/禁用和删除会同步节点监听；Node 启动或重新连接 Controller 时自动恢复启用的公网规则并移除失效规则。连接方式在编辑时固定，需要切换时新建规则。

API 示例（需已登录，并将 `nodeId` 替换为在线节点 ID）：

```json
{
  "name": "public-web",
  "type": "http",
  "domain": "app.example.com",
  "nodeId": 1,
  "remotePort": 80,
  "upstreamUrl": "https://origin.example.net"
}
```

升级 Controller（包含面板）和 Node 后可使用此功能，升级前备份数据库。已有 Client 规则和配置保持兼容。源码验证可在构建面板及 `cargo build -p controller -p node` 后运行 `python3 tests/direct_proxy_e2e.py`；加 `--public-origin https://example.com` 可测试真实公网 HTTPS 目标。验证程序只启动临时 Controller/Node，不创建 Client，并自动清理测试状态。

### 重启 Controller、Node 和 Client

Linux 上通过各组件的 `install` 命令安装为 systemd 服务后，可以使用：

```bash
sudo ./controller restart
sudo ./node restart
sudo ./client restart
# 自定义服务名，与 install --service-name 保持一致
sudo ./controller restart --service-name my-controller
sudo ./node restart --service-name my-node
sudo ./client restart --service-name my-client
```

命令使用 systemd 重启服务，沿用 unit 中的工作目录、用户和启动参数。服务不存在、systemctl 不可用或权限不足时返回非零退出码。此命令仅适用于 Linux systemd 服务；手动 `daemon` 模式不适用。更新二进制后执行该命令即可让服务加载新版本，再用对应组件的 `status` 命令查看状态。Node 和 Client 的重启无需重新传入 Token、Controller 地址或 TLS 参数，均沿用已安装服务的配置。

#### 通配符域名

在「代理」→「新建代理」选择 HTTP、HTTPS 或 HTTP + HTTPS，域名可填写 `*.yunnet.top`。
例如 Client1 使用 `*.yunnet.top`，Client2 使用 `nas.yunnet.top`，两条规则选择相同 Node、相同协议和节点端口：`xxx.yunnet.top` 进入 Client1，`nas.yunnet.top` 进入 Client2。

- 精确域名优先，其次是后缀最长的通配符，与创建顺序无关。例如 `*.home.yunnet.top` 优先于 `*.yunnet.top`。
- 通配符匹配一级及更深子域名，但不匹配根域名 `yunnet.top`；根域名需要单独创建规则。仅支持开头的一个 `*.`。
- 同一 Node、同一端口不允许重复的有效域名规则（忽略大小写和末尾的点），也不允许混用 HTTP、HTTPS 或普通 TCP/UDP 监听。
- 精确规则与通配符可以共存；已匹配的 Client 离线时不会回退到其他 Client。删除或禁用更具体的规则后，其域名可能由剩余通配符接管。
- DNS 需要将对应域名或泛解析指向 Node。HTTPS 证书仍由 Client 网站提供；路由支持多级子域名不代表通配符证书也覆盖多级子域名。
