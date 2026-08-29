"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.destroyAllData = exports.deleteRecord = exports.updateRecord = exports.insertRecord = exports.getAllRecords = exports.getDb = void 0;
const expo_sqlite_1 = require("expo-sqlite");
// 全局单例数据库连接（模块级，进程生命周期内复用）
let db = null;
/**
 * 获取数据库连接（惰性初始化）。
 * 使用 expo-sqlite SDK 51 的同步 API openDatabaseSync。
 */
function getDb() {
    if (!db) {
        db = (0, expo_sqlite_1.openDatabaseSync)('neixin.db');
        // 建表：IF NOT EXISTS 保证幂等
        db.execSync(`
      CREATE TABLE IF NOT EXISTS records (
        id TEXT PRIMARY KEY,
        date TEXT,
        emoji TEXT,
        title TEXT,
        content TEXT,
        timestamp INTEGER
      );
    `);
    }
    return db;
}
exports.getDb = getDb;
/**
 * 查询全部记录，按 timestamp 降序（最新在前）。
 */
function getAllRecords() {
    const database = getDb();
    return database.getAllSync('SELECT * FROM records ORDER BY timestamp DESC;');
}
exports.getAllRecords = getAllRecords;
/**
 * 插入一条新记录。
 */
function insertRecord(record) {
    const database = getDb();
    database.runSync('INSERT INTO records (id, date, emoji, title, content, timestamp) VALUES (?, ?, ?, ?, ?, ?);', record.id, record.date, record.emoji, record.title, record.content, record.timestamp);
}
exports.insertRecord = insertRecord;
/**
 * 更新一条已存在记录（按 id 定位）。
 * 用于编辑日记：重写 date/emoji/title/content/timestamp。
 */
function updateRecord(record) {
    const database = getDb();
    database.runSync('UPDATE records SET date = ?, emoji = ?, title = ?, content = ?, timestamp = ? WHERE id = ?;', record.date, record.emoji, record.title, record.content, record.timestamp, record.id);
}
exports.updateRecord = updateRecord;
/**
 * 删除一条记录（按 id）。
 */
function deleteRecord(id) {
    const database = getDb();
    database.runSync('DELETE FROM records WHERE id = ?;', id);
}
exports.deleteRecord = deleteRecord;
/**
 * 自毁方法：删除 records 表并重建空表。
 * 用于防胁迫场景，调用后所有日记数据被清空。
 */
function destroyAllData() {
    const database = getDb();
    database.execSync('DROP TABLE IF EXISTS records;');
    database.execSync(`
    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      date TEXT,
      emoji TEXT,
      title TEXT,
      content TEXT,
      timestamp INTEGER
    );
  `);
}
exports.destroyAllData = destroyAllData;
