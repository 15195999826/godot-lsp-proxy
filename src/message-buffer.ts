/**
 * LSP 消息缓冲区
 *
 * 处理 LSP 协议的消息帧格式：
 * Content-Length: <length>\r\n
 * \r\n
 * <JSON content>
 */

const HEADER_DELIMITER = '\r\n\r\n';
const CONTENT_LENGTH_HEADER = 'Content-Length: ';

export class MessageBuffer {
  private buffer: Buffer = Buffer.alloc(0);

  /**
   * 追加数据到缓冲区
   */
  append(data: Buffer | string): void {
    const chunk = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    this.buffer = Buffer.concat([this.buffer, chunk]);
  }

  /**
   * 尝试从缓冲区读取一条完整的消息
   * 返回 null 表示数据不完整
   */
  tryReadMessage(): string | null {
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
  private parseContentLength(header: string): number | null {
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
  clear(): void {
    this.buffer = Buffer.alloc(0);
  }

  /**
   * 获取缓冲区大小
   */
  get size(): number {
    return this.buffer.length;
  }
}

/**
 * 将消息编码为 LSP 协议格式
 */
export function encodeMessage(content: string): Buffer {
  const contentBuffer = Buffer.from(content, 'utf8');
  const header = `Content-Length: ${contentBuffer.length}\r\n\r\n`;
  return Buffer.concat([Buffer.from(header, 'ascii'), contentBuffer]);
}
