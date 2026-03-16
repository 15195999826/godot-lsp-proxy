"use strict";
/**
 * URI Normalizer - Ensures file:// URIs conform to RFC 8089
 * Fixes: file://C:\path → file:///C:/path
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeFileUri = normalizeFileUri;
exports.normalizeUrisInObject = normalizeUrisInObject;
exports.normalizeMessage = normalizeMessage;
function normalizeFileUri(uri) {
    if (!uri.startsWith('file://')) {
        return uri;
    }
    let path = uri.slice(7);
    // Windows drive letter without leading slash: C:\ → /C:/
    if (/^[A-Za-z]:/.test(path)) {
        path = '/' + path;
    }
    return 'file://' + path.replace(/\\/g, '/');
}
function normalizeUrisInObject(obj) {
    if (obj === null || obj === undefined) {
        return obj;
    }
    if (typeof obj === 'string') {
        return obj.startsWith('file://') ? normalizeFileUri(obj) : obj;
    }
    if (Array.isArray(obj)) {
        return obj.map((item) => normalizeUrisInObject(item));
    }
    if (typeof obj === 'object') {
        const result = {};
        for (const key of Object.keys(obj)) {
            result[key] = normalizeUrisInObject(obj[key]);
        }
        return result;
    }
    return obj;
}
function normalizeMessage(message) {
    try {
        const parsed = JSON.parse(message);
        const normalized = normalizeUrisInObject(parsed);
        return JSON.stringify(normalized);
    }
    catch {
        return message;
    }
}
//# sourceMappingURL=uri-normalizer.js.map