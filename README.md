# Godot LSP Proxy

一个 LSP 代理服务，用于桥接 stdio 和 Godot 的 TCP LSP 服务器。

## 用途

这个代理允许任何支持 stdio LSP 的编辑器（如 OpenCode、Neovim、Helix 等）连接到 Godot 的内置 LSP 服务器。

## 工作原理

```
┌─────────────┐     stdio      ┌─────────────────┐      TCP       ┌─────────────────┐
│   编辑器    │ ◄────────────► │  godot-lsp-proxy │ ◄────────────► │  Godot Editor   │
│  (OpenCode) │                │                  │                │  (LSP Server)   │
└─────────────┘                └─────────────────┘                └─────────────────┘
```

## 连接策略（v1.1 懒连接）

Godot 的 GDScript LSP 服务器硬编码最多允许 **8 个客户端**（`LSP_MAX_CLIENTS`），超限的连接会被
accept 后立即踢掉，并在 Godot 编辑器里刷 `Max client limits reached` 报错。当多个编辑器/AI 会话
（如多个 Claude Code 终端）同时挂着代理时，旧版"启动即连、终身占用 + 3 秒盲目重连"的策略会把
槽位挤爆并造成报错刷屏。

v1.1 起代理默认采用懒连接：

- **按需建连**：启动时不连接 Godot，首条需要应答的消息到来才建连
- **空闲即断**：无在途请求且无待发消息超过 `--idle-timeout`（默认 60 秒）后主动断开，
  把槽位让给其他会话
- **无感重连**：重连后自动重放 `initialize` 握手与已打开文档（重放应答由代理吞掉，
  编辑器完全无感知）
- **指数退避**：连接失败按 3s→6s→12s→… 退避（上限 60s），超过重试预算后对挂起请求
  回复 JSON-RPC 错误（-32803）并彻底静默，直到有新请求再尝试
- **诊断缓存**：`textDocument/diagnostic`（pull 模式）始终由本地缓存应答，断开期间也可用

净效果：无论开多少个会话，稳态下只有正在活跃使用 LSP 的少数会话占用槽位，
Godot 不再刷 `Max client limits reached`。

需要旧行为时用 `--eager`（启动即连且不做空闲断开）。

## 安装

```bash
cd godot-lsp-proxy
npm install
npm run build
```

## 使用方法

### 前提条件

1. 确保 Godot 编辑器已打开你的项目
2. Godot 的 LSP 服务器会自动在后台运行

### 命令行

```bash
# 使用默认设置 (127.0.0.1:6008)
node dist/index.js

# 指定端口
node dist/index.js --port 6005

# 启用调试日志
node dist/index.js --debug

# 完整选项
node dist/index.js --host 127.0.0.1 --port 6005 --debug

# 调整空闲断开时间为 120 秒（0 = 禁用空闲断开）
node dist/index.js --port 6005 --idle-timeout 120

# 恢复 v1.0 行为（启动即连接、不做空闲断开）
node dist/index.js --port 6005 --eager
```

全部选项见 `godot-lsp-proxy --help`。

### 在 Claude Code 插件中配置（.lsp.json）

```json
{
  "gdscript": {
    "command": "C:\\PROGRA~1\\nodejs\\npx.cmd",
    "args": ["github:15195999826/godot-lsp-proxy", "--port", "6005"],
    "extensionToLanguage": {
      ".gd": "gdscript"
    }
  }
}
```

> 注意：`npx github:...` 会缓存已安装的版本（`%LocalAppData%\npm-cache\_npx\`），
> 仓库更新后需删除对应缓存目录才会拉取新版。用 `npx github:15195999826/godot-lsp-proxy --version`
> 可确认实际运行的版本。

### 在 OpenCode 中配置

在你的 OpenCode LSP 配置中添加：

```json
{
  "gdscript": {
    "command": "node",
    "args": ["path/to/godot-lsp-proxy/dist/index.js"],
    "filetypes": ["gdscript", "gd"]
  }
}
```

### 在其他编辑器中配置

#### Neovim (nvim-lspconfig)

```lua
local lspconfig = require('lspconfig')
local configs = require('lspconfig.configs')

configs.gdscript = {
  default_config = {
    cmd = { 'node', 'path/to/godot-lsp-proxy/dist/index.js' },
    filetypes = { 'gdscript', 'gd' },
    root_dir = lspconfig.util.root_pattern('project.godot'),
  },
}

lspconfig.gdscript.setup{}
```

#### Helix

在 `languages.toml` 中：

```toml
[[language]]
name = "gdscript"
scope = "source.gdscript"
file-types = ["gd"]
roots = ["project.godot"]
language-servers = ["godot-lsp"]

[language-server.godot-lsp]
command = "node"
args = ["path/to/godot-lsp-proxy/dist/index.js"]
```

## 端口说明

- Godot 4.x: 默认端口 `6005`
- Godot 3.x: 默认端口 `6005`

如果连接失败，请检查 Godot 编辑器是否已打开，或尝试切换端口。

## 功能支持

通过此代理，你可以获得 Godot LSP 提供的所有功能：

- 代码补全
- 悬停文档
- 跳转到定义
- 查找引用
- 符号搜索
- 诊断信息
- 代码格式化

## 故障排除

### 连接失败

1. 确保 Godot 编辑器已打开
2. 检查端口是否正确（Godot 4 用 6005，Godot 3 用 6005）
3. 使用 `--debug` 参数查看详细日志

### 日志位置

所有日志输出到 stderr，不会干扰 LSP 通信。

## License

MIT
