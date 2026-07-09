#!/usr/bin/env node
"use strict";
/**
 * Godot LSP Proxy
 *
 * 这是一个 LSP 代理服务，用于桥接 stdio 和 Godot 的 TCP LSP 服务器。
 *
 * 工作原理：
 * 1. 通过 stdio 接收来自编辑器（如 OpenCode）的 LSP 请求
 * 2. 通过 TCP 转发到 Godot 的 LSP 服务器
 * 3. 将 Godot 的响应通过 stdio 返回给编辑器
 *
 * 使用方法：
 *   godot-lsp-proxy [--host <host>] [--port <port>]
 *
 * 默认连接到 127.0.0.1:6008
 */
Object.defineProperty(exports, "__esModule", { value: true });
const proxy_1 = require("./proxy");
const args_1 = require("./args");
const logger_1 = require("./logger");
const args = (0, args_1.parseArgs)(process.argv.slice(2));
const proxy = new proxy_1.GodotLspProxy({
    host: args.host,
    port: args.port,
    debug: args.debug,
    idleTimeoutMs: args.idleTimeoutMs,
    retryBaseMs: args.retryBaseMs,
    retryMaxMs: args.retryMaxMs,
    maxRetries: args.maxRetries,
    initializeMaxRetries: args.initializeMaxRetries,
    eager: args.eager,
});
proxy.start();
logger_1.log.info('Godot LSP Proxy 已启动');
logger_1.log.info(`日志文件路径: ${(0, logger_1.getLogFilePath)()}`);
console.error(`日志文件: ${(0, logger_1.getLogFilePath)()}`);
//# sourceMappingURL=index.js.map