import * as SecureStore from 'expo-secure-store';
import CryptoJS from 'crypto-js';

// master_key 在 SecureStore 中的键名
export const MASTER_KEY_STORE = 'master_key';

// 内存中的 master_key（解锁后持有，进程生命周期内有效）
let masterKey: string | null = null;

/**
 * 生成高强度随机字符串作为 master_key。
 * 优先使用 crypto-js 的随机数，失败时降级为 Math.random 拼接。
 */
export function generateMasterKey(): string {
  try {
    const words = CryptoJS.lib.WordArray.random(32); // 256 bit
    return words.toString(CryptoJS.enc.Hex);
  } catch {
    // 降级方案：随机拼接（非加密安全，仅作兜底）
    let s = '';
    for (let i = 0; i < 64; i++) {
      s += Math.floor(Math.random() * 16).toString(16);
    }
    return s;
  }
}

/**
 * 将 master_key 写入 SecureStore。
 */
export async function saveMasterKey(key: string): Promise<void> {
  await SecureStore.setItemAsync(MASTER_KEY_STORE, key);
}

/**
 * 从 SecureStore 读取 master_key 并缓存到内存。
 * 返回 null 表示不存在（未设置或已被粉碎）。
 */
export async function loadMasterKey(): Promise<string | null> {
  const key = await SecureStore.getItemAsync(MASTER_KEY_STORE);
  masterKey = key;
  return key;
}

/**
 * 密码粉碎：删除 SecureStore 中的 master_key。
 * 用于防胁迫自毁，使已加密数据永久不可解密。
 */
export async function shredMasterKey(): Promise<void> {
  masterKey = null;
  await SecureStore.deleteItemAsync(MASTER_KEY_STORE);
}

/**
 * 密钥轮换：粉碎旧 master_key 并生成新 key 保存。
 * 用于防胁迫自毁后，既保证旧密文永久不可解（密码粉碎），
 * 又让 App 保持可用（新 key 可正常加密写日记），不暴露异常。
 */
export async function rotateMasterKey(): Promise<string> {
  // 粉碎旧 key
  masterKey = null;
  await SecureStore.deleteItemAsync(MASTER_KEY_STORE);
  // 生成并保存新 key
  const newKey = generateMasterKey();
  await saveMasterKey(newKey);
  masterKey = newKey;
  return newKey;
}

/**
 * 获取内存中的 master_key（需先 loadMasterKey）。
 */
export function getMasterKey(): string | null {
  return masterKey;
}

/**
 * SHA-256 哈希 4 位 PIN，用于单篇日记独立密码验证。
 * 只存哈希不存明文，验证时比对哈希。
 */
export function hashPin(pin: string): string {
  return CryptoJS.SHA256(pin).toString(CryptoJS.enc.Hex);
}

/**
 * AES 加密明文。
 */
export function encryptText(plain: string): string {
  if (!masterKey) {
    throw new Error('master_key 未加载');
  }
  return CryptoJS.AES.encrypt(plain, masterKey).toString();
}

/**
 * AES 解密密文。
 * 解密失败（如密钥不匹配/数据损坏）时返回 fallback 文本。
 */
export function decryptText(cipher: string, fallback = '数据已损坏'): string {
  // 空串直接返回空串（合法空内容，非损坏）
  if (!cipher) {
    return '';
  }
  try {
    if (!masterKey) {
      return fallback;
    }
    const bytes = CryptoJS.AES.decrypt(cipher, masterKey);
    const text = bytes.toString(CryptoJS.enc.Utf8);
    // 解密结果为空字符串说明密钥错误或数据损坏
    if (!text) {
      return fallback;
    }
    return text;
  } catch {
    return fallback;
  }
}
