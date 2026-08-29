"use strict";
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
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.decryptText = exports.encryptText = exports.getMasterKey = exports.rotateMasterKey = exports.shredMasterKey = exports.loadMasterKey = exports.saveMasterKey = exports.generateMasterKey = exports.MASTER_KEY_STORE = void 0;
const SecureStore = __importStar(require("expo-secure-store"));
const crypto_js_1 = __importDefault(require("crypto-js"));
// master_key 在 SecureStore 中的键名
exports.MASTER_KEY_STORE = 'master_key';
// 内存中的 master_key（解锁后持有，进程生命周期内有效）
let masterKey = null;
/**
 * 生成高强度随机字符串作为 master_key。
 * 优先使用 crypto-js 的随机数，失败时降级为 Math.random 拼接。
 */
function generateMasterKey() {
    try {
        const words = crypto_js_1.default.lib.WordArray.random(32); // 256 bit
        return words.toString(crypto_js_1.default.enc.Hex);
    }
    catch (_a) {
        // 降级方案：随机拼接（非加密安全，仅作兜底）
        let s = '';
        for (let i = 0; i < 64; i++) {
            s += Math.floor(Math.random() * 16).toString(16);
        }
        return s;
    }
}
exports.generateMasterKey = generateMasterKey;
/**
 * 将 master_key 写入 SecureStore。
 */
async function saveMasterKey(key) {
    await SecureStore.setItemAsync(exports.MASTER_KEY_STORE, key);
}
exports.saveMasterKey = saveMasterKey;
/**
 * 从 SecureStore 读取 master_key 并缓存到内存。
 * 返回 null 表示不存在（未设置或已被粉碎）。
 */
async function loadMasterKey() {
    const key = await SecureStore.getItemAsync(exports.MASTER_KEY_STORE);
    masterKey = key;
    return key;
}
exports.loadMasterKey = loadMasterKey;
/**
 * 密码粉碎：删除 SecureStore 中的 master_key。
 * 用于防胁迫自毁，使已加密数据永久不可解密。
 */
async function shredMasterKey() {
    masterKey = null;
    await SecureStore.deleteItemAsync(exports.MASTER_KEY_STORE);
}
exports.shredMasterKey = shredMasterKey;
/**
 * 密钥轮换：粉碎旧 master_key 并生成新 key 保存。
 * 用于防胁迫自毁后，既保证旧密文永久不可解（密码粉碎），
 * 又让 App 保持可用（新 key 可正常加密写日记），不暴露异常。
 */
async function rotateMasterKey() {
    // 粉碎旧 key
    masterKey = null;
    await SecureStore.deleteItemAsync(exports.MASTER_KEY_STORE);
    // 生成并保存新 key
    const newKey = generateMasterKey();
    await saveMasterKey(newKey);
    masterKey = newKey;
    return newKey;
}
exports.rotateMasterKey = rotateMasterKey;
/**
 * 获取内存中的 master_key（需先 loadMasterKey）。
 */
function getMasterKey() {
    return masterKey;
}
exports.getMasterKey = getMasterKey;
/**
 * AES 加密明文。
 */
function encryptText(plain) {
    if (!masterKey) {
        throw new Error('master_key 未加载');
    }
    return crypto_js_1.default.AES.encrypt(plain, masterKey).toString();
}
exports.encryptText = encryptText;
/**
 * AES 解密密文。
 * 解密失败（如密钥不匹配/数据损坏）时返回 fallback 文本。
 */
function decryptText(cipher, fallback = '数据已损坏') {
    // 空串直接返回空串（合法空内容，非损坏）
    if (!cipher) {
        return '';
    }
    try {
        if (!masterKey) {
            return fallback;
        }
        const bytes = crypto_js_1.default.AES.decrypt(cipher, masterKey);
        const text = bytes.toString(crypto_js_1.default.enc.Utf8);
        // 解密结果为空字符串说明密钥错误或数据损坏
        if (!text) {
            return fallback;
        }
        return text;
    }
    catch (_a) {
        return fallback;
    }
}
exports.decryptText = decryptText;
