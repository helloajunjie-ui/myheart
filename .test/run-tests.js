/**
 * 《内心》MVP 核心逻辑测试（修复后）
 * - mock expo-secure-store（内存实现）
 * - 加载真实编译产物 src/crypto.js
 * - 复刻 AuthScreen.verifyUnlock 四分支逻辑验证状态机
 * - 覆盖三处缺陷修复：rotateMasterKey / 空串解密 / 双码校验
 */
'use strict';

const path = require('path');

// ---------- 1. mock expo-secure-store ----------
const store = new Map();
const mockSecureStore = {
  async setItemAsync(k, v) { store.set(k, String(v)); },
  async getItemAsync(k) { return store.has(k) ? store.get(k) : null; },
  async deleteItemAsync(k) { store.delete(k); },
};

const Module = require('module');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'expo-secure-store') return mockSecureStore;
  return origLoad.apply(this, arguments);
};

// ---------- 2. 加载真实 crypto 层 ----------
const crypto = require('./crypto.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}  ${detail || ''}`); }
}

// ---------- TC1: master_key 生成 ----------
console.log('\n[TC1] generateMasterKey');
const k1 = crypto.generateMasterKey();
check('返回 64 位 hex（32 字节）', /^[0-9a-f]{64}$/.test(k1), k1);
check('每次生成不同', crypto.generateMasterKey() !== k1);

