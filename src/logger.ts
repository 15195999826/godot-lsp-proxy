/**
 * 日志工具
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

let debugEnabled = false;

export function setDebug(enabled: boolean): void {
  debugEnabled = enabled;
}

function formatMessage(level: LogLevel, message: string, ...args: any[]): string {
  const timestamp = new Date().toISOString();
  const formattedArgs = args.length > 0 ? ' ' + args.map(a => JSON.stringify(a)).join(' ') : '';
  return `[${timestamp}] [${level.toUpperCase()}] ${message}${formattedArgs}`;
}

// 所有日志输出到 stderr，因为 stdout 用于 LSP 通信
export function debug(message: string, ...args: any[]): void {
  if (debugEnabled) {
    console.error(formatMessage('debug', message, ...args));
  }
}

export function info(message: string, ...args: any[]): void {
  console.error(formatMessage('info', message, ...args));
}

export function warn(message: string, ...args: any[]): void {
  console.error(formatMessage('warn', message, ...args));
}

export function error(message: string, ...args: any[]): void {
  console.error(formatMessage('error', message, ...args));
}

export const log = {
  debug,
  info,
  warn,
  error,
  setDebug,
};
