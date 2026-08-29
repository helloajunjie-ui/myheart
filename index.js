/**
 * 自定义入口：在任何 RN 模块加载前 polyfill window。
 *
 * 根因：React Native 0.74 dev 模式的 DevTools 集成代码
 * （Libraries/Renderer/）在模块顶层直接访问
 * `window.__REACT_DEVTOOLS_GLOBAL_HOOK__`，Hermes 引擎下无
 * window 对象，抛 ReferenceError: Property 'window' doesn't exist，
 * 导致 App 启动红屏。
 *
 * 此处先 polyfill，再加载 Expo 标准入口。RN 社区标准做法。
 */
if (typeof globalThis !== 'undefined' && typeof globalThis.window === 'undefined') {
  globalThis.window = globalThis;
}

require('expo/AppEntry');
