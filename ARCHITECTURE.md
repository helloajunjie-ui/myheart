# 《内心》架构文档

> 本文档 100% 反映当前磁盘文件的真实状态。任何与磁盘不一致的描述均视为文档缺陷，需立即修正。

## 1. 项目定位

《内心》是一款纯本地私密日记 App，基于 **Expo (React Native)** 开发。当前已实现：主界面（极简时间线，含节点圆点与日期分组）+ 本地 SQLite 持久化 + 写日记功能 + 日记编辑/删除 + 日记详情页 + 全文搜索 + 字数统计 + 相对时间 + 情绪统计可视化 + 门禁系统（密码锁）+ 防胁迫自毁机制 + **AES 密文存储** + **单篇日记独立密码**。**无任何网络能力**，数据全部存储在本地。

## 2. 技术栈（当前真实依赖）

| 依赖 | 版本 | 用途 |
| --- | --- | --- |
| `expo` | ~51.0.0 | 应用框架 / 开发服务器 |
| `react` | 18.2.0 | UI 运行时 |
| `react-native` | 0.74.5 | 原生渲染 |
| `expo-sqlite` | 14.0.6 | 本地 SQLite 持久化 |
| `expo-secure-store` | 13.0.2 | 密码 / master_key 安全存储 |
| `expo-haptics` | 13.0.1 | 防胁迫震动反馈 |
| `crypto-js` | 4.2.0 | AES 加解密 |
| `@types/crypto-js` | - | crypto-js 类型（dev） |
| `expo-status-bar` | ~1.12.1 | 状态栏（已声明，当前未在代码中引用） |
| `typescript` | ~5.3.3 | 类型检查（dev） |
| `@types/react` | ~18.2.45 | React 类型（dev） |

**约束**：不引入任何第三方 UI 库（如 NativeBase），全部使用 `StyleSheet` 手写样式。

## 3. 目录结构（当前真实状态）

```
nodoll/
├── App.tsx            # 根组件：状态机 + 时间线 + 搜索 + 详情页 + FAB + 写日记 Modal + 加解密
├── AuthScreen.tsx     # 门禁界面：SETUP 设置页 + LOCKED 解锁页 + 密钥管理
├── src/
│   ├── db.ts          # SQLite 数据层：连接、建表、查询、插入、自毁
│   └── crypto.ts      # 加密层：master_key 管理 + AES 加解密
├── package.json       # 依赖与脚本
├── app.json           # Expo 配置
├── babel.config.js    # Babel 配置（babel-preset-expo）
├── tsconfig.json      # TypeScript 配置（继承 expo/tsconfig.base）
└── node_modules/      # 已安装依赖（npm install 生成）
```

## 4. 应用状态机（App.tsx）

应用启动后按以下状态流转：

```
LOADING → SETUP（首次，无密码）→ UNLOCKED
        → LOCKED（已有密码）→ UNLOCKED
```

| 状态 | 说明 |
| --- | --- |
| `LOADING` | 启动时读取 SecureStore，显示加载指示器 |
| `SETUP` | 首次使用，设置真实密码 + 防胁迫密码 + 生成 master_key |
| `LOCKED` | 需解锁，输入密码 |
| `UNLOCKED` | 进入时间线，可读写日记 |

### 4.1 启动流程

`useEffect` 读取 SecureStore 中的 `real_pin`：
- 不存在 → `SETUP`
- 存在 → `LOCKED`

### 4.2 进入 UNLOCKED

`handleUnlocked()` 调用 `loadRecords()` 解密并加载记录，切换到 `UNLOCKED`。

## 5. 加密层：src/crypto.ts

### 5.1 master_key 管理

