/**
 * 《内心》MVP 数据库层测试
 * mock expo-sqlite 的 openDatabaseSync，捕获 SQL 并做内存表实现，
 * 验证 getDb 建表 / insertRecord / getAllRecords 排序 / destroyAllData 自毁语义。
 */
'use strict';

// ---------- 1. mock expo-sqlite ----------
let rows = [];           // 内存表数据
let execLog = [];        // execSync SQL 日志
let runLog = [];         // runSync 调用日志
let created = false;

const fakeDb = {
  execSync(sql) {
    execLog.push(sql);
    if (/CREATE TABLE IF NOT EXISTS records/.test(sql)) {
      if (!created) { rows = []; created = true; }
    } else if (/DROP TABLE IF EXISTS records/.test(sql)) {
      rows = [];
      created = false;
    }
  },
  runSync(source, ...params) {
    runLog.push({ source, params });
    if (/^INSERT/.test(source)) {
      rows.push({
        id: params[0], date: params[1], emoji: params[2],
        title: params[3], content: params[4], timestamp: params[5],
      });
    } else if (/^UPDATE/.test(source)) {
      // UPDATE records SET date=?, emoji=?, title=?, content=?, timestamp=? WHERE id=?
      const [date, emoji, title, content, timestamp, id] = params;
      const row = rows.find((r) => r.id === id);
      if (row) {
        row.date = date; row.emoji = emoji; row.title = title;
        row.content = content; row.timestamp = timestamp;
      }
    } else if (/^DELETE/.test(source)) {
      const [id] = params;
      rows = rows.filter((r) => r.id !== id);
    }
  },
  getAllSync(source) {
    return [...rows].sort((a, b) => b.timestamp - a.timestamp);
  },
};

const Module = require('module');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'expo-sqlite') {
    return { openDatabaseSync: () => fakeDb };
  }
  return origLoad.apply(this, arguments);
};

const db = require('./db.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}  ${detail || ''}`); }
}

console.log('[TC-D1] getDb 建表');
const d = db.getDb();
check('返回数据库实例', d === fakeDb);
check('建表 SQL 含 6 个字段', /id TEXT PRIMARY KEY/.test(execLog[0]) && /timestamp INTEGER/.test(execLog[0]) && /content TEXT/.test(execLog[0]));
check('建表幂等（重复 getDb 不重复执行）', execLog.length === 1);
db.getDb();
check('再次 getDb 复用单例（exec 次数不变）', execLog.length === 1);

console.log('\n[TC-D2] insertRecord');
db.insertRecord({ id: 'uuid-1', date: '8.29', emoji: '😊', title: 't1', content: 'c1', timestamp: 100 });
db.insertRecord({ id: 'uuid-2', date: '8.28', emoji: '😢', title: 't2', content: 'c2', timestamp: 50 });
db.insertRecord({ id: 'uuid-3', date: '8.30', emoji: '✨', title: 't3', content: 'c3', timestamp: 200 });
check('插入 3 条', rows.length === 3);
const ins = runLog[0];
check('INSERT 语句含 6 占位符', /VALUES \(\?, \?, \?, \?, \?, \?\)/.test(ins.source));
check('参数顺序 id,date,emoji,title,content,timestamp', ins.params[0] === 'uuid-1' && ins.params[1] === '8.29' && ins.params[5] === 100);

console.log('\n[TC-D3] getAllRecords 排序（timestamp DESC，最新在前）');
const all = db.getAllRecords();
check('按时间倒序', all[0].id === 'uuid-3' && all[1].id === 'uuid-1' && all[2].id === 'uuid-2');
check('字段完整返回', all[0].title === 't3' && all[0].emoji === '✨');

console.log('\n[TC-D4] destroyAllData 自毁');
db.destroyAllData();
check('DROP TABLE 已执行', execLog.some((s) => /DROP TABLE IF EXISTS records/.test(s)));
check('重建空表（CREATE IF NOT EXISTS）', execLog.some((s) => /CREATE TABLE IF NOT EXISTS records/.test(s)));
check('自毁后数据清空', rows.length === 0);
check('自毁后可继续写入（表已重建）', (() => { db.insertRecord({ id: 'uuid-4', date: '8.29', emoji: '😌', title: 't4', content: 'c4', timestamp: 300 }); return rows.length === 1; })());
check('自毁后新记录可正常查询', db.getAllRecords()[0].id === 'uuid-4');

console.log('\n[TC-D5] updateRecord 编辑');
db.insertRecord({ id: 'uuid-5', date: '8.29', emoji: '😊', title: '旧标题', content: '旧正文', timestamp: 400 });
db.updateRecord({ id: 'uuid-5', date: '8.30', emoji: '😢', title: '新标题', content: '新正文', timestamp: 500 });
const upd = db.getAllRecords().find((r) => r.id === 'uuid-5');
check('UPDATE 语句含 WHERE id', /WHERE id = \?/.test(runLog[runLog.length - 1].source));
check('编辑后字段已更新', upd.title === '新标题' && upd.content === '新正文' && upd.emoji === '😢' && upd.timestamp === 500);
check('编辑后 id 不变', upd.id === 'uuid-5');
check('编辑后记录数不变', db.getAllRecords().length === 2);

console.log('\n[TC-D6] deleteRecord 删除');
db.deleteRecord('uuid-5');
check('DELETE 语句含 WHERE id', /DELETE FROM records WHERE id = \?/.test(runLog[runLog.length - 1].source));
check('删除后记录消失', !db.getAllRecords().some((r) => r.id === 'uuid-5'));
check('删除不影响其他记录', db.getAllRecords().length === 1 && db.getAllRecords()[0].id === 'uuid-4');

console.log(`\n========== 结果: ${pass} 通过, ${fail} 失败 ==========`);
process.exit(fail > 0 ? 1 : 0);
