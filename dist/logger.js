"use strict";
/**
 * 日志工具
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.log = void 0;
exports.getLogFilePath = getLogFilePath;
exports.setDebug = setDebug;
exports.debug = debug;
exports.info = info;
exports.warn = warn;
exports.error = error;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
let debugEnabled = false;
const LOG_DIR = path.join(os.homedir(), '.config', 'opencode', 'gdscriptLSPLogs');
const LOG_FILE_PATH = initLogFile();
let logStream = createLogStream();
logStream.on('error', (err) => {
    console.error('日志文件写入失败:', err.message);
});
process.on('exit', () => {
    logStream.end();
});
function getLogFilePath() {
    return LOG_FILE_PATH;
}
function setDebug(enabled) {
    debugEnabled = enabled;
}
function initLogFile() {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(LOG_DIR, `godot-lsp-proxy-${timestamp}.log`);
}
function createLogStream() {
    const stream = fs.createWriteStream(LOG_FILE_PATH, { flags: 'w' });
    stream.on('error', (err) => {
        console.error('日志文件写入失败:', err.message);
    });
    return stream;
}
function writeLine(line) {
    const ok = logStream.write(`${line}\n`);
    if (!ok && logStream.writableLength > 0) {
        logStream.once('drain', () => {
            logStream.write('');
        });
    }
}
function formatMessage(level, message, ...args) {
    const timestamp = new Date().toISOString();
    const formattedArgs = args.length > 0 ? ' ' + args.map(a => JSON.stringify(a)).join(' ') : '';
    return `[${timestamp}] [${level.toUpperCase()}] ${message}${formattedArgs}`;
}
function debug(message, ...args) {
    if (debugEnabled) {
        writeLine(formatMessage('debug', message, ...args));
    }
}
function info(message, ...args) {
    writeLine(formatMessage('info', message, ...args));
}
function warn(message, ...args) {
    writeLine(formatMessage('warn', message, ...args));
}
function error(message, ...args) {
    writeLine(formatMessage('error', message, ...args));
}
exports.log = {
    debug,
    info,
    warn,
    error,
    setDebug,
};
//# sourceMappingURL=logger.js.map