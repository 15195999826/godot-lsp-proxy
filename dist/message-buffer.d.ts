/**
 * LSP 消息缓冲区
 *
 * 处理 LSP 协议的消息帧格式：
 * Content-Length: <length>\r\n
 * \r\n
 * <JSON content>
 */
export declare class MessageBuffer {
    private buffer;
    /**
     * 追加数据到缓冲区
     */
    append(data: Buffer | string): void;
    /**
     * 尝试从缓冲区读取一条完整的消息
     * 返回 null 表示数据不完整
     */
    tryReadMessage(): string | null;
    /**
     * 解析 Content-Length 头
     */
    private parseContentLength;
    /**
     * 清空缓冲区
     */
    clear(): void;
    /**
     * 获取缓冲区大小
     */
    get size(): number;
}
/**
 * 将消息编码为 LSP 协议格式
 */
export declare function encodeMessage(content: string): Buffer;
//# sourceMappingURL=message-buffer.d.ts.map