| 函数 | 说明 |
| --- | --- |
| `generateMasterKey()` | 生成 256 bit 随机字符串（`CryptoJS.lib.WordArray.random(32)`，失败降级为随机拼接） |
| `saveMasterKey(key)` | 写入 SecureStore（键 `master_key`） |
| `loadMasterKey()` | 从 SecureStore 读取并缓存到内存，返回 key 或 null |
| `shredMasterKey()` | **密码粉碎**：删除 SecureStore 中的 master_key，并清空内存缓存 |
| `rotateMasterKey()` | **密钥轮换**：粉碎旧 master_key（删除 SecureStore 中的 key + 清空内存）后，生成新 key 并保存。用于防胁迫自毁后，既保证旧密文永久不可解，又让 App 保持可用 |
| `getMasterKey()` | 获取内存中的 master_key |

master_key 以**模块级单例**（`let masterKey`）保存在内存中，解锁后持有，进程生命周期内有效。

### 5.2 AES 加解密

| 函数 | 说明 |
| --- | --- |
| `encryptText(plain)` | `CryptoJS.AES.encrypt(plain, key).toString()`；master_key 未加载时抛错 |
| `decryptText(cipher, fallback)` | 空密文（`!cipher`）直接返回空串（合法空内容，非损坏）；否则 `CryptoJS.AES.decrypt(cipher, key).toString(CryptoJS.enc.Utf8)`，解密失败或结果为空时返回 fallback（默认"数据已损坏"） |

### 5.3 单篇日记独立密码

| 函数 | 说明 |
| --- | --- |
| `hashPin(pin)` | 对 4 位 PIN 做 `CryptoJS.SHA256(pin).toString(CryptoJS.enc.Hex)`，得到 SHA-256 哈希。**只存哈希不存明文**，验证时比对哈希 |

> 单篇日记独立密码是**第二层访问控制**：日记正文仍由 master_key 加密，PIN 仅控制"能否查看本篇内容"。PIN 哈希存于数据库 `pin_hash` 列。

## 6. 门禁系统（AuthScreen.tsx）

单一组件处理 `setup` 与 `locked` 两种模式，极简冷淡风格。界面美化：标题 `fontWeight: 300` + `letterSpacing: 4`，密码圆点错误态为红色（`dotError`），"确定"键为克莱因蓝（`keyOk`），数字键为带阴影的圆形按钮。

### 6.1 SecureStore 键

| 键 | 内容 |
| --- | --- |
| `real_pin` | 真实密码（4 位数字） |
| `duress_pin` | 防胁迫密码（4 位数字） |
| `master_key` | 高强度随机字符串（AES 加密密钥） |

### 6.2 SETUP 模式（两阶段）

1. 第一阶段：输入真实密码 → 暂存于 state
2. 第二阶段：输入防胁迫密码 → **校验与真实密码不得相同**（相同则报错并回到第一阶段重新设置，避免正常解锁误触发自毁）→ 写入两个 PIN 码 → **生成 master_key 并写入 SecureStore** → 加载到内存 → 进入 UNLOCKED

### 6.3 LOCKED 模式（解锁校验）

输入 4 位后点"确定"触发校验：

- **真实密码匹配** → `loadMasterKey()` 读取 master_key 到内存 → 正常进入 UNLOCKED。
- **防胁迫密码匹配**（核心功能）：
  1. `Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)` 沉重物理震动
  2. `destroyAllData()` 清空所有日记数据
  3. **`rotateMasterKey()` 密钥轮换**：粉碎旧 master_key（旧密文永久不可解密）并生成新 key，使 App 保持可用、不暴露异常
  4. 静默进入 UNLOCKED（时间线为空），不暴露异常
  5. **PIN 码保持原样**（不删除），防止被胁迫者察觉异常
- **均不匹配** → 清空输入，显示"密码错误"。

### 6.4 防重复触发

`duressTriggered` ref 确保自毁逻辑只执行一次，避免重复清空。

## 7. 数据层：src/db.ts

### 7.1 数据结构

```ts
interface DiaryRecord {
  id: string;      // UUID 主键（明文）
  date: string;    // 展示用日期，如 "8.28"（明文）
  emoji: string;   // 情绪标签（明文）
  title: string;   // 标题（AES 密文）
  content: string; // 正文（AES 密文）
  timestamp: number; // 毫秒时间戳（明文，用于排序）
  pinHash?: string | null; // 单篇独立密码的 SHA-256 哈希（null/undefined 表示无密码）
}
```

