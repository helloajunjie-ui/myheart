import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListRenderItem,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AuthScreen, { REAL_PIN_KEY } from './AuthScreen';
import {
  getAllRecords,
  insertRecord,
  updateRecord,
  deleteRecord,
  setRecordPin,
  clearRecordPin,
  type DiaryRecord,
} from './src/db';
import { decryptText, encryptText, hashPin } from './src/crypto';

// 应用状态机
type AppState = 'LOADING' | 'SETUP' | 'LOCKED' | 'UNLOCKED';

// 情绪选项
const EMOJI_OPTIONS = ['😊', '😢', '😡', '😌', '✨'];

// PIN 键盘
const PIN_KEYPAD: (number | 'del')[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'del', 0];

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}.${d.getDate()}`;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatRelativeTime(ts: number): string {
  const now = Date.now();
  const diff = now - ts;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)}小时前`;
  if (diff < 2 * day) return '昨天';
  return formatDate(ts);
}

// 日记卡片
const DiaryCard: React.FC<{
  item: DiaryRecord;
  onPress: () => void;
  showDate: boolean;
  locked: boolean; // 有独立密码且未验证
}> = ({ item, onPress, showDate, locked }) => {
  return (
    <View>
      {showDate ? (
        <View style={styles.dateRow}>
          <View style={styles.datePill}>
            <Text style={styles.datePillText}>{item.date}</Text>
          </View>
        </View>
      ) : null}
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
        onPress={onPress}
      >
        <View style={styles.nodeDot} />
        <View style={styles.cardHeader}>
          <Text style={styles.cardEmoji}>{locked ? '🔒' : item.emoji}</Text>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {locked ? '受保护的日记' : item.title}
          </Text>
        </View>
        {locked ? (
          <Text style={styles.cardLockedHint}>输入独立密码查看内容</Text>
        ) : (
          <Text style={styles.cardContent} numberOfLines={2}>
            {item.content}
          </Text>
        )}
        <Text style={styles.cardTime}>{formatRelativeTime(item.timestamp)}</Text>
      </Pressable>
    </View>
  );
};

// 日记详情页
const DiaryDetail: React.FC<{
  item: DiaryRecord;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ item, onClose, onEdit, onDelete }) => {
  const hasPin = !!item.pinHash;
  return (
    <View style={styles.detailContainer}>
      <View style={styles.detailHeader}>
        <Pressable onPress={onClose} hitSlop={12} style={styles.detailNavBtn}>
          <Text style={styles.detailNavText}>‹ 返回</Text>
        </Pressable>
        <View style={styles.detailHeaderActions}>
          <Pressable onPress={onEdit} hitSlop={12} style={styles.detailNavBtn}>
            <Text style={[styles.detailNavText, styles.detailEditText]}>编辑</Text>
          </Pressable>
          <Pressable onPress={onDelete} hitSlop={12} style={styles.detailNavBtn}>
            <Text style={[styles.detailNavText, styles.detailDeleteText]}>删除</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.detailContent}>
        <View style={styles.detailMetaRow}>
          <Text style={styles.detailEmoji}>{item.emoji}</Text>
          <Text style={styles.detailDate}>
            {item.date} · {formatTime(item.timestamp)}
          </Text>
          {hasPin ? <Text style={styles.detailPinBadge}>🔒 已加密</Text> : null}
        </View>
        <Text style={styles.detailTitle}>{item.title}</Text>
        <Text style={styles.detailBody}>{item.content}</Text>
      </View>
    </View>
  );
};

