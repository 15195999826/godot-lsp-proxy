"use strict";
/**
 * Godot LSP 代理
 *
 * 核心代理类，负责：
 * 1. 通过 stdio 接收来自编辑器的 LSP 请求
 * 2. 通过 TCP 连接到 Godot LSP 服务器
 * 3. 双向转发消息
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.GodotLspProxy = void 0;
const net = __importStar(require("net"));
const message_buffer_1 = require("./message-buffer");
const logger_1 = require("./logger");
const uri_normalizer_1 = require("./uri-normalizer");
const uri_normalizer_2 = require("./uri-normalizer");
class GodotLspProxy {
    summarizeMessage(message, direction) {
        const summary = {
            direction,
            sizeBytes: Buffer.byteLength(message, 'utf8'),
            type: 'unknown',
        };
        try {
            const parsed = JSON.parse(message);
            summary.method = parsed.method;
            summary.id = parsed.id ?? null;
            if (parsed.method && typeof parsed.id !== 'undefined') {
                summary.type = 'request';
            }
            else if (parsed.method) {
                summary.type = 'notification';
            }
            else if (typeof parsed.id !== 'undefined') {
                summary.type = 'response';
            }
        }
        catch (error) {
        }
        return summary;
    }
    logMessageSummary(message, direction) {
        if (!this.options.debug) {
            return;
        }
        const summary = this.summarizeMessage(message, direction);
        const method = summary.method ?? '-';
        logger_1.log.info(`[${summary.direction}] ${summary.type} ${method}`);
    }
    normalizeDiagnosticUri(uri) {
        const normalized = (0, uri_normalizer_2.normalizeFileUri)(uri);
        return normalized.replace(/file:\/\/\/([A-Za-z])%3A/gi, 'file:///$1:');
    }
    logDiagnosticsIfPresent(message) {
        try {
            const parsed = JSON.parse(message);
            if (parsed.method !== 'textDocument/publishDiagnostics') {
                return;
            }
            const uri = parsed.params?.uri ?? 'unknown';
            const diagnostics = Array.isArray(parsed.params?.diagnostics)
                ? parsed.params.diagnostics
                : [];
            if (typeof uri === 'string') {
                const cacheKey = this.normalizeDiagnosticUri(uri);
                this.diagnosticCache.set(cacheKey, { items: diagnostics });
            }
            logger_1.log.info(`[godot->editor] publishDiagnostics ${uri} (${diagnostics.length})`);
        }
        catch (error) {
        }
    }
    constructor(options) {
        this.socket = null;
        this.connected = false;
        this.pendingMessages = [];
        this.reconnectTimer = null;
        this.shuttingDown = false;
        this.diagnosticCache = new Map();
        this.options = options;
        this.stdinBuffer = new message_buffer_1.MessageBuffer();
        this.socketBuffer = new message_buffer_1.MessageBuffer();
        if (options.debug) {
            (0, logger_1.setDebug)(true);
        }
    }
    /**
     * 启动代理
     */
    start() {
        logger_1.log.info(`Godot LSP Proxy 启动中...`);
        logger_1.log.info(`目标服务器: ${this.options.host}:${this.options.port}`);
        this.setupStdio();
        this.connectToGodot();
        // 处理进程退出
        process.on('SIGINT', () => this.shutdown());
        process.on('SIGTERM', () => this.shutdown());
    }
    /**
     * 设置 stdio 处理
     */
    setupStdio() {
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', (data) => {
            this.stdinBuffer.append(data);
            this.processStdinMessages();
        });
        process.stdin.on('end', () => {
            logger_1.log.info('stdin 已关闭');
            this.shutdown();
        });
        process.stdin.on('error', (err) => {
            logger_1.log.error('stdin 错误:', err.message);
        });
    }
    tryHandlePullDiagnostics(message) {
        let parsed;
        try {
            parsed = JSON.parse(message);
        }
        catch (error) {
            return false;
        }
        if (parsed.method !== 'textDocument/diagnostic') {
            return false;
        }
        const id = parsed.id;
        if (typeof id === 'undefined') {
            return false;
        }
        const uri = parsed.params?.textDocument?.uri;
        const cacheKey = typeof uri === 'string' ? this.normalizeDiagnosticUri(uri) : null;
        const diagnostics = cacheKey
            ? this.diagnosticCache.get(cacheKey)?.items ?? []
            : [];
        const response = {
            jsonrpc: '2.0',
            id,
            result: {
                kind: 'full',
                items: diagnostics,
            },
        };
        logger_1.log.info(`[editor->godot] textDocument/diagnostic handled locally (${cacheKey ?? 'unknown'})`);
        this.forwardToEditor(JSON.stringify(response));
        return true;
    }
    processStdinMessages() {
        let message;
        while ((message = this.stdinBuffer.tryReadMessage()) !== null) {
            const handled = this.tryHandlePullDiagnostics(message);
            if (handled) {
                continue;
            }
            this.logMessageSummary(message, 'editor->godot');
            logger_1.log.debug('收到来自编辑器的消息:', message.substring(0, 200));
            this.forwardToGodot(message);
        }
    }
    /**
     * 连接到 Godot LSP 服务器
     */
    connectToGodot() {
        if (this.shuttingDown)
            return;
        logger_1.log.info(`正在连接到 Godot LSP 服务器 ${this.options.host}:${this.options.port}...`);
        this.socket = new net.Socket();
        this.socket.on('connect', () => {
            logger_1.log.info('已连接到 Godot LSP 服务器');
            this.connected = true;
            // 发送待处理的消息
            while (this.pendingMessages.length > 0) {
                const msg = this.pendingMessages.shift();
                this.sendToSocket(msg);
            }
        });
        this.socket.on('data', (data) => {
            this.socketBuffer.append(data);
            this.processSocketMessages();
        });
        this.socket.on('close', () => {
            logger_1.log.warn('与 Godot LSP 服务器的连接已关闭');
            this.connected = false;
            this.socket = null;
            this.scheduleReconnect();
        });
        this.socket.on('error', (err) => {
            logger_1.log.error('Socket 错误:', err.message);
            this.connected = false;
        });
        this.socket.connect(this.options.port, this.options.host);
    }
    /**
     * 处理来自 Godot 的消息
     */
    processSocketMessages() {
        let message;
        while ((message = this.socketBuffer.tryReadMessage()) !== null) {
            this.logMessageSummary(message, 'godot->editor');
            this.logDiagnosticsIfPresent(message);
            logger_1.log.debug('收到来自 Godot 的消息:', message.substring(0, 200));
            this.forwardToEditor(message);
        }
    }
    /**
     * 转发消息到 Godot
     */
    forwardToGodot(message) {
        let normalizedMessage = (0, uri_normalizer_1.normalizeMessage)(message);
        try {
            const parsed = JSON.parse(normalizedMessage);
            if (parsed.method === 'textDocument/didOpen') {
                const languageId = parsed.params?.textDocument?.languageId;
                if (languageId === 'plaintext') {
                    parsed.params.textDocument.languageId = 'gdscript';
                    normalizedMessage = JSON.stringify(parsed);
                    logger_1.log.info('已修正 languageId: plaintext -> gdscript');
                }
            }
            if (parsed.method === 'textDocument/didChange') {
                const languageId = parsed.params?.textDocument?.languageId;
                if (languageId === 'plaintext') {
                    parsed.params.textDocument.languageId = 'gdscript';
                    normalizedMessage = JSON.stringify(parsed);
                    logger_1.log.info('已修正 didChange languageId: plaintext -> gdscript');
                }
            }
            if (parsed.method === 'shutdown') {
                logger_1.log.info('收到 shutdown 请求');
            }
            if (parsed.method === 'exit') {
                logger_1.log.info('收到 exit 通知');
                this.shutdown();
                return;
            }
        }
        catch (e) {
            // 忽略解析错误
        }
        if (this.connected && this.socket) {
            this.sendToSocket(normalizedMessage);
        }
        else {
            logger_1.log.debug('连接未就绪，消息已加入队列');
            this.pendingMessages.push(normalizedMessage);
        }
    }
    /**
     * 发送消息到 socket
     */
    sendToSocket(message) {
        if (this.socket && this.connected) {
            const encoded = (0, message_buffer_1.encodeMessage)(message);
            logger_1.log.debug('发送到 Godot LSP 服务器:', {
                bytes: encoded.length,
            });
            this.socket.write(encoded);
        }
    }
    /**
     * 转发消息到编辑器
     */
    forwardToEditor(message) {
        const encoded = (0, message_buffer_1.encodeMessage)(message);
        logger_1.log.debug('发送到编辑器 stdout:', {
            bytes: encoded.length,
        });
        process.stdout.write(encoded);
    }
    /**
     * 安排重连
     */
    scheduleReconnect() {
        if (this.shuttingDown)
            return;
        if (this.reconnectTimer)
            return;
        logger_1.log.info('将在 3 秒后尝试重新连接...');
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connectToGodot();
        }, 3000);
    }
    /**
     * 关闭代理
     */
    shutdown() {
        if (this.shuttingDown)
            return;
        this.shuttingDown = true;
        logger_1.log.info('正在关闭代理...');
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.socket) {
            this.socket.destroy();
            this.socket = null;
        }
        process.exit(0);
    }
}
exports.GodotLspProxy = GodotLspProxy;
//# sourceMappingURL=proxy.js.map