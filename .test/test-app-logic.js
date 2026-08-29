/**
 * 《内心》路线图新功能逻辑验证
 * 复刻 App.tsx 三段纯逻辑：emojiStats 统计 / showDate 日期分组 / handleSave 编辑分支
 * 独立于组件实现，验证计算正确性与编辑行为。
 */
'use strict';

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}  ${detail || ''}`); }
}

// ---------- 复刻 App.tsx 常量与函数 ----------
const EMOJI_OPTIONS = ['😊', '😢', '😡', '😌', '✨'];
function formatDate(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}.${d.getDate()}`;
}
// emojiStats（App.tsx useMemo 内逻辑）
function computeStats(records) {
  const total = records.length;
  const counts = EMOJI_OPTIONS.map((e) => ({
    emoji: e,
    count: records.filter((r) => r.emoji === e).length,
  }));
  return { total, counts };
}
// showDate（App.tsx renderItem 内逻辑：与上一条同日期则隐藏）
function showDateList(records) {
  return records.map((item, index) => {
    const prev = index > 0 ? records[index - 1] : undefined;
    return { id: item.id, showDate: !prev || prev.date !== item.date };
  });
}

// ---------- 1. 情绪统计 ----------
console.log('[TF1] emojiStats 情绪统计');
const records = [
  { id: 'a', date: '8.29', emoji: '😊', timestamp: 300 },
  { id: 'b', date: '8.29', emoji: '😊', timestamp: 200 },
  { id: 'c', date: '8.28', emoji: '😢', timestamp: 100 },
  { id: 'd', date: '8.27', emoji: '😊', timestamp: 50 },
  { id: 'e', date: '8.26', emoji: '✨', timestamp: 10 },
];
const stats = computeStats(records);
check('总数 = 5', stats.total === 5);
const m = (e) => stats.counts.find((c) => c.emoji === e).count;
check('😊 计数 3', m('😊') === 3);
check('😢 计数 1', m('😢') === 1);
check('😡 计数 0', m('😡') === 0);
check('✨ 计数 1', m('✨') === 1);
const ratio = (e) => m(e) / stats.total;
check('😊 占比 0.6', ratio('😊') === 0.6);
check('😡 占比 0（空情绪条不显示）', ratio('😡') === 0);
// 空列表
check('空列表 total=0（头部返回 null）', computeStats([]).total === 0);
// 编辑/删除后统计随之更新（records 驱动）
const afterDelete = records.filter((r) => r.id !== 'a');
check('删除后统计重算（😊 2）', computeStats(afterDelete).counts.find((c) => c.emoji === '😊').count === 2);

// ---------- 2. 日期分组 ----------
console.log('\n[TF2] showDate 日期分组（按 timestamp DESC）');
// records 已按 timestamp DESC（最新在前）
const sd = showDateList(records);
check('第一条(8.29)显示日期', sd[0].showDate === true);
check('同天第二条(8.29)隐藏日期', sd[1].showDate === false);
check('不同天(8.28)显示日期', sd[2].showDate === true);
check('不同天(8.27)显示日期', sd[3].showDate === true);
check('不同天(8.26)显示日期', sd[4].showDate === true);
// 三条同天
const sameDay = [
  { id: 'x', date: '9.1', timestamp: 3 },
  { id: 'y', date: '9.1', timestamp: 2 },
  { id: 'z', date: '9.1', timestamp: 1 },
];
const sd2 = showDateList(sameDay);
check('三连同样日期仅首条显示', sd2[0].showDate === true && sd2[1].showDate === false && sd2[2].showDate === false);

// ---------- 3. 编辑行为（handleSave 编辑分支复刻） ----------
console.log('\n[TF3] 编辑保存行为（UX 优先：保留原日期/时间戳 + 空内容明确提示）');
const NOW_TS = Date.now();
// 复刻 App.tsx handleSave：编辑保留原 id/date/timestamp，空内容给出提示而非静默
function handleSaveEdit({ editingId, editingOriginal, title, content, emoji }) {
  const trimmedTitle = title.trim();
  const trimmedContent = content.trim();
  if (!trimmedTitle && !trimmedContent) {
    return { saved: false, alerted: true }; // 空内容 → Alert 明确提示
  }
  const now = NOW_TS;
  return {
    saved: true,
    id: editingId,
    date: editingOriginal ? editingOriginal.date : formatDate(now),
    emoji,
    title: trimmedTitle,
    content: trimmedContent,
    timestamp: editingOriginal ? editingOriginal.timestamp : now,
  };
}
const oldMeta = { date: '8.28', timestamp: 1000 };
const edited = handleSaveEdit({ editingId: 'old-id', editingOriginal: oldMeta, title: '改后标题', content: '改后正文', emoji: '😢' });
check('编辑保留原 id', edited.id === 'old-id');
check('【修复】编辑保留原日期（8.28 不变）', edited.date === '8.28', edited.date);
check('【修复】编辑保留原时间戳（排序位置不变）', edited.timestamp === 1000, edited.timestamp);
check('编辑后 emoji/标题/正文更新', edited.emoji === '😢' && edited.title === '改后标题' && edited.content === '改后正文');
const added = handleSaveEdit({ editingId: null, editingOriginal: null, title: '新', content: '内容', emoji: '😊' });
check('新增模式使用当前日期/时间戳', added.date === formatDate(NOW_TS) && added.timestamp === NOW_TS);
const empty = handleSaveEdit({ editingId: 'old-id', editingOriginal: oldMeta, title: '  ', content: '  ', emoji: '😊' });
check('【修复】空内容保存 → 明确提示（不静默）', empty.saved === false && empty.alerted === true);
const edit2 = handleSaveEdit({ editingId: 'old-id', editingOriginal: oldMeta, title: '标题', content: '  ', emoji: '😊' });
check('编辑只清空正文 → 正文存空串、可保存', edit2.saved === true && edit2.content === '');

console.log(`\n========== 结果: ${pass} 通过, ${fail} 失败 ==========`);
process.exit(fail > 0 ? 1 : 0);
