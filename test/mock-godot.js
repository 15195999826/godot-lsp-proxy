/**
 * Mock Godot LSP TCP 服务器（测试用）
 *
 * mode:
 *   'normal' - 解析 LSP 帧，对 request 自动应答，记录全部消息
 *   'reject' - accept 后立即断开（模拟 Godot 的 Max client limits reached 行为）
 */

const net = require('net');
const { MessageBuffer, encodeMessage } = require('../dist/message-buffer');

function createMockGodot({ port, mode = 'normal' } = {}) {
  const state = {
    port,
    mode,
    connectionCount: 0,
    activeConnections: 0,
    /** Array<{ index, messages: any[], closed: boolean }> 按连接次序记录 */
    connections: [],
  };

  const server = net.createServer((socket) => {
    state.connectionCount++;
    state.activeConnections++;

    const record = { index: state.connectionCount, messages: [], closed: false };
    state.connections.push(record);

    socket.on('close', () => {
      state.activeConnections--;
      record.closed = true;
    });
    socket.on('error', () => {});

    if (state.mode === 'reject') {
      // Godot 满员时的行为: take_connection 后检查超限, 直接丢弃连接
      socket.destroy();
      return;
    }

    const buffer = new MessageBuffer();
    socket.on('data', (data) => {
      buffer.append(data);
      let message;
      while ((message = buffer.tryReadMessage()) !== null) {
        let parsed;
        try {
          parsed = JSON.parse(message);
        } catch (e) {
          continue;
        }
        record.messages.push(parsed);

        if (parsed.method && typeof parsed.id !== 'undefined') {
          const result =
            parsed.method === 'initialize'
              ? { capabilities: {} }
              : { ok: true, method: parsed.method };
          socket.write(encodeMessage(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result })));
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        state,
        setMode(m) {
          state.mode = m;
        },
        /** 所有连接收到的消息扁平列表 */
        allMessages() {
          return state.connections.flatMap((c) => c.messages);
        },
        close() {
          return new Promise((r) => server.close(r));
        },
      });
    });
  });
}

module.exports = { createMockGodot };
