/**
 * 命令行参数解析
 */
export interface Args {
    host: string;
    port: number;
    debug: boolean;
}
export declare function parseArgs(argv: string[]): Args;
//# sourceMappingURL=args.d.ts.map