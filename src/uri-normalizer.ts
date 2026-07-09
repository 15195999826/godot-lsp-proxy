/**
 * URI Normalizer - Ensures file:// URIs conform to RFC 8089
 * Fixes: file://C:\path → file:///C:/path
 */

export function normalizeFileUri(uri: string): string {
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

export function normalizeUrisInObject(obj: any): any {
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
    const result: any = {};
    for (const key of Object.keys(obj)) {
      result[key] = normalizeUrisInObject(obj[key]);
    }
    return result;
  }

  return obj;
}

export function normalizeMessage(message: string): string {
  try {
    const parsed = JSON.parse(message);
    const normalized = normalizeUrisInObject(parsed);
    return JSON.stringify(normalized);
  } catch {
    return message;
  }
}
