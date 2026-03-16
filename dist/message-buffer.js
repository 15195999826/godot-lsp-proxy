"use strict";
/**
 * LSP 消息缓冲区
 *
 * 处理 LSP 协议的消息帧格式：
 * Content-Length: <length>\r\n
 * \r\n
 * <JSON content>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageBuffer = void 0;
exports.encodeMessage = encodeMessage;
const HEADER_DELIMITER = '\r\n\r\n';
const CONTENT_LENGTH_HEADER = 'Content-Length: ';
class MessageBuffer {
    constructor() {
        this.buffer = Buffer.alloc(0);
    }
    /**
     * 追加数据到缓冲区
     */
    append(data) {
        const chunk = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
        this.buffer = Buffer.concat([this.buffer, chunk]);
    }
    /**
     * 尝试从缓冲区读取一条完整的消息
     * 返回 null 表示数据不完整
     */
    tryReadMessage() {
        // 查找头部结束位置
        const headerEnd = this.buffer.indexOf(HEADER_DELIMITER);
        if (headerEnd === -1) {
            return null;
        }
        // 解析头部
        const headerStr = this.buffer.slice(0, headerEnd).toString('ascii');
        const contentLength = this.parseContentLength(headerStr);
        if (contentLength === null) {
            return null;
        }
        // 检查是否有完整的消息体
        const messageStart = headerEnd + HEADER_DELIMITER.length;
        const messageEnd = messageStart + contentLength;
        if (this.buffer.length < messageEnd) {
            return null;
        }
        // 提取消息
        const message = this.buffer.slice(messageStart, messageEnd).toString('utf8');
        // 移除已处理的数据
        this.buffer = this.buffer.slice(messageEnd);
        return message;
    }
    /**
     * 解析 Content-Length 头
     */
    parseContentLength(header) {
        const lines = header.split('\r\n');
        for (const line of lines) {
            if (line.startsWith(CONTENT_LENGTH_HEADER)) {
                const value = parseInt(line.slice(CONTENT_LENGTH_HEADER.length), 10);
                if (!isNaN(value)) {
                    return value;
                }
            }
        }
        return null;
    }
    /**
     * 清空缓冲区
     */
    clear() {
        this.buffer = Buffer.alloc(0);
    }
    /**
     * 获取缓冲区大小
     */
    get size() {
        return this.buffer.length;
    }
}
exports.MessageBuffer = MessageBuffer;
/**
 * 将消息编码为 LSP 协议格式
 */
function encodeMessage(content) {
    const contentBuffer = Buffer.from(content, 'utf8');
    const header = `Content-Length: ${contentBuffer.length}\r\n\r\n`;
    return Buffer.concat([Buffer.from(header, 'ascii'), contentBuffer]);
}
//# sourceMappingURL=message-buffer.js.map