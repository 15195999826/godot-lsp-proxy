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

import * as net from 'net';
import { MessageBuffer, encodeMessage } from './message-buffer';
import { log, setDebug } from './logger';
import { normalizeMessage } from './uri-normalizer';
import { normalizeFileUri } from './uri-normalizer';

interface MessageSummary {
  direction: 'editor->godot' | 'godot->editor';
  sizeBytes: number;
  method?: string;
  id?: number | string | null;
  type: 'request' | 'notification' | 'response' | 'unknown';
}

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

type ConnState = 'idle' | 'connecting' | 'replaying' | 'ready';

interface InFlightEntry {
  id: number | string;
  message: string;
  isInitialize: boolean;
}

interface OpenDocEntry {
  open: string;
  changes: string[];
}

/** 重放 initialize 时使用的哨兵 id，Godot 的应答会被代理吞掉，不回传编辑器 */
const REPLAY_INITIALIZE_ID = '__godot_lsp_proxy_replay_initialize__';
/** 文档重放缓存上限，超出后按先进先出淘汰（被淘汰的文档不参与重放） */
const MAX_OPEN_DOCS = 50;
/** 单文档 didChange 重放序列上限，超出后放弃该文档的重放 */
const MAX_CHANGES_PER_DOC = 100;
/** 建连超时 */
const CONNECT_TIMEOUT_MS = 5000;
/** 重放握手应答超时 */
const REPLAY_TIMEOUT_MS = 10000;
/** 连接失败后，纯通知类流量在该冷却期内不再触发建连 */
const NOTIFY_CONNECT_COOLDOWN_MS = 30000;

const DOC_SYNC_METHODS = new Set([
  'textDocument/didOpen',
  'textDocument/didChange',
  'textDocument/didClose',
]);

export class GodotLspProxy {
  private options: Required<Omit<ProxyOptions, 'debug' | 'eager'>> & ProxyOptions;
  private socket: net.Socket | null = null;
  private stdinBuffer: MessageBuffer;
  private socketBuffer: MessageBuffer;
  private state: ConnState = 'idle';
  private shuttingDown = false;

  private pendingMessages: string[] = [];
  private inFlight: InFlightEntry[] = [];

  private handshakeInitialize: string | null = null;
  private handshakeInitialized: string | null = null;
  private handshakeCompleted = false;

  private openDocs = new Map<string, OpenDocEntry>();
  private diagnosticCache = new Map<string, { items: unknown[] }>();

  private retryCount = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private replayTimer: NodeJS.Timeout | null = null;
  private lastConnectFailAt = 0;

  constructor(options: ProxyOptions) {
    this.options = {
      idleTimeoutMs: 60000,
      retryBaseMs: 3000,
      retryMaxMs: 60000,
      maxRetries: 4,
      initializeMaxRetries: 8,
      ...options,
    };
    this.stdinBuffer = new MessageBuffer();
    this.socketBuffer = new MessageBuffer();

    if (options.debug) {
      setDebug(true);
    }
  }

  private summarizeMessage(message: string, direction: MessageSummary['direction']): MessageSummary {
    const summary: MessageSummary = {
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
      } else if (parsed.method) {
        summary.type = 'notification';
      } else if (typeof parsed.id !== 'undefined') {
        summary.type = 'response';
      }
    } catch (error) {
    }

