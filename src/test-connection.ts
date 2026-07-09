/**
 * 测试脚本 - 验证与 Godot LSP 服务器的连接
 */

import * as net from 'net';
import * as fs from 'fs';
import * as path from 'path';
import { MessageBuffer, encodeMessage } from './message-buffer';

const HOST = '127.0.0.1';
const PORT = 6005;

const argv = process.argv.slice(2);
const fileArgIndex = argv.indexOf('--file');
const filePath = fileArgIndex !== -1 ? argv[fileArgIndex + 1] : undefined;
const hasFile = typeof filePath === 'string' && filePath.length > 0;
const rootDir = hasFile ? path.dirname(filePath) : 'e:/talk';
const rootUri = `file:///${rootDir.replace(/\\/g, '/')}`;

console.log(`正在连接到 Godot LSP 服务器 ${HOST}:${PORT}...`);
if (hasFile) {
  console.log(`测试文件: ${filePath}`);
}


const socket = new net.Socket();
const buffer = new MessageBuffer();

let didOpenSent = false;

function maybeSendDidOpen(): void {
  if (!hasFile || didOpenSent) {
    return;
  }

  if (!fs.existsSync(filePath)) {
    console.error(`找不到文件: ${filePath}`);
    return;
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const fileUri = `file:///${filePath.replace(/\\/g, '/')}`;

  const didOpen = {
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: {
      textDocument: {
        uri: fileUri,
        languageId: 'gdscript',
        version: 1,
        text: content,
      },
    },
  };

  console.log('发送 textDocument/didOpen');
  socket.write(encodeMessage(JSON.stringify(didOpen)));
  didOpenSent = true;
}


socket.on('connect', () => {
  console.log('已连接！发送 initialize 请求...\n');

  // 发送 LSP initialize 请求
  const initRequest = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      processId: process.pid,
      capabilities: {},
      rootUri,
      workspaceFolders: [{ name: 'workspace', uri: rootUri }],
    },
  };

  const message = JSON.stringify(initRequest);
  const encoded = encodeMessage(message);
  socket.write(encoded);
});

socket.on('data', (data: Buffer) => {
  buffer.append(data);

  let message: string | null;
  while ((message = buffer.tryReadMessage()) !== null) {
    console.log('收到响应:');
    try {
      const parsed = JSON.parse(message);
      console.log(JSON.stringify(parsed, null, 2));

      if (parsed.method === 'textDocument/publishDiagnostics') {
        const count = Array.isArray(parsed.params?.diagnostics) ? parsed.params.diagnostics.length : 0;
        console.log(`收到诊断: ${parsed.params?.uri} (${count})`);
      }

      // 如果收到 initialize 响应，发送 initialized 通知
      if (parsed.id === 1 && parsed.result) {
        console.log('\n服务器能力:');
        console.log('- 补全:', parsed.result.capabilities?.completionProvider ? '支持' : '不支持');
        console.log('- 悬停:', parsed.result.capabilities?.hoverProvider ? '支持' : '不支持');
        console.log('- 定义跳转:', parsed.result.capabilities?.definitionProvider ? '支持' : '不支持');
        console.log('- 引用查找:', parsed.result.capabilities?.referencesProvider ? '支持' : '不支持');
        console.log('- 文档符号:', parsed.result.capabilities?.documentSymbolProvider ? '支持' : '不支持');

        // 发送 initialized 通知
        const initializedNotification = {
          jsonrpc: '2.0',
          method: 'initialized',
          params: {},
        };
        socket.write(encodeMessage(JSON.stringify(initializedNotification)));

        maybeSendDidOpen();

        console.log('\n测试成功！Godot LSP 服务器工作正常。');
        console.log('3 秒后关闭连接...');

        setTimeout(() => {
          // 发送 shutdown 请求
          const shutdownRequest = {
            jsonrpc: '2.0',
            id: 2,
            method: 'shutdown',
            params: null,
          };
          socket.write(encodeMessage(JSON.stringify(shutdownRequest)));
        }, 3000);
      }

      if (parsed.id === 2) {
        // shutdown 响应，发送 exit
        const exitNotification = {
          jsonrpc: '2.0',
          method: 'exit',
          params: null,
        };
        socket.write(encodeMessage(JSON.stringify(exitNotification)));
        socket.end();
      }
    } catch (e) {
      console.log('原始消息:', message);
    }
  }
});

socket.on('error', (err) => {
  console.error('连接错误:', err.message);
  console.log('\n请确保:');
  console.log('1. Godot 编辑器已打开');
  console.log('2. LSP 服务器正在端口', PORT, '上运行');
  if (!hasFile) {
    console.log('3. 可选: 使用 --file <path> 测试诊断');
  }
  process.exit(1);
});

socket.on('close', () => {
  console.log('连接已关闭');
  process.exit(0);
});

socket.connect(PORT, HOST);
