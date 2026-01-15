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
node dist/index.js --host 127.0.0.1 --port 6008 --debug
```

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

- Godot 4.x: 默认端口 `6008`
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
2. 检查端口是否正确（Godot 4 用 6008，Godot 3 用 6005）
3. 使用 `--debug` 参数查看详细日志

### 日志位置

所有日志输出到 stderr，不会干扰 LSP 通信。

## License

MIT
