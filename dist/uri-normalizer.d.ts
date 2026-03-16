/**
 * URI Normalizer - Ensures file:// URIs conform to RFC 8089
 * Fixes: file://C:\path → file:///C:/path
 */
export declare function normalizeFileUri(uri: string): string;
export declare function normalizeUrisInObject(obj: any): any;
export declare function normalizeMessage(message: string): string;
//# sourceMappingURL=uri-normalizer.d.ts.map