/**
 * 日志工具
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export declare function getLogFilePath(): string;
export declare function setDebug(enabled: boolean): void;
export declare function debug(message: string, ...args: any[]): void;
export declare function info(message: string, ...args: any[]): void;
export declare function warn(message: string, ...args: any[]): void;
export declare function error(message: string, ...args: any[]): void;
export declare const log: {
    debug: typeof debug;
    info: typeof info;
    warn: typeof warn;
    error: typeof error;
    setDebug: typeof setDebug;
};
//# sourceMappingURL=logger.d.ts.map