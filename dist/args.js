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
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--host' && argv[i + 1]) {
            args.host = argv[++i];
        }
        else if (arg === '--port' && argv[i + 1]) {
            args.port = parseInt(argv[++i], 10);
        }
        else if (arg === '--debug' || arg === '-d') {
            args.debug = true;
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
  --host <host>   Godot LSP 服务器地址 (默认: 127.0.0.1)
  --port <port>   Godot LSP 服务器端口 (默认: 6008)
  --debug, -d     启用调试日志
  --help, -h      显示帮助信息

日志:
  日志输出到 logs/ 目录，每次启动都会新建文件。


示例:
  godot-lsp-proxy
  godot-lsp-proxy --port 6005
  godot-lsp-proxy --host localhost --port 6008 --debug

注意:
  确保 Godot 编辑器已打开并且 LSP 服务器正在运行。
  Godot 4.x 默认使用端口 6008，Godot 3.x 使用端口 6005。
`);
}
//# sourceMappingURL=args.js.map