import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

// 日记记录结构（与 SQLite records 表字段一一对应）
export interface DiaryRecord {
  id: string; // UUID 主键
  date: string; // 展示用日期，如 "8.28"
  emoji: string; // 情绪标签
  title: string; // 标题
  content: string; // 正文
  timestamp: number; // 毫秒时间戳，用于排序
  pinHash?: string | null; // 单篇独立密码的 SHA-256 哈希（null/undefined 表示无密码）
}

// 全局单例数据库连接（模块级，进程生命周期内复用）
let db: SQLiteDatabase | null = null;

/**
 * 获取数据库连接（惰性初始化）。
 * 使用 expo-sqlite SDK 51 的同步 API openDatabaseSync。
 * 包含 schema 迁移：旧版表自动添加 pin_hash 列。
 */
export function getDb(): SQLiteDatabase {
  if (!db) {
    db = openDatabaseSync('neixin.db');
    // 建表：IF NOT EXISTS 保证幂等
    db.execSync(`
      CREATE TABLE IF NOT EXISTS records (
        id TEXT PRIMARY KEY,
        date TEXT,
        emoji TEXT,
        title TEXT,
        content TEXT,
        timestamp INTEGER,
        pin_hash TEXT
      );
    `);
    // 迁移：旧版表（无 pin_hash 列）自动添加
    const columns = db.getAllSync<{ name: string }>('PRAGMA table_info(records);');
    if (!columns.some((c) => c.name === 'pin_hash')) {
      db.execSync('ALTER TABLE records ADD COLUMN pin_hash TEXT;');
    }
  }
  return db;
}

/**
 * 查询全部记录，按 timestamp 降序（最新在前）。
 */
export function getAllRecords(): DiaryRecord[] {
  const database = getDb();
  return database.getAllSync<DiaryRecord>(
    'SELECT * FROM records ORDER BY timestamp DESC;'
  );
}

/**
 * 插入一条新记录。
 */
export function insertRecord(record: DiaryRecord): void {
  const database = getDb();
  database.runSync(
    'INSERT INTO records (id, date, emoji, title, content, timestamp, pin_hash) VALUES (?, ?, ?, ?, ?, ?, ?);',
    record.id,
    record.date,
    record.emoji,
    record.title,
    record.content,
    record.timestamp,
    record.pinHash ?? null
  );
}

/**
 * 更新一条已存在记录（按 id 定位）。
 * 用于编辑日记：重写 date/emoji/title/content/timestamp。
 * 注意：不更新 pin_hash，PIN 由 setRecordPin / clearRecordPin 单独管理。
 */
export function updateRecord(record: DiaryRecord): void {
  const database = getDb();
  database.runSync(
    'UPDATE records SET date = ?, emoji = ?, title = ?, content = ?, timestamp = ? WHERE id = ?;',
    record.date,
    record.emoji,
    record.title,
    record.content,
    record.timestamp,
    record.id
  );
}

/**
 * 设置/更新单篇日记的独立密码哈希。
 */
export function setRecordPin(id: string, pinHash: string): void {
  const database = getDb();
  database.runSync('UPDATE records SET pin_hash = ? WHERE id = ?;', pinHash, id);
}

/**
 * 清除单篇日记的独立密码。
 */
export function clearRecordPin(id: string): void {
  const database = getDb();
  database.runSync('UPDATE records SET pin_hash = NULL WHERE id = ?;', id);
}

/**
 * 删除一条记录（按 id）。
 */
export function deleteRecord(id: string): void {
  const database = getDb();
  database.runSync('DELETE FROM records WHERE id = ?;', id);
}

/**
 * 自毁方法：删除 records 表并重建空表。
 * 用于防胁迫场景，调用后所有日记数据被清空。
 */
export function destroyAllData(): void {
  const database = getDb();
  database.execSync('DROP TABLE IF EXISTS records;');
  database.execSync(`
    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      date TEXT,
      emoji TEXT,
      title TEXT,
      content TEXT,
      timestamp INTEGER,
      pin_hash TEXT
    );
  `);
}
