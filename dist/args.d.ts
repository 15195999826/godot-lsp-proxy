/**
 * 命令行参数解析
 */
export interface Args {
    host: string;
    port: number;
    debug: boolean;
    idleTimeoutMs: number;
    retryBaseMs: number;
    retryMaxMs: number;
    maxRetries: number;
    initializeMaxRetries: number;
    eager: boolean;
}
export declare function parseArgs(argv: string[]): Args;
//# sourceMappingURL=args.d.ts.map