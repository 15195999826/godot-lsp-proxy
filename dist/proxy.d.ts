/**
 * Godot LSP 代理
 *
 * 核心代理类，负责：
 * 1. 通过 stdio 接收来自编辑器的 LSP 请求
 * 2. 通过 TCP 连接到 Godot LSP 服务器
 * 3. 双向转发消息
 */
export interface ProxyOptions {
    host: string;
    port: number;
    debug?: boolean;
}
export declare class GodotLspProxy {
    private options;
    private socket;
    private stdinBuffer;
    private socketBuffer;
    private connected;
    private pendingMessages;
    private reconnectTimer;
    private shuttingDown;
    private diagnosticCache;
    private summarizeMessage;
    private logMessageSummary;
    private normalizeDiagnosticUri;
    private logDiagnosticsIfPresent;
    constructor(options: ProxyOptions);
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
     * 连接到 Godot LSP 服务器
     */
    private connectToGodot;
    /**
     * 处理来自 Godot 的消息
     */
    private processSocketMessages;
    /**
     * 转发消息到 Godot
     */
    private forwardToGodot;
    /**
     * 发送消息到 socket
     */
    private sendToSocket;
    /**
     * 转发消息到编辑器
     */
    private forwardToEditor;
    /**
     * 安排重连
     */
    private scheduleReconnect;
    /**
     * 关闭代理
     */
    private shutdown;
}
//# sourceMappingURL=proxy.d.ts.map