> 说明：`id`、`date`、`emoji`、`timestamp` 保持明文，便于数据库排序与查询，不含敏感信息。`title`、`content` 为 AES 密文。`pinHash` 为单篇独立密码的 SHA-256 哈希（非明文密码）。

### 7.2 数据库连接

- 使用 expo-sqlite SDK 51 的同步 API `openDatabaseSync('neixin.db')`。
- 数据库连接为**模块级单例**（`let db`），惰性初始化，进程生命周期内复用。
- 建表语句（`IF NOT EXISTS` 幂等）：

```sql
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY,
  date TEXT,
  emoji TEXT,
  title TEXT,
  content TEXT,
  timestamp INTEGER,
  pin_hash TEXT
);
```

**schema 迁移**：旧版表（无 `pin_hash` 列）在 `getDb()` 初始化时通过 `PRAGMA table_info(records)` 检测，若缺列则自动 `ALTER TABLE records ADD COLUMN pin_hash TEXT;`，无需清空数据。

### 7.3 数据操作函数

| 函数 | 说明 |
| --- | --- |
| `getDb()` | 获取/初始化数据库连接并建表 + 自动迁移 `pin_hash` 列 |
| `getAllRecords()` | 查询全部记录，按 `timestamp DESC` 排序 |
| `insertRecord(record)` | 插入一条新记录（含 `pin_hash`） |
| `updateRecord(record)` | 按 `id` 更新一条记录（编辑日记，**不更新 pin_hash**，PIN 单独管理） |
| `setRecordPin(id, pinHash)` | 设置/更新单篇日记的独立密码哈希 |
| `clearRecordPin(id)` | 清除单篇日记的独立密码（置 NULL） |
| `deleteRecord(id)` | 按 `id` 删除一条记录 |
| `destroyAllData()` | **自毁**：`DROP TABLE IF EXISTS records` 并重建空表（含 `pin_hash` 列） |

## 8. 核心模块：App.tsx（UNLOCKED 状态）

### 8.1 数据流（加解密）

- **保存**：`handleSave()` 对 `title`/`content` 调用 `encryptText()` 加密后，连同明文字段一起 `insertRecord()` 写入 SQLite。**空正文存空串（不加密）**，避免解密时与"数据损坏"混淆。
- **读取**：`loadRecords()` 从 SQLite 读出后，对 `title`/`content` 调用 `decryptText()` 解密再渲染。
- **解密失败兼容**：`decryptText()` 在密钥不匹配或数据损坏时返回"数据已损坏"（兼容旧明文数据）。

### 8.2 写日记 / 编辑 / 删除交互

- **FAB**：右下角悬浮圆形按钮，克莱因蓝（`#002FA7`），内部白色 `+` 号，带发光阴影，点击进入新增。
- **Modal**：全屏滑动弹层（`presentationStyle="fullScreen"`），新增与编辑共用，包含：
  - 顶栏：新增模式为"取消 / 新日记 / 保存"；编辑模式为"删除 / 编辑日记 / 保存"
  - 标题输入框（`TextInput`，单行，maxLength 40，白色圆角卡片）
  - 情绪点选：5 个 Emoji（`😊 😢 😡 😌 ✨`），默认选中第一个；选中态为克莱因蓝填充 + 1.1 倍放大
  - 正文输入框（多行 `TextInput`，占满剩余空间，白色圆角卡片）
- **编辑**：点击时间线卡片进入**详情页**，详情页内点"编辑"进入编辑模式，`editingId` 非 null；保存时调用 `updateRecord()` 按原 id 更新，**保留原 date/timestamp**（`editingOriginal` 记录原值，编辑不改创作时间与排序位置）。
- **删除**：编辑模式顶栏"删除"按钮，经 `Alert` 确认后调用 `deleteRecord(id)` 删除（不可逆操作，删除前必须确认）。
- **空日记保护**：标题与正文均 trim 后为空时通过 `Alert` 明确提示"无法保存"；标题为空时默认存为"无标题"。