    return summary;
  }

  private logMessageSummary(message: string, direction: MessageSummary['direction']): void {
    if (!this.options.debug) {
      return;
    }

    const summary = this.summarizeMessage(message, direction);
    const method = summary.method ?? '-';
    log.info(`[${summary.direction}] ${summary.type} ${method}`);
  }

  private normalizeDiagnosticUri(uri: string): string {
    const normalized = normalizeFileUri(uri);
    return normalized.replace(/file:\/\/\/([A-Za-z])%3A/gi, 'file:///$1:');
  }

  private logDiagnosticsIfPresent(message: string): void {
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

      log.info(`[godot->editor] publishDiagnostics ${uri} (${diagnostics.length})`);
    } catch (error) {
    }
  }

  /**
   * 启动代理
   */
  start(): void {
    log.info(`Godot LSP Proxy 启动中...`);
    log.info(`目标服务器: ${this.options.host}:${this.options.port}`);
    log.info(
      this.options.eager
        ? '连接模式: eager（启动即连接，不做空闲断开）'
        : `连接模式: 懒连接（空闲 ${this.options.idleTimeoutMs}ms 后释放 Godot 客户端槽位）`
    );

    this.setupStdio();

    if (this.options.eager) {
      this.connectToGodot();
    }

    // 处理进程退出
    process.on('SIGINT', () => this.shutdown());
    process.on('SIGTERM', () => this.shutdown());
  }

  /**
   * 设置 stdio 处理
   */
  private setupStdio(): void {
    process.stdin.setEncoding('utf8');

    process.stdin.on('data', (data: string | Buffer) => {
      this.stdinBuffer.append(data);
      this.processStdinMessages();
    });

    process.stdin.on('end', () => {
      log.info('stdin 已关闭');
      this.shutdown();
    });

    process.stdin.on('error', (err) => {
      log.error('stdin 错误:', err.message);
    });
  }

  private tryHandlePullDiagnostics(message: string): boolean {
    let parsed: any;
    try {
      parsed = JSON.parse(message);
    } catch (error) {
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

    log.info(`[editor->godot] textDocument/diagnostic handled locally (${cacheKey ?? 'unknown'})`);
    this.forwardToEditor(JSON.stringify(response));
    return true;
  }

  private processStdinMessages(): void {
    let message: string | null;
    while ((message = this.stdinBuffer.tryReadMessage()) !== null) {
      const handled = this.tryHandlePullDiagnostics(message);
      if (handled) {
        continue;
      }
      this.logMessageSummary(message, 'editor->godot');
      log.debug('收到来自编辑器的消息:', message.substring(0, 200));
      this.forwardToGodot(message);
    }
  }

  /**
   * 转发消息到 Godot（懒连接入口：负责排队、直发或触发建连）
   */
  private forwardToGodot(message: string): void {
    let normalizedMessage = normalizeMessage(message);
    let parsed: any = null;

    try {
      parsed = JSON.parse(normalizedMessage);
    } catch (e) {
      // 非 JSON 消息，按普通请求流转
    }

    if (parsed) {
      if (parsed.method === 'textDocument/didOpen' || parsed.method === 'textDocument/didChange') {
        const languageId = parsed.params?.textDocument?.languageId;
        if (languageId === 'plaintext') {
          parsed.params.textDocument.languageId = 'gdscript';
          normalizedMessage = JSON.stringify(parsed);
          log.info(`已修正 languageId: plaintext -> gdscript (${parsed.method})`);
        }
      }

      if (parsed.method === 'exit') {
        log.info('收到 exit 通知');
        this.shutdown();
        return;
      }

      if (parsed.method === 'shutdown' && this.state !== 'ready') {
        // 断开状态下的 shutdown 没必要唤醒 Godot，本地应答即可
        log.info('断开状态收到 shutdown 请求，本地应答');
        this.forwardToEditor(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: null }));
        return;
      }

      if (parsed.method === 'initialize') {
        this.handshakeInitialize = normalizedMessage;
      }
      if (parsed.method === 'initialized') {
        this.handshakeInitialized = normalizedMessage;
      }

      // 文档同步通知：只走 track + 直发/重放通道，不进 pending 队列，
      // 避免重连重放与队列排空重复发送同一文档状态
      if (DOC_SYNC_METHODS.has(parsed.method)) {
        this.handleDocSync(parsed.method, normalizedMessage, parsed);
        return;
      }

      const isRequest = typeof parsed.id !== 'undefined' && parsed.method;
      if (!isRequest && parsed.method && this.state === 'idle') {
        // 断开状态下的普通通知（$/cancelRequest、workspace/didChangeConfiguration 等）
        // 没有可作用的服务端会话，直接丢弃
        log.debug('断开状态丢弃通知:', parsed.method);
        return;
      }
    }

    this.pendingMessages.push(normalizedMessage);
    if (this.state === 'ready') {
      this.drainPending();
    } else {
      this.ensureConnected('request');
    }
  }

  /**
   * 文档同步通知：维护重放缓存；连接就绪时直发，否则交给下次重放
   */
  private handleDocSync(method: string, normalizedMessage: string, parsed: any): void {
    const uri: string | undefined = parsed.params?.textDocument?.uri;
    if (typeof uri !== 'string') {
      return;
    }

    if (method === 'textDocument/didOpen') {
      if (!this.openDocs.has(uri) && this.openDocs.size >= MAX_OPEN_DOCS) {
        const oldest = this.openDocs.keys().next().value as string;
        this.openDocs.delete(oldest);
        log.warn(`打开文档重放缓存已满(${MAX_OPEN_DOCS})，淘汰最早的文档: ${oldest}`);
      }
      this.openDocs.set(uri, { open: normalizedMessage, changes: [] });
    } else if (method === 'textDocument/didChange') {
      const entry = this.openDocs.get(uri);
      if (entry) {
        entry.changes.push(normalizedMessage);
        if (entry.changes.length > MAX_CHANGES_PER_DOC) {
          this.openDocs.delete(uri);
          log.warn(`文档变更过多(${MAX_CHANGES_PER_DOC})，放弃该文档的断线重放: ${uri}`);
        }
      }
    } else if (method === 'textDocument/didClose') {
      this.openDocs.delete(uri);
      // Godot 在连接断开时会清理该客户端的文档状态，断开时无需为 didClose 唤醒连接
      if (this.state === 'ready') {
        this.sendRaw(normalizedMessage);
        this.armIdleIfQuiet();
      }
      return;
    }

    if (this.state === 'ready') {
      this.sendRaw(normalizedMessage);
      this.armIdleIfQuiet();
    } else {
      // didOpen/didChange 需要唤醒连接刷新诊断（带失败冷却，Godot 未运行时不反复撞）
      this.ensureConnected('notification');
    }
  }

  /**
   * 按需建立连接
   */
  private ensureConnected(reason: 'request' | 'notification'): void {
    if (this.shuttingDown) return;
    if (this.state !== 'idle') return;
    if (this.retryTimer) return; // 退避等待中，到点自动重连

    if (
      reason === 'notification' &&
      Date.now() - this.lastConnectFailAt < NOTIFY_CONNECT_COOLDOWN_MS
    ) {
      log.debug('连接冷却期内，通知类流量暂不触发建连');
      return;
    }

    this.connectToGodot();
  }

  /**
   * 连接到 Godot LSP 服务器
   */
  private connectToGodot(): void {
    if (this.shuttingDown) return;

    log.info(`正在连接到 Godot LSP 服务器 ${this.options.host}:${this.options.port}...`);
    this.state = 'connecting';

    const socket = new net.Socket();
    this.socket = socket;
    socket.setNoDelay(true);
    socket.setTimeout(CONNECT_TIMEOUT_MS);

    socket.on('timeout', () => {
      log.warn('连接 Godot LSP 服务器超时');
      socket.destroy();
    });

    socket.on('connect', () => {
      socket.setTimeout(0);
      this.onConnected();
    });

    socket.on('data', (data: Buffer) => {
      this.socketBuffer.append(data);
      this.processSocketMessages();
    });

    socket.on('close', () => {
      this.onSocketClosed(socket);
    });

    socket.on('error', (err) => {
      log.error('Socket 错误:', err.message);
    });

    socket.connect(this.options.port, this.options.host);
  }

  private onConnected(): void {
    log.info('已连接到 Godot LSP 服务器');

    if (this.handshakeCompleted && this.handshakeInitialize) {
      // 重连：先重放 initialize 握手，应答由代理吞掉
      this.state = 'replaying';
      try {
        const replay = JSON.parse(this.handshakeInitialize);
        replay.id = REPLAY_INITIALIZE_ID;
        this.sendRaw(JSON.stringify(replay));
        log.info('重连成功，正在重放 initialize 握手...');
      } catch (e) {
        log.error('重放 initialize 失败，按初次连接处理');
        this.state = 'ready';
        this.retryCount = 0;
        this.drainPending();
        return;
      }
      this.replayTimer = setTimeout(() => {
        log.warn('重放握手应答超时，断开重试');
        this.socket?.destroy();
      }, REPLAY_TIMEOUT_MS);
    } else {
      // 初次连接：initialize 本身就在待发队列里，直接排空。
      // 注意不能在此清零 retryCount —— Godot 满员时会 accept 后立即踢掉，
      // TCP 连上不代表连接可用，只有收到对端消息才算健康（见 processSocketMessages）
      this.state = 'ready';
      this.drainPending();
    }
  }

  /**
   * 处理来自 Godot 的消息
   */
  private processSocketMessages(): void {
    let message: string | null;
    while ((message = this.socketBuffer.tryReadMessage()) !== null) {
      // 收到对端消息才证明连接可用，此时才重置重试预算
      this.retryCount = 0;

      if (this.state === 'replaying' && this.tryCompleteReplay(message)) {
        continue;
      }

      this.logMessageSummary(message, 'godot->editor');
      this.logDiagnosticsIfPresent(message);
      log.debug('收到来自 Godot 的消息:', message.substring(0, 200));

      this.trackResponse(message);
      this.forwardToEditor(message);
      this.armIdleIfQuiet();
    }
  }

  /** 重放握手的应答：吞掉并完成重放序列。返回 true 表示该消息已被消费。 */
  private tryCompleteReplay(message: string): boolean {
    let parsed: any;
    try {
      parsed = JSON.parse(message);
    } catch (e) {
      return false;
    }

    if (parsed.method || parsed.id !== REPLAY_INITIALIZE_ID) {
      return false;
    }

    if (this.replayTimer) {
      clearTimeout(this.replayTimer);
      this.replayTimer = null;
    }

    if (this.handshakeInitialized) {
      this.sendRaw(this.handshakeInitialized);
    }
    this.replayOpenDocs();

    this.state = 'ready';
    this.retryCount = 0;
    log.info(`握手重放完成（已重放 ${this.openDocs.size} 个打开文档），恢复消息转发`);
    this.drainPending();
    this.armIdleIfQuiet();
    return true;
  }

  /** 响应到达时从在途表移除；initialize 的响应标志握手完成，随即补发累积的文档状态 */
  private trackResponse(message: string): void {
    let parsed: any;
    try {
      parsed = JSON.parse(message);
    } catch (e) {
      return;
    }

    if (parsed.method || typeof parsed.id === 'undefined') {
      return;
    }

    const index = this.inFlight.findIndex((entry) => entry.id === parsed.id);
    if (index === -1) {
      return;
    }

    const [entry] = this.inFlight.splice(index, 1);
    if (entry.isInitialize && !this.handshakeCompleted) {
      this.handshakeCompleted = true;
      // 握手期间可能已积累 didOpen（初次连接前编辑器就推送了文档）
      this.replayOpenDocs();
    }
  }

  private replayOpenDocs(): void {
    if (this.openDocs.size === 0) {
      return;
    }
    for (const entry of this.openDocs.values()) {
      this.sendRaw(entry.open);
      for (const change of entry.changes) {
        this.sendRaw(change);
      }
    }
  }

  private drainPending(): void {
    while (this.pendingMessages.length > 0 && this.state === 'ready' && this.socket) {
      const msg = this.pendingMessages.shift()!;
      this.sendRaw(msg);

      try {
        const parsed = JSON.parse(msg);
        if (parsed.method && typeof parsed.id !== 'undefined') {
          this.inFlight.push({
            id: parsed.id,
            message: msg,
            isInitialize: parsed.method === 'initialize',
          });
        }
      } catch (e) {
      }
    }
    this.armIdleIfQuiet();
  }

  /**
   * 空闲检测：无待发消息且无在途请求时，超时后主动断开，释放 Godot 客户端槽位
   */
  private armIdleIfQuiet(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    if (this.options.eager) return;
    if (this.options.idleTimeoutMs <= 0) return;
    if (this.state !== 'ready') return;
    if (this.pendingMessages.length > 0 || this.inFlight.length > 0) return;

    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.idleDisconnect();
    }, this.options.idleTimeoutMs);
  }

  private idleDisconnect(): void {
    if (this.state !== 'ready' || !this.socket) {
      return;
    }

    log.info(`空闲超过 ${this.options.idleTimeoutMs}ms，主动断开以释放 Godot 客户端槽位`);
    const socket = this.socket;
    this.socket = null; // 先摘除引用，onSocketClosed 据此识别为预期关闭
    this.state = 'idle';
    this.retryCount = 0;

    socket.end();
    const killTimer = setTimeout(() => {
      socket.destroy();
    }, 3000);
    killTimer.unref?.();
    socket.once('close', () => clearTimeout(killTimer));
  }

  private onSocketClosed(closedSocket: net.Socket): void {
    if (closedSocket !== this.socket) {
      // 空闲断开或已被替换的旧连接，属预期关闭
      return;
    }

    this.socket = null;
    if (this.replayTimer) {
      clearTimeout(this.replayTimer);
      this.replayTimer = null;
    }
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    if (this.shuttingDown) {
      return;
    }

    log.warn('与 Godot LSP 服务器的连接已断开');
    this.state = 'idle';
    this.lastConnectFailAt = Date.now();

    // 在途请求尚未得到应答，回灌待发队列随重连重发（LSP 请求均为只读查询，重发安全）
    if (this.inFlight.length > 0) {
      this.pendingMessages.unshift(...this.inFlight.map((entry) => entry.message));
      this.inFlight = [];
    }

    if (this.pendingMessages.length === 0) {
      log.info('无待处理消息，转入空闲待命（有新请求时再连接）');
      this.retryCount = 0;
      return;
    }

    this.scheduleRetry();
  }

  /**
   * 指数退避重试；超过预算后对挂起请求回错误并静默，不再骚扰 Godot
   */
  private scheduleRetry(): void {
    if (this.shuttingDown) return;
    if (this.retryTimer) return;

    const hasInitialize = this.pendingMessages.some((msg) => {
      try {
        return JSON.parse(msg).method === 'initialize';
      } catch (e) {
        return false;
      }
    });
    const budget = hasInitialize ? this.options.initializeMaxRetries : this.options.maxRetries;

    this.retryCount++;
    if (this.retryCount > budget) {
      log.warn(
        `重试 ${budget} 次仍无法连接 Godot LSP (${this.options.host}:${this.options.port})，` +
          `放弃并对挂起请求回复错误。有新请求时会再次尝试。`
      );
      this.failPendingMessages();
      this.retryCount = 0;
      return;
    }

    const delay = Math.min(
      this.options.retryBaseMs * 2 ** (this.retryCount - 1),
      this.options.retryMaxMs
    );
    log.info(`将在 ${delay}ms 后进行第 ${this.retryCount}/${budget} 次重连...`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connectToGodot();
    }, delay);
  }

  private failPendingMessages(): void {
    for (const msg of this.pendingMessages) {
      try {
        const parsed = JSON.parse(msg);
        if (parsed.method && typeof parsed.id !== 'undefined') {
          this.forwardToEditor(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              error: {
                code: -32803,
                message:
                  `godot-lsp-proxy: 无法连接 Godot LSP 服务器 ` +
                  `${this.options.host}:${this.options.port}` +
                  `（Godot 编辑器未运行，或客户端槽位已满）`,
              },
            })
          );
        }
      } catch (e) {
      }
    }
    this.pendingMessages = [];
  }

  /**
   * 发送消息到 socket
   */
  private sendRaw(message: string): void {
    if (!this.socket) {
      return;
    }
    const encoded = encodeMessage(message);
    log.debug('发送到 Godot LSP 服务器:', {
      bytes: encoded.length,
    });
    this.socket.write(encoded);
  }

  /**
   * 转发消息到编辑器
   */
  private forwardToEditor(message: string): void {
    const encoded = encodeMessage(message);
    log.debug('发送到编辑器 stdout:', {
      bytes: encoded.length,
    });
    process.stdout.write(encoded);
  }

  /**
   * 关闭代理
   */
  private shutdown(): void {
    if (this.shuttingDown) return;
    this.shuttingDown = true;

    log.info('正在关闭代理...');

    for (const timer of [this.retryTimer, this.idleTimer, this.replayTimer]) {
      if (timer) clearTimeout(timer);
    }
    this.retryTimer = null;
    this.idleTimer = null;
    this.replayTimer = null;

    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }

    process.exit(0);
  }
}
