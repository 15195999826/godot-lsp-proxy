/**
 * 日志工具
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

let debugEnabled = false;

const LOG_DIR = path.join(os.homedir(), '.config', 'opencode', 'gdscriptLSPLogs');
const LOG_FILE_PATH = initLogFile();
let logStream = createLogStream();

logStream.on('error', (err) => {
  console.error('日志文件写入失败:', err.message);
});

process.on('exit', () => {
  logStream.end();
});

export function getLogFilePath(): string {
  return LOG_FILE_PATH;
}

export function setDebug(enabled: boolean): void {
  debugEnabled = enabled;
}

function initLogFile(): string {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(LOG_DIR, `godot-lsp-proxy-${timestamp}.log`);
}

function createLogStream(): fs.WriteStream {
  const stream = fs.createWriteStream(LOG_FILE_PATH, { flags: 'w' });
  stream.on('error', (err) => {
    console.error('日志文件写入失败:', err.message);
  });
  return stream;
}

function writeLine(line: string): void {
  const ok = logStream.write(`${line}\n`);
  if (!ok && logStream.writableLength > 0) {
    logStream.once('drain', () => {
      logStream.write('');
    });
  }
}

function formatMessage(level: LogLevel, message: string, ...args: any[]): string {
  const timestamp = new Date().toISOString();
  const formattedArgs = args.length > 0 ? ' ' + args.map(a => JSON.stringify(a)).join(' ') : '';
  return `[${timestamp}] [${level.toUpperCase()}] ${message}${formattedArgs}`;
}

export function debug(message: string, ...args: any[]): void {
  if (debugEnabled) {
    writeLine(formatMessage('debug', message, ...args));
  }
}

export function info(message: string, ...args: any[]): void {
  writeLine(formatMessage('info', message, ...args));
}

export function warn(message: string, ...args: any[]): void {
  writeLine(formatMessage('warn', message, ...args));
}

export function error(message: string, ...args: any[]): void {
  writeLine(formatMessage('error', message, ...args));
}

export const log = {
  debug,
  info,
  warn,
  error,
  setDebug,
};

