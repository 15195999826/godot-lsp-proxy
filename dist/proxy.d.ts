/**
 * Godot LSP 代理
 *
 * 核心代理类，负责：
 * 1. 通过 stdio 接收来自编辑器的 LSP 请求
 * 2. 通过 TCP 连接到 Godot LSP 服务器
 * 3. 双向转发消息
 *
 * 连接策略（v1.1，懒连接）：
 * - 启动时不连接 Godot，首条需要应答的消息到来才按需建连
 * - 空闲（无在途请求、无待发消息）超过 idle-timeout 后主动断开，
 *   把 Godot 的客户端槽位（LSP_MAX_CLIENTS=8）让给其他会话
 * - 重连后自动重放 initialize 握手与已打开文档，编辑器无感知
 * - 连接失败按指数退避重试，超过预算后对挂起请求回 JSON-RPC 错误并静默，
 *   避免对 Godot 编辑器造成 "Max client limits reached" 刷屏
 */
export interface ProxyOptions {
    host: string;
    port: number;
    debug?: boolean;
    /** 空闲多久后断开与 Godot 的连接（毫秒）。0 表示禁用空闲断开。默认 60000。 */
    idleTimeoutMs?: number;
    /** 重连退避基础间隔（毫秒）。默认 3000。 */
    retryBaseMs?: number;
    /** 重连退避间隔上限（毫秒）。默认 60000。 */
    retryMaxMs?: number;
    /** 普通请求的重试预算。默认 4。 */
    maxRetries?: number;
    /** 挂起消息中含 initialize 时的重试预算（会话首次握手更值得等）。默认 8。 */
    initializeMaxRetries?: number;
    /** 旧行为：启动即连接且不做空闲断开。默认 false。 */
    eager?: boolean;
}
export declare class GodotLspProxy {
    private options;
    private socket;
    private stdinBuffer;
    private socketBuffer;
    private state;
    private shuttingDown;
    private pendingMessages;
    private inFlight;
    private handshakeInitialize;
    private handshakeInitialized;
    private handshakeCompleted;
    private openDocs;
    private diagnosticCache;
    private retryCount;
    private retryTimer;
    private idleTimer;
    private replayTimer;
    private lastConnectFailAt;
    constructor(options: ProxyOptions);
    private summarizeMessage;
    private logMessageSummary;
    private normalizeDiagnosticUri;
    private logDiagnosticsIfPresent;
    /**
     * 启动代理
     */
    start(): void;
    /**
     * 设置 stdio 处理
     */
    private setupStdio;
    private tryHandlePullDiagnostics;
    private processStdinMessages;
    /**
     * 转发消息到 Godot（懒连接入口：负责排队、直发或触发建连）
     */
    private forwardToGodot;
    /**
     * 文档同步通知：维护重放缓存；连接就绪时直发，否则交给下次重放
     */
    private handleDocSync;
    /**
     * 按需建立连接
     */
    private ensureConnected;
    /**
     * 连接到 Godot LSP 服务器
     */
    private connectToGodot;
    private onConnected;
    /**
     * 处理来自 Godot 的消息
     */
    private processSocketMessages;
    /** 重放握手的应答：吞掉并完成重放序列。返回 true 表示该消息已被消费。 */
    private tryCompleteReplay;
    /** 响应到达时从在途表移除；initialize 的响应标志握手完成，随即补发累积的文档状态 */
    private trackResponse;
    private replayOpenDocs;
    private drainPending;
    /**
     * 空闲检测：无待发消息且无在途请求时，超时后主动断开，释放 Godot 客户端槽位
     */
    private armIdleIfQuiet;
    private idleDisconnect;
    private onSocketClosed;
    /**
     * 指数退避重试；超过预算后对挂起请求回错误并静默，不再骚扰 Godot
     */
    private scheduleRetry;
    private failPendingMessages;
    /**
     * 发送消息到 socket
     */
    private sendRaw;
    /**
     * 转发消息到编辑器
     */
    private forwardToEditor;
    /**
     * 关闭代理
     */
    private shutdown;
}
//# sourceMappingURL=proxy.d.ts.map