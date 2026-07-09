/**
 * godot-lsp-proxy 集成测试
 *
 * 用真实子进程 + mock Godot TCP LSP 服务器验证懒连接策略全部关键路径。
 * 运行: npm test (需先 npm run build)
 */

const { spawn } = require('child_process');
const path = require('path');
const { MessageBuffer } = require('../dist/message-buffer');
const { createMockGodot } = require('./mock-godot');

const DIST_INDEX = path.join(__dirname, '..', 'dist', 'index.js');
const REPLAY_ID = '__godot_lsp_proxy_replay_initialize__';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL - ${name}${detail ? ` :: ${detail}` : ''}`);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(pred, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (pred()) return true;
    await sleep(20);
  }
  return false;
}

function encodeLsp(obj) {
  const content = JSON.stringify(obj);
  return `Content-Length: ${Buffer.byteLength(content, 'utf8')}\r\n\r\n${content}`;
}

function startProxy(port, extraArgs = []) {
  const proc = spawn(process.execPath, [DIST_INDEX, '--port', String(port), ...extraArgs], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const received = [];
  const buffer = new MessageBuffer();
  proc.stdout.on('data', (data) => {
    buffer.append(data);
    let message;
    while ((message = buffer.tryReadMessage()) !== null) {
      try {
        received.push(JSON.parse(message));
      } catch (e) {}
    }
  });
  proc.stderr.on('data', () => {});

  return {
    proc,
    received,
    send(obj) {
      proc.stdin.write(encodeLsp(obj));
    },
    async stop() {
      if (proc.exitCode === null) {
        proc.kill();
        await waitFor(() => proc.exitCode !== null, 2000);
      }
    },
  };
}

let nextPort = 46100 + Math.floor(Math.random() * 400);
function allocPort() {
  return nextPort++;
}

// ---------------------------------------------------------------- 用例

async function testLazyConnect() {
  console.log('T1 懒连接: 启动后无流量不建连');
  const port = allocPort();
  const mock = await createMockGodot({ port });
  const proxy = startProxy(port);

  await sleep(800);
  check('启动 800ms 内没有连接 Godot', mock.state.connectionCount === 0,
    `connectionCount=${mock.state.connectionCount}`);

  await proxy.stop();
  await mock.close();
}

async function testHandshakeForwarding() {
  console.log('T2 首次握手: initialize 触发建连并正常转发');
  const port = allocPort();
  const mock = await createMockGodot({ port });
  const proxy = startProxy(port);

  proxy.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } });
  const gotResp = await waitFor(() => proxy.received.some((m) => m.id === 1 && m.result));
  check('initialize 响应回到编辑器', gotResp);
  check('建立了恰好一条连接', mock.state.connectionCount === 1,
    `connectionCount=${mock.state.connectionCount}`);

  proxy.send({ jsonrpc: '2.0', method: 'initialized', params: {} });
  const gotInitd = await waitFor(() =>
    mock.allMessages().some((m) => m.method === 'initialized'));
  check('initialized 通知转发到 Godot', gotInitd);

  await proxy.stop();
  await mock.close();
}

async function testIdleDisconnectAndReplay() {
  console.log('T3+T4+T5 空闲断开 → 唤醒重放握手与 didOpen → 响应不泄漏');
  const port = allocPort();
  const mock = await createMockGodot({ port });
  const proxy = startProxy(port, ['--idle-timeout-ms', '500', '--retry-base-ms', '100']);

  // 完整握手
  proxy.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } });
  await waitFor(() => proxy.received.some((m) => m.id === 1));
  proxy.send({ jsonrpc: '2.0', method: 'initialized', params: {} });

  // 打开一个文档（ready 态直发）
  const docUri = 'file:///C:/proj/test.gd';
  proxy.send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: { textDocument: { uri: docUri, languageId: 'gdscript', version: 1, text: 'extends Node\n' } },
  });
  const gotOpen = await waitFor(() =>
    mock.state.connections[0]?.messages.some((m) => m.method === 'textDocument/didOpen'));
  check('didOpen 直发到 Godot', gotOpen);

  // T3: 空闲断开
  const idleClosed = await waitFor(() => mock.state.activeConnections === 0, 4000);
  check('空闲 500ms 后主动断开连接', idleClosed,
    `activeConnections=${mock.state.activeConnections}`);
  check('proxy 进程保持存活', proxy.proc.exitCode === null);

  // T4+T5: 唤醒 → 重放 initialize/initialized/didOpen → 转发 hover
  proxy.send({
    jsonrpc: '2.0', id: 2, method: 'textDocument/hover',
    params: { textDocument: { uri: docUri }, position: { line: 0, character: 0 } },
  });
  const gotHover = await waitFor(() => proxy.received.some((m) => m.id === 2 && m.result), 5000);
  check('唤醒后 hover 得到响应', gotHover);
  check('唤醒建立了第二条连接', mock.state.connectionCount === 2,
    `connectionCount=${mock.state.connectionCount}`);

  const conn2 = mock.state.connections[1]?.messages ?? [];
  const methods = conn2.map((m) => m.method ?? `(response ${String(m.id)})`);
  check('重放序列: 第一条是 initialize 且 id 为哨兵',
    conn2[0]?.method === 'initialize' && conn2[0]?.id === REPLAY_ID,
    `first=${JSON.stringify(conn2[0]?.method)} id=${JSON.stringify(conn2[0]?.id)}`);
  const iInitd = methods.indexOf('initialized');
  const iOpen = methods.indexOf('textDocument/didOpen');
  const iHover = methods.indexOf('textDocument/hover');
  check('重放顺序 initialized → didOpen → hover',
    iInitd !== -1 && iOpen !== -1 && iHover !== -1 && iInitd < iOpen && iOpen < iHover,
    `sequence=${methods.join(' | ')}`);
  check('重放的 initialize 响应被代理吞掉(未泄漏给编辑器)',
    !proxy.received.some((m) => m.id === REPLAY_ID));

  await proxy.stop();
  await mock.close();
}

async function testBackoffGiveUp() {
  console.log('T6 满员/不可达: 指数退避后放弃并回复错误');
  const port = allocPort();
  const mock = await createMockGodot({ port, mode: 'reject' });
  const proxy = startProxy(port, [
    '--retry-base-ms', '50', '--retry-max-ms', '200',
    '--max-retries', '2', '--init-max-retries', '2',
  ]);

  proxy.send({
    jsonrpc: '2.0', id: 9, method: 'textDocument/hover',
    params: { textDocument: { uri: 'file:///C:/x.gd' }, position: { line: 0, character: 0 } },
  });

  const gotError = await waitFor(
    () => proxy.received.some((m) => m.id === 9 && m.error && m.error.code === -32803), 5000);
  check('放弃后对请求回复 -32803 错误', gotError,
    `received=${JSON.stringify(proxy.received)}`);
  check('重试了有限次数 (1 首连 + 2 重试)', mock.state.connectionCount === 3,
    `connectionCount=${mock.state.connectionCount}`);

  const countAtGiveUp = mock.state.connectionCount;
  await sleep(600);
  check('放弃后彻底静默,不再重连', mock.state.connectionCount === countAtGiveUp,
    `connectionCount=${mock.state.connectionCount}`);

  await proxy.stop();
  await mock.close();
}

async function testLocalAnswers() {
  console.log('T7 断开态本地应答: pull-diagnostics / shutdown / exit');
  const port = allocPort();
  const mock = await createMockGodot({ port });
  const proxy = startProxy(port);

  proxy.send({
    jsonrpc: '2.0', id: 5, method: 'textDocument/diagnostic',
    params: { textDocument: { uri: 'file:///C:/proj/a.gd' } },
  });
  const gotDiag = await waitFor(() =>
    proxy.received.some((m) => m.id === 5 && m.result && m.result.kind === 'full'));
  check('pull-diagnostics 由缓存本地应答', gotDiag);

  proxy.send({ jsonrpc: '2.0', id: 6, method: 'shutdown' });
  const gotShutdown = await waitFor(() =>
    proxy.received.some((m) => m.id === 6 && m.result === null));
  check('断开态 shutdown 本地应答 null', gotShutdown);

  proxy.send({ jsonrpc: '2.0', method: 'exit' });
  const exited = await waitFor(() => proxy.proc.exitCode !== null, 3000);
  check('exit 后进程退出', exited);
  check('全程未惊动 Godot', mock.state.connectionCount === 0,
    `connectionCount=${mock.state.connectionCount}`);

  await proxy.stop();
  await mock.close();
}

// ---------------------------------------------------------------- 主流程

(async () => {
  const suites = [
    testLazyConnect,
    testHandshakeForwarding,
    testIdleDisconnectAndReplay,
    testBackoffGiveUp,
    testLocalAnswers,
  ];

  for (const suite of suites) {
    try {
      await suite();
    } catch (err) {
      failed++;
      failures.push(`${suite.name} threw`);
      console.log(`  FAIL - ${suite.name} 抛出异常: ${err.stack}`);
    }
  }

  console.log(`\n结果: ${passed} passed, ${failed} failed`);
  if (failures.length) {
    console.log('失败用例:\n' + failures.map((f) => `  - ${f}`).join('\n'));
  }
  process.exit(failed === 0 ? 0 : 1);
})();