### 8.3 渲染机制

- 使用 `FlatList` 渲染列表，保证长列表滚动性能。
- 时间轴为绝对定位装饰线：`left: '20%'`、宽 1px、浅灰 `#E3E3DE`，`pointerEvents="none"` 不拦截触摸。
- 卡片内容位于时间线右侧（`marginLeft: '20%'`），与时间轴对齐。
- **节点圆点**：每张卡片在时间轴位置（屏幕 20% 处）显示克莱因蓝空心圆点（`nodeDot`，绝对定位 `left: -20`）。
- **日期分组**：同一天的多条记录只显示一次大日期（`renderItem` 判断与前一条是否同 `date`，决定 `showDate`），日期以黑色圆角胶囊（`datePill`）呈现。
- **情绪统计条**：`ListHeaderComponent` 展示 5 个 emoji 的计数与占比条（`emojiStats` 基于明文 emoji 字段用 `useMemo` 计算），白色圆角卡片。
- **相对时间**：`formatRelativeTime(ts)` 将时间戳格式化为"刚刚 / x分钟前 / x小时前 / 昨天 / 具体日期"，显示在卡片头部。
- **字数统计**：编辑页正文下方显示 `{content.length} 字`。
- `ListEmptyComponent`：无记录时显示 📝 图标 + 引导文案。

### 8.4 视觉规范

| 元素 | 值 |
| --- | --- |
| 页面背景 | `#F9F9F7`（米白） |
| 时间轴 | `#E3E3DE`，1px |
| 字体颜色 | `#333333`（深灰，拒绝纯黑） |
| 日期 | 34px 粗体 |
| 标题 | 17px 粗体 |
| 摘要 | 14px，`numberOfLines={2}` 两行省略 |
| FAB | 克莱因蓝 `#002FA7`，60px 圆形，发光阴影 |
| 日记卡片 | 白色圆角卡片 + 阴影 |
| 日期分组 | 黑色圆角胶囊（`datePill`） |
| 情绪选中态 | 克莱因蓝填充 + 1.1 倍放大 |
| 顶栏标题 | "内心" 28px + 圆形搜索按钮 |

### 8.5 搜索

- **入口**：顶栏右侧圆形搜索按钮，点击展开搜索栏（`searchVisible`）。
- **过滤**：`filteredRecords`（`useMemo`）按标题或正文（解密后）包含关键词过滤，纯前端过滤，无新增依赖。
- **统计联动**：`emojiStats` 基于 `filteredRecords` 计算，搜索时情绪统计同步反映搜索结果。

### 8.6 日记详情页

- **DiaryDetail**：独立 Modal（`detailItem` state），点击时间线卡片进入。
- 顶栏：返回 / 日记详情 / 编辑按钮。
- 内容区展示：完整标题、正文、情绪、日期与时间（`{item.date} · {formatTime(item.timestamp)}` 完整日期时间）。
- 提供返回、编辑、删除三个操作。

### 8.7 单篇日记独立密码

单篇日记可设置独立 4 位 PIN，作为**第二层访问控制**（正文仍由 master_key 加密，PIN 仅控制能否查看）。

- **会话级缓存**：`verifiedPinIds`（`Set<string>`）记录本会话已验证的日记 id，验证通过后本次会话不再重复输密码；杀进程后失效。
- **PIN 输入 Modal**：与主密码同风格的数字键盘（`PIN_KEYPAD`），支持输入/删除/取消，圆点错误态为红色。
- **设置 PIN**：编辑页 emoji 行最右侧锁按钮（🔓）→ 输入 4 位 → 再输确认 → 两次一致则 `setRecordPin(id, hashPin(pin))` 保存哈希。
- **已有 PIN**：锁按钮变 🔒 蓝色，点击弹出"修改密码 / 清除密码"；清除调用 `clearRecordPin(id)`。
- **列表展示**：有 PIN 且未验证的卡片显示 🔒 + "受保护的日记" + "输入独立密码查看内容"（`locked` prop）。
- **点击查看**：`handleCardPress` 检测 `item.pinHash && !verifiedPinIds.has(id)` 则先弹 PIN 验证 Modal；验证比对 `target.pinHash === hashPin(next)`，成功加入 `verifiedPinIds` 并进入详情页，失败显示红色"密码错误"并清空输入。
- **详情页徽章**：有 PIN 的日记详情页顶部显示"🔒 已加密"徽章（`detailPinBadge`）。

