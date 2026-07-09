"use strict";
/**
 * 命令行参数解析
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseArgs = parseArgs;
function parseArgs(argv) {
    const args = {
        host: '127.0.0.1',
        port: 6008,
        debug: false,
        idleTimeoutMs: 60000,
        retryBaseMs: 3000,
        retryMaxMs: 60000,
        maxRetries: 4,
        initializeMaxRetries: 8,
        eager: false,
    };
    const readInt = (i) => parseInt(argv[i], 10);
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--host' && argv[i + 1]) {
            args.host = argv[++i];
        }
        else if (arg === '--port' && argv[i + 1]) {
            args.port = readInt(++i);
        }
        else if (arg === '--idle-timeout' && argv[i + 1]) {
            // 单位：秒。0 表示禁用空闲断开
            args.idleTimeoutMs = readInt(++i) * 1000;
        }
        else if (arg === '--idle-timeout-ms' && argv[i + 1]) {
            args.idleTimeoutMs = readInt(++i);
        }
        else if (arg === '--retry-base-ms' && argv[i + 1]) {
            args.retryBaseMs = readInt(++i);
        }
        else if (arg === '--retry-max-ms' && argv[i + 1]) {
            args.retryMaxMs = readInt(++i);
        }
        else if (arg === '--max-retries' && argv[i + 1]) {
            args.maxRetries = readInt(++i);
        }
        else if (arg === '--init-max-retries' && argv[i + 1]) {
            args.initializeMaxRetries = readInt(++i);
        }
        else if (arg === '--eager') {
            args.eager = true;
        }
        else if (arg === '--debug' || arg === '-d') {
            args.debug = true;
        }
        else if (arg === '--version' || arg === '-v') {
            const pkg = require('../package.json');
            console.log(pkg.version);
            process.exit(0);
        }
        else if (arg === '--help' || arg === '-h') {
            printHelp();
            process.exit(0);
        }
    }
    return args;
}
function printHelp() {
    console.log(`
Godot LSP Proxy - 桥接 stdio 和 Godot TCP LSP 服务器

用法:
  godot-lsp-proxy [选项]

选项:
  --host <host>           Godot LSP 服务器地址 (默认: 127.0.0.1)
  --port <port>           Godot LSP 服务器端口 (默认: 6008)
  --idle-timeout <sec>    空闲多少秒后断开 Godot 连接、释放客户端槽位
                          (默认: 60, 0 = 禁用空闲断开)
  --max-retries <n>       连接失败的重试预算 (默认: 4)
  --init-max-retries <n>  挂起消息含 initialize 时的重试预算 (默认: 8)
  --retry-base-ms <ms>    重试退避基础间隔 (默认: 3000)
  --retry-max-ms <ms>     重试退避间隔上限 (默认: 60000)
  --eager                 旧行为: 启动即连接且不做空闲断开
  --debug, -d             启用调试日志
  --version, -v           显示版本号
  --help, -h              显示帮助信息

连接策略 (v1.1 懒连接):
  Godot 的 GDScript LSP 服务器最多允许 8 个客户端 (LSP_MAX_CLIENTS)。
  代理默认按需建连、空闲即断，多个编辑器会话不会长期挤占槽位；
  断线重连后自动重放 initialize 握手与已打开文档，编辑器无感知。

示例:
  godot-lsp-proxy --port 6005
  godot-lsp-proxy --port 6005 --idle-timeout 120
  godot-lsp-proxy --host localhost --port 6008 --debug

注意:
  确保 Godot 编辑器已打开并且 LSP 服务器正在运行。
  Godot 4.x 默认使用端口 6005。
`);
}
//# sourceMappingURL=args.js.map