export default function App() {
  const [appState, setAppState] = useState<AppState>('LOADING');
  const [records, setRecords] = useState<DiaryRecord[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [detailItem, setDetailItem] = useState<DiaryRecord | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOriginal, setEditingOriginal] = useState<{
    date: string;
    timestamp: number;
  } | null>(null);

  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState(EMOJI_OPTIONS[0]);
  const [content, setContent] = useState('');

  const [searchVisible, setSearchVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // 会话级已验证独立密码的日记 ID
  const [verifiedPinIds, setVerifiedPinIds] = useState<Set<string>>(new Set());

  // PIN Modal 状态
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinMode, setPinMode] = useState<'set' | 'verify'>('set');
  const [pinStage, setPinStage] = useState<'input' | 'confirm'>('input');
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState(false);
  const [pinTargetId, setPinTargetId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const realPin = await SecureStore.getItemAsync(REAL_PIN_KEY);
      if (realPin === null) {
        setAppState('SETUP');
      } else {
        setAppState('LOCKED');
      }
    })();
  }, []);

  const loadRecords = useCallback((): DiaryRecord[] => {
    const raw = getAllRecords();
    return raw.map((r) => ({
      ...r,
      title: decryptText(r.title, '数据已损坏'),
      content: decryptText(r.content, '数据已损坏'),
    }));
  }, []);

  const handleUnlocked = useCallback(() => {
    setRecords(loadRecords());
    setAppState('UNLOCKED');
  }, [loadRecords]);

  const refreshRecords = useCallback(() => {
    setRecords(loadRecords());
  }, [loadRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.title.toLowerCase().includes(q) || r.content.toLowerCase().includes(q)
    );
  }, [records, searchQuery]);

  const openModal = useCallback(() => {
    setEditingId(null);
    setEditingOriginal(null);
    setTitle('');
    setEmoji(EMOJI_OPTIONS[0]);
    setContent('');
    setModalVisible(true);
  }, []);

  const openEditModal = useCallback((item: DiaryRecord) => {
    setEditingId(item.id);
    setEditingOriginal({ date: item.date, timestamp: item.timestamp });
    setTitle(item.title);
    setEmoji(item.emoji);
    setContent(item.content);
    setDetailItem(null);
    setModalVisible(true);
  }, []);

  const openDetail = useCallback((item: DiaryRecord) => {
    setDetailItem(item);
  }, []);

  // 点击卡片：有独立密码且未验证则先验证，否则直接打开详情
  const handleCardPress = useCallback(
    (item: DiaryRecord) => {
      if (item.pinHash && !verifiedPinIds.has(item.id)) {
        setPinTargetId(item.id);
        setPinMode('verify');
        setPinStage('input');
        setPinInput('');
        setPinConfirm('');
        setPinError(false);
        setPinModalVisible(true);
      } else {
        openDetail(item);
      }
    },
    [verifiedPinIds, openDetail]
  );

  // PIN 数字输入
  const handlePinDigit = useCallback(
    (digit: string) => {
      setPinError(false);
      if (pinStage === 'input') {
        if (pinInput.length < 4) {
          const next = pinInput + digit;
          setPinInput(next);
          if (next.length === 4) {
            if (pinMode === 'verify') {
              // 验证模式：比对哈希
              const target = records.find((r) => r.id === pinTargetId);
              if (target && target.pinHash === hashPin(next)) {
                // 验证成功
                setVerifiedPinIds((prev) => new Set(prev).add(target.id));
                setPinModalVisible(false);
                // 打开详情页
                const fresh = records.find((r) => r.id === target.id);
                if (fresh) openDetail(fresh);
              } else {
                setPinError(true);
                setPinInput('');
              }
            } else {
              // 设置模式：进入确认
              setPinStage('confirm');
            }
          }
        }
      } else {
        // confirm 阶段
        if (pinConfirm.length < 4) {
          const next = pinConfirm + digit;
          setPinConfirm(next);
          if (next.length === 4) {
            if (next === pinInput) {
              // 确认成功：保存 PIN
              if (editingId !== null) {
                setRecordPin(editingId, hashPin(next));
                refreshRecords();
              }
              setPinModalVisible(false);
              Alert.alert('独立密码已设置', '查看本篇日记时需要输入独立密码。');
            } else {
              setPinError(true);
              setPinInput('');
              setPinConfirm('');
              setPinStage('input');
            }
          }
        }
      }
    },
    [pinStage, pinInput, pinConfirm, pinMode, pinTargetId, records, editingId, refreshRecords, openDetail]
  );

  const handlePinDelete = useCallback(() => {
    setPinError(false);
    if (pinStage === 'input') {
      setPinInput((p) => p.slice(0, -1));
    } else {
      setPinConfirm((p) => p.slice(0, -1));
    }
  }, [pinStage]);

  // 打开设置 PIN Modal
  const openSetPin = useCallback(() => {
    setPinMode('set');
    setPinStage('input');
    setPinInput('');
    setPinConfirm('');
    setPinError(false);
    setPinModalVisible(true);
  }, []);

  // 编辑页锁按钮点击
  const handleLockPress = useCallback(() => {
    if (editingId === null) return;
    const current = records.find((r) => r.id === editingId);
    const hasPin = !!current?.pinHash;
    if (hasPin) {
      Alert.alert('独立密码', '本篇日记已设置独立密码', [
        {
          text: '修改密码',
          onPress: openSetPin,
        },
        {
          text: '清除密码',
          style: 'destructive',
          onPress: () => {
            clearRecordPin(editingId);
            refreshRecords();
            Alert.alert('已清除', '本篇日记的独立密码已移除。');
          },
        },
        { text: '取消', style: 'cancel' },
      ]);
    } else {
      openSetPin();
    }
  }, [editingId, records, openSetPin, refreshRecords]);

  const handleSave = useCallback(() => {
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle && !trimmedContent) {
      Alert.alert('无法保存', '标题和正文均为空，无法保存空日记。');
      return;
    }
    const now = Date.now();
    const encryptedTitle = encryptText(trimmedTitle || '无标题');
    const encryptedContent = trimmedContent ? encryptText(trimmedContent) : '';

    if (editingId !== null) {
      updateRecord({
        id: editingId,
        date: editingOriginal?.date ?? formatDate(now),
        emoji,
        title: encryptedTitle,
        content: encryptedContent,
        timestamp: editingOriginal?.timestamp ?? now,
      });
    } else {
      insertRecord({
        id: generateUUID(),
        date: formatDate(now),
        emoji,
        title: encryptedTitle,
        content: encryptedContent,
        timestamp: now,
      });
    }
    setModalVisible(false);
    setEditingId(null);
    setEditingOriginal(null);
    refreshRecords();
  }, [title, content, emoji, editingId, editingOriginal, refreshRecords]);

  const handleDelete = useCallback(() => {
    if (editingId === null && detailItem === null) return;
    const targetId = editingId ?? detailItem?.id;
    if (!targetId) return;
    Alert.alert('删除日记', '删除后不可恢复，确定删除这条日记吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          deleteRecord(targetId);
          setModalVisible(false);
          setEditingId(null);
          setEditingOriginal(null);
          setDetailItem(null);
          // 从已验证集合中移除
          setVerifiedPinIds((prev) => {
            const next = new Set(prev);
            next.delete(targetId);
            return next;
          });
          refreshRecords();
        },
      },
    ]);
  }, [editingId, detailItem, refreshRecords]);

  const renderItem: ListRenderItem<DiaryRecord> = ({ item, index }) => {
    const prev = index > 0 ? filteredRecords[index - 1] : undefined;
    const showDate = !prev || prev.date !== item.date;
    const locked = !!item.pinHash && !verifiedPinIds.has(item.id);
    return (
      <DiaryCard
        item={item}
        onPress={() => handleCardPress(item)}
        showDate={showDate}
        locked={locked}
      />
    );
  };

  const emojiStats = useMemo(() => {
    const total = filteredRecords.length;
    const counts = EMOJI_OPTIONS.map((e) => ({
      emoji: e,
      count: filteredRecords.filter((r) => r.emoji === e).length,
    }));
    return { total, counts };
  }, [filteredRecords]);

  const renderStatsHeader = useCallback(() => {
    if (emojiStats.total === 0) return null;
    return (
      <View style={styles.statsCard}>
        <Text style={styles.statsTitle}>情绪分布</Text>
        <View style={styles.statsRow}>
          {emojiStats.counts.map(({ emoji, count }) => {
            const ratio = emojiStats.total > 0 ? count / emojiStats.total : 0;
            return (
              <View key={emoji} style={styles.statsItem}>
                <Text style={styles.statsEmoji}>{emoji}</Text>
                <View style={styles.statsBarTrack}>
                  <View
                    style={[
                      styles.statsBarFill,
                      { width: `${Math.max(ratio * 100, count > 0 ? 8 : 0)}%` },
                    ]}
                  />
                </View>
                <Text style={styles.statsCount}>{count}</Text>
              </View>
            );
          })}
        </View>
      </View>
    );
  }, [emojiStats]);

  // 当前编辑日记是否有 PIN
  const editingHasPin = useMemo(() => {
    if (editingId === null) return false;
    return !!records.find((r) => r.id === editingId)?.pinHash;
  }, [editingId, records]);

  if (appState === 'LOADING') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#002FA7" />
      </View>
    );
  }

  if (appState === 'SETUP') {
    return <AuthScreen mode="setup" onUnlocked={handleUnlocked} />;
  }

  if (appState === 'LOCKED') {
    return <AuthScreen mode="locked" onUnlocked={handleUnlocked} />;
  }

  return (
    <View style={styles.container}>
      <View style={styles.timeline} pointerEvents="none" />

      <View style={styles.topBar}>
        <Text style={styles.appTitle}>内心</Text>
        <Pressable
          onPress={() => {
            setSearchVisible((v) => !v);
            if (searchVisible) setSearchQuery('');
          }}
          hitSlop={10}
          style={styles.searchBtn}
        >
          <Text style={styles.searchIcon}>{searchVisible ? '✕' : '🔍'}</Text>
        </Pressable>
      </View>

      {searchVisible ? (
        <View style={styles.searchBar}>
          <TextInput
            style={styles.searchInput}
            placeholder="搜索日记标题或内容…"
            placeholderTextColor="#B9B9B2"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoFocus
          />
        </View>
      ) : null}

      <FlatList
        data={filteredRecords}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={renderStatsHeader}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>📝</Text>
            <Text style={styles.emptyText}>
              {searchQuery ? '没有找到匹配的日记' : '还没有日记\n点击右下角开始记录'}
            </Text>
          </View>
        }
      />

      <Pressable
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        onPress={openModal}
        accessibilityLabel="写日记"
      >
        <Text style={styles.fabPlus}>+</Text>
      </Pressable>

      {/* 详情页 Modal */}
      <Modal
        visible={detailItem !== null}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setDetailItem(null)}
      >
        {detailItem ? (
          <DiaryDetail
            item={detailItem}
            onClose={() => setDetailItem(null)}
            onEdit={() => openEditModal(detailItem)}
            onDelete={handleDelete}
          />
        ) : null}
      </Modal>

      {/* 编辑/新建 Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalHeader}>
            {editingId !== null ? (
              <Pressable onPress={handleDelete} hitSlop={12}>
                <Text style={[styles.headerAction, styles.headerDelete]}>删除</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => setModalVisible(false)} hitSlop={12}>
                <Text style={styles.headerAction}>取消</Text>
              </Pressable>
            )}
            <Text style={styles.headerTitle}>
              {editingId !== null ? '编辑日记' : '新日记'}
            </Text>
            <Pressable onPress={handleSave} hitSlop={12}>
              <Text style={[styles.headerAction, styles.headerSave]}>保存</Text>
            </Pressable>
          </View>

          <TextInput
            style={styles.titleInput}
            placeholder="给今天起个标题…"
            placeholderTextColor="#B9B9B2"
            value={title}
            onChangeText={setTitle}
            maxLength={40}
          />

          {/* emoji 选择 + 独立密码锁按钮（仅编辑模式） */}
          <View style={styles.emojiRow}>
            {EMOJI_OPTIONS.map((e) => (
              <Pressable
                key={e}
                onPress={() => setEmoji(e)}
                style={[styles.emojiOption, emoji === e && styles.emojiOptionActive]}
              >
                <Text style={styles.emojiOptionText}>{e}</Text>
              </Pressable>
            ))}
            {editingId !== null ? (
              <Pressable
                onPress={handleLockPress}
                style={[styles.lockBtn, editingHasPin && styles.lockBtnActive]}
                hitSlop={8}
              >
                <Text style={styles.lockIcon}>{editingHasPin ? '🔒' : '🔓'}</Text>
              </Pressable>
            ) : null}
          </View>

          <TextInput
            style={styles.contentInput}
            placeholder="写下此刻的心情…"
            placeholderTextColor="#B9B9B2"
            value={content}
            onChangeText={setContent}
            multiline
            textAlignVertical="top"
          />

          <Text style={styles.wordCount}>{content.length} 字</Text>
        </KeyboardAvoidingView>
      </Modal>

      {/* PIN 输入 Modal */}
      <Modal
        visible={pinModalVisible}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setPinModalVisible(false)}
      >
        <View style={styles.pinContainer}>
          <Text style={styles.pinTitle}>
            {pinMode === 'verify'
              ? '输入独立密码'
              : pinStage === 'input'
                ? '设置独立密码'
                : '确认独立密码'}
          </Text>
          <Text style={styles.pinSubtitle}>
            {pinMode === 'verify'
              ? '查看本篇受保护的日记'
              : pinStage === 'input'
                ? '4 位数字，用于查看本篇日记'
                : '请再次输入以确认'}
          </Text>

          <View style={styles.pinDotsRow}>
            {[0, 1, 2, 3].map((i) => {
              const filled =
                pinStage === 'input' ? i < pinInput.length : i < pinConfirm.length;
              return (
                <View
                  key={i}
                  style={[styles.pinDot, filled && styles.pinDotFilled, pinError && styles.pinDotError]}
                />
              );
            })}
          </View>

          {pinError ? (
            <Text style={styles.pinErrorText}>
              {pinMode === 'verify' ? '密码错误' : '两次输入不一致'}
            </Text>
          ) : (
            <View style={styles.pinErrorPlaceholder} />
          )}

          <View style={styles.pinKeypad}>
            {PIN_KEYPAD.map((key) => (
              <Pressable
                key={String(key)}
                style={({ pressed }) => [styles.pinKey, pressed && styles.pinKeyPressed]}
                onPress={() => (key === 'del' ? handlePinDelete() : handlePinDigit(String(key)))}
              >
                <Text style={styles.pinKeyText}>{key === 'del' ? '⌫' : key}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable onPress={() => setPinModalVisible(false)} hitSlop={12}>
            <Text style={styles.pinCancel}>取消</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9F9F7',
  },
  center: {
    flex: 1,
    backgroundColor: '#F9F9F7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 56,
    paddingBottom: 12,
    backgroundColor: '#F9F9F7',
  },
  appTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#2C2C2C',
    letterSpacing: 2,
  },
  searchBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F0F0EC',
  },
  searchIcon: {
    fontSize: 18,
  },
  searchBar: {
    paddingHorizontal: 24,
    paddingBottom: 12,
  },
  searchInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: '#2C2C2C',
    borderWidth: 1,
    borderColor: '#E8E8E3',
  },
  timeline: {
    position: 'absolute',
    left: 52,
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: '#E8E8E3',
  },
  listContent: {
    paddingVertical: 16,
    paddingBottom: 120,
  },
  dateRow: {
    marginLeft: 72,
    marginBottom: 12,
    marginTop: 8,
  },
  datePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#2C2C2C',
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 14,
  },
  datePillText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  card: {
    position: 'relative',
    marginLeft: 72,
    marginRight: 20,
    marginBottom: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  nodeDot: {
    position: 'absolute',
    left: -30,
    top: 20,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#002FA7',
    borderWidth: 2.5,
    borderColor: '#F9F9F7',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardEmoji: {
    fontSize: 20,
    marginRight: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#2C2C2C',
  },
  cardContent: {
    fontSize: 14,
    lineHeight: 21,
    color: '#5A5A54',
    marginBottom: 8,
  },
  cardLockedHint: {
    fontSize: 13,
    color: '#A0A09A',
    marginBottom: 8,
    fontStyle: 'italic',
  },
  cardTime: {
    fontSize: 12,
    color: '#A0A09A',
  },
  emptyWrap: {
    alignItems: 'center',
    marginTop: 100,
  },
  emptyEmoji: {
    fontSize: 48,
    marginBottom: 16,
    opacity: 0.6,
  },
  emptyText: {
    textAlign: 'center',
    color: '#A0A09A',
    fontSize: 15,
    lineHeight: 22,
  },
  fab: {
    position: 'absolute',
    right: 24,
    bottom: 40,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#002FA7',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#002FA7',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  fabPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.92 }],
  },
  fabPlus: {
    color: '#FFFFFF',
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '300',
  },
  detailContainer: {
    flex: 1,
    backgroundColor: '#F9F9F7',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 12,
  },
  detailHeaderActions: {
    flexDirection: 'row',
  },
  detailNavBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  detailNavText: {
    fontSize: 16,
    color: '#2C2C2C',
    fontWeight: '500',
  },
  detailEditText: {
    color: '#002FA7',
    fontWeight: '600',
  },
  detailDeleteText: {
    color: '#C0392B',
    fontWeight: '600',
  },
  detailContent: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 16,
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    flexWrap: 'wrap',
  },
  detailEmoji: {
    fontSize: 24,
    marginRight: 10,
  },
  detailDate: {
    fontSize: 14,
    color: '#8A8A84',
  },
  detailPinBadge: {
    fontSize: 12,
    color: '#002FA7',
    marginLeft: 12,
    backgroundColor: '#E8ECF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  detailTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#2C2C2C',
    marginBottom: 20,
    lineHeight: 32,
  },
  detailBody: {
    fontSize: 16,
    lineHeight: 26,
    color: '#3A3A36',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#F9F9F7',
    paddingTop: 56,
    paddingHorizontal: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  headerAction: {
    fontSize: 16,
    color: '#2C2C2C',
  },
  headerSave: {
    fontWeight: '700',
    color: '#002FA7',
  },
  headerDelete: {
    color: '#C0392B',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#2C2C2C',
  },
  titleInput: {
    fontSize: 22,
    fontWeight: '700',
    color: '#2C2C2C',
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E8E8E3',
    marginBottom: 16,
  },
  emojiRow: {
    flexDirection: 'row',
    marginBottom: 16,
    alignItems: 'center',
  },
  emojiOption: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#E8E8E3',
  },
  emojiOptionActive: {
    backgroundColor: '#002FA7',
    borderColor: '#002FA7',
    transform: [{ scale: 1.1 }],
  },
  emojiOptionText: {
    fontSize: 22,
  },
  lockBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#E8E8E3',
  },
  lockBtnActive: {
    backgroundColor: '#002FA7',
    borderColor: '#002FA7',
  },
  lockIcon: {
    fontSize: 20,
  },
  contentInput: {
    flex: 1,
    fontSize: 16,
    lineHeight: 24,
    color: '#2C2C2C',
    textAlignVertical: 'top',
    padding: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E8E8E3',
  },
  wordCount: {
    textAlign: 'right',
    fontSize: 12,
    color: '#A0A09A',
    marginTop: 8,
    marginBottom: 16,
  },
  statsCard: {
    marginLeft: 72,
    marginRight: 20,
    marginBottom: 20,
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  statsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#8A8A84',
    marginBottom: 12,
    letterSpacing: 1,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statsItem: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: 4,
  },
  statsEmoji: {
    fontSize: 18,
    marginBottom: 6,
  },
  statsBarTrack: {
    width: '100%',
    height: 5,
    borderRadius: 3,
    backgroundColor: '#EDEDE8',
    overflow: 'hidden',
  },
  statsBarFill: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#002FA7',
  },
  statsCount: {
    fontSize: 12,
    color: '#8A8A84',
    marginTop: 6,
    fontWeight: '600',
  },
  // PIN Modal
  pinContainer: {
    flex: 1,
    backgroundColor: '#F9F9F7',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  pinTitle: {
    fontSize: 24,
    fontWeight: '300',
    color: '#2C2C2C',
    letterSpacing: 3,
    marginBottom: 10,
  },
  pinSubtitle: {
    fontSize: 14,
    color: '#8A8A84',
    textAlign: 'center',
    marginBottom: 32,
  },
  pinDotsRow: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  pinDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#C9C9C2',
    marginHorizontal: 12,
  },
  pinDotFilled: {
    backgroundColor: '#002FA7',
    borderColor: '#002FA7',
  },
  pinDotError: {
    borderColor: '#C0392B',
    backgroundColor: '#C0392B',
  },
  pinErrorText: {
    fontSize: 13,
    color: '#C0392B',
    height: 18,
    marginBottom: 16,
  },
  pinErrorPlaceholder: {
    height: 18,
    marginBottom: 16,
  },
  pinKeypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 280,
    justifyContent: 'center',
    marginBottom: 32,
  },
  pinKey: {
    width: 72,
    height: 72,
    margin: 10,
    borderRadius: 36,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  pinKeyPressed: {
    backgroundColor: '#EDEDE8',
    transform: [{ scale: 0.92 }],
  },
  pinKeyText: {
    fontSize: 24,
    color: '#2C2C2C',
    fontWeight: '400',
  },
  pinCancel: {
    fontSize: 15,
    color: '#8A8A84',
    letterSpacing: 1,
  },
});