## 9. 技术债与已知妥协（如实记录）

1. **crypto-js 已停止维护**：crypto-js 4.2.0 官方已弃用（deprecated），存在潜在安全维护风险。当前为满足 AES 需求选用，未来应迁移到更安全的库（如 `expo-crypto` 或原生加密）。
2. **AES 使用 passphrase 模式**：`CryptoJS.AES.encrypt(text, key)` 使用基于密码的派生（非标准 KDF 参数），安全性弱于显式 IV + 盐的规范实现。属当前实现选择。
3. **master_key 明文存于 SecureStore**：SecureStore 提供系统级加密存储，但 master_key 本身未二次加密。
4. **时间线对齐耦合**：时间轴 `left: '20%'` 与卡片 `marginLeft: '20%'` 对齐耦合。
5. **无 web 支持**：未安装 `react-dom` / `react-native-web`。
6. **`expo-status-bar` 未引用**：冗余声明。
7. **同步 API 阻塞风险**：`getAllRecords` / `insertRecord` / `updateRecord` / `deleteRecord` / `destroyAllData` 使用同步 API，数据量大时可能阻塞 JS 线程。
8. **防胁迫自毁不可逆（旧数据）**：`destroyAllData()` 直接 DROP 表 + `rotateMasterKey()` 粉碎旧密钥，旧数据永久不可恢复。此为功能设计意图。自毁后 App 仍可用（新 key 可正常写日记），不暴露异常。
9. **旧明文数据兼容**：升级前写入的明文 title/content 在解密时会失败，显示"数据已损坏"。测试前需清空 App 数据重新开始。
10. **空正文与损坏的区分**：空正文以明文空串存储，`decryptText('')` 返回空串；真实密文解密失败才返回"数据已损坏"。二者通过"是否为空密文"区分。
11. **加密库迁移暂缓**：crypto-js 的替代方案（expo-crypto 无 AES、react-native-quick-crypto 需原生模块破坏 Expo Go 兼容性）均需架构决策，当前保持 crypto-js，见路线图。
12. **单篇 PIN 为访问控制而非二次加密**：单篇日记独立密码仅做访问控制（SHA-256 哈希比对），正文仍由 master_key 加密。若 master_key 泄露，PIN 不提供额外加密强度。属当前设计选择。
13. **PIN 哈希无盐**：`hashPin()` 直接对 4 位 PIN 做 SHA-256，无加盐。4 位数字空间小，若数据库被物理获取可离线暴力破解。属当前实现选择，未来可加盐 + 迭代（如 PBKDF2）。
14. **会话级缓存为内存态**：`verifiedPinIds` 存于 React state，杀进程即失效，符合"会话级"设计意图，但无法跨进程持久。

## 10. 验证状态（当前真实记录）

- `npm install`：成功
- `npx tsc --noEmit`：退出码 0，无类型错误
- `npx expo-doctor`：17/17 检查通过
- `npx expo export --platform android`：Metro 编译成功（586 modules，含 crypto-js）
- `.test/run-tests.js`：28/28 断言通过（覆盖三处缺陷修复：自毁后写日记不抛错、双码相同时拒绝保存、空串解密返回空串）

## 11. 运行方式

```bash
npm start          # 启动 Expo Dev Server
npm run android    # 启动 Android
npm run ios        # 启动 iOS
```

## 12. 路线图（规划，非当前实现）

> 以下为规划方向，**尚未落地**，不得视为已实现功能。

- 迁移到更安全的加密库（替代 crypto-js）：候选方案均有重大约束（expo-crypto 无 AES；react-native-quick-crypto 需原生模块，破坏 Expo Go 兼容性），需架构决策后实施。