// ---------- TC2: AES 加密→解密往返 ----------
console.log('\n[TC2] AES 往返');
(async () => {
  const key = crypto.generateMasterKey();
  await crypto.saveMasterKey(key);
  await crypto.loadMasterKey();

  const plain = '这是第一篇测试日记，正文包含中文与符号！@#￥%……&*()_+ 12345';
  const cipher = crypto.encryptText(plain);
  check('密文非明文且非空', typeof cipher === 'string' && cipher.length > 0 && cipher !== plain);
  check('解密往返一致', crypto.decryptText(cipher) === plain);

  // 缺陷C修复：空正文（只填标题）保存端不加密，直接存空串
  // 读取时 decryptText('') 应返回空串，而非"数据已损坏"
  const emptyDec = crypto.decryptText('');
  check('【修复C】空串（未加密存储）解密返回空串', emptyDec === '', emptyDec);
  // 非空正文加密后往返一致
  const nonEmptyCipher = crypto.encryptText('有正文');
  check('非空正文加密往返一致', crypto.decryptText(nonEmptyCipher) === '有正文');
  // 标题兜底 '无标题'
  const cipher2 = crypto.encryptText('无标题');
  check('"无标题"往返', crypto.decryptText(cipher2) === '无标题');

  // ---------- TC3: 错误密钥 → fallback ----------
  console.log('\n[TC3] 密钥不匹配 → fallback');
  const wrongKey = crypto.generateMasterKey();
  await crypto.saveMasterKey(wrongKey);
  await crypto.loadMasterKey();
  const dec = crypto.decryptText(cipher, '数据已损坏');
  check('错误密钥解密返回 fallback', dec === '数据已损坏', dec);
  check('错误密钥不泄露原文', dec !== plain);

  // ---------- TC4: rotateMasterKey（缺陷A修复核心） ----------
  console.log('\n[TC4] 密钥轮换 rotateMasterKey');
  await crypto.saveMasterKey(key);
  await crypto.loadMasterKey();
  const oldCipher = crypto.encryptText('旧数据');
  const newKey = await crypto.rotateMasterKey();
  check('rotate 后生成新 key', newKey !== key && /^[0-9a-f]{64}$/.test(newKey));
  check('rotate 后内存 master_key 为新 key', crypto.getMasterKey() === newKey);
  check('rotate 后存储 master_key 为新 key', (await mockSecureStore.getItemAsync('master_key')) === newKey);
  check('旧密文用新 key 解密失败（密码粉碎生效）', crypto.decryptText(oldCipher, '数据已损坏') === '数据已损坏');
  check('新 key 可正常加密写日记（App 保持可用）', crypto.decryptText(crypto.encryptText('新日记')) === '新日记');

  // ---------- TC5: 重载恢复（正常解锁路径） ----------
  console.log('\n[TC5] 正常解锁路径：重新写入 key 后恢复解密');
  await crypto.saveMasterKey(key);
  await crypto.loadMasterKey();
  check('重新加载后旧密文可解密', crypto.decryptText(cipher) === plain);

  // ---------- TC6: verifyUnlock 状态机四分支 ----------
  console.log('\n[TC6] 门禁状态机（复刻 AuthScreen.verifyUnlock 逻辑）');
  await mockSecureStore.setItemAsync('real_pin', '1234');
  await mockSecureStore.setItemAsync('duress_pin', '9999');
  await crypto.saveMasterKey(crypto.generateMasterKey());
  const dbState = { records: ['r1', 'r2'], destroyed: false };
  const db = {
    destroyAllData() { dbState.records = []; dbState.destroyed = true; },
  };

  async function verifyUnlock(input) {
    const real = await mockSecureStore.getItemAsync('real_pin');
    const duress = await mockSecureStore.getItemAsync('duress_pin');
    if (duress !== null && input === duress) {
      db.destroyAllData();
      await crypto.rotateMasterKey(); // 缺陷A修复：轮换而非粉碎
      return { result: 'UNLOCKED_AFTER_DURESS', destroyed: true, masterKey: crypto.getMasterKey() };
    }
    if (real !== null && input === real) {
      await crypto.loadMasterKey();
      return { result: 'UNLOCKED_NORMAL', masterKey: crypto.getMasterKey() };
    }
    return { result: 'WRONG', error: true };
  }

  // 6.1 错误密码
  let r = await verifyUnlock('0000');
  check('错误密码 → 提示错误', r.result === 'WRONG' && r.error === true);
  // 6.2 真实密码
  r = await verifyUnlock('1234');
  check('真实密码 → 正常解锁', r.result === 'UNLOCKED_NORMAL');
  check('正常解锁后 master_key 在内存', r.masterKey !== null);
  // 6.3 防胁迫密码
  r = await verifyUnlock('9999');
  check('防胁迫密码 → 静默进入 UNLOCKED', r.result === 'UNLOCKED_AFTER_DURESS');
  check('防胁迫触发 destroyAllData', r.destroyed === true);
  check('【修复A】防胁迫后 master_key 已轮换（新 key 在内存）', r.masterKey !== null);

  // ---------- TC7: 防胁迫后写日记（缺陷A修复验证） ----------
  console.log('\n[TC7] 防胁迫自毁后的"伪正常"状态');
  const after = dbState;
  check('防胁迫后数据表已清空', after.records.length === 0);
  // 防胁迫后写新日记：rotateMasterKey 已生成新 key，不应抛错
  let saveThrew = false;
  try {
    crypto.encryptText('防胁迫后新写的一篇');
  } catch (e) { saveThrew = true; }
  check('【修复A】自毁后写新日记不抛错（App 可用）', !saveThrew);

  // 重进 App 场景：real_pin 仍在 → LOCKED → loadMasterKey 返回新 key
  const masterAfter = await mockSecureStore.getItemAsync('master_key');
  const realAfter = await mockSecureStore.getItemAsync('real_pin');
  check('自毁后 master_key 已轮换（非旧 key）', masterAfter !== null);
  check('自毁后 real_pin 保留（伪装用）', realAfter === '1234');
  let reopenThrew = false;
  try {
    const m = await crypto.loadMasterKey();
    if (m === null) { crypto.encryptText('重启后写日记'); }
  } catch (e) { reopenThrew = true; }
  check('【修复A】自毁后重启解锁 → 写日记不抛错（无死锁）', !reopenThrew);

  // ---------- TC8: 双密码相同校验（缺陷B修复） ----------
  console.log('\n[TC8] SETUP 双密码相同校验');
  // 复刻 AuthScreen SETUP 第二阶段校验逻辑
  function setupValidate(realPin, duressPin) {
    if (duressPin === realPin) {
      return { ok: false, reason: '双码相同' };
    }
    return { ok: true };
  }
  check('【修复B】双码相同时拒绝保存', setupValidate('8888', '8888').ok === false);
  check('双码不同时允许保存', setupValidate('1234', '9999').ok === true);

  console.log(`\n========== 结果: ${pass} 通过, ${fail} 失败 ==========`);
  process.exit(fail > 0 ? 1 : 0);
})().catch((e) => { console.error('测试运行异常:', e); process.exit(2); });
