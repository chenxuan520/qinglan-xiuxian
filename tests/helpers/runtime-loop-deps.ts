// 把测试里模拟的 main.ts 模块级变量适配成 runtime-loop 的 deps。
// 只用于源码切片测试：getter 读 context 的实时值，setter 写回 context。
const stable = new Set([
  'save',
  'keys',
  'renderer',
  'frameRate',
  'guideSource',
  'chronicleSource',
  'marketEventSource',
  'letterReminder',
  'toastElement',
  'ui',
  'modal',
]);

export function loopDeps(context: Record<string, unknown>) {
  return new Proxy(
    {},
    {
      get(_target, key: string) {
        if (stable.has(key)) return context[key];
        if (key.length > 3 && key.startsWith('set') && key[3] === key[3].toUpperCase()) {
          const name = key[3].toLowerCase() + key.slice(4);
          return (value: unknown) => {
            context[name] = value;
          };
        }
        return (...args: unknown[]) => {
          const value = context[key];
          if (typeof value === 'function') return (value as (...a: unknown[]) => unknown)(...args);
          return value;
        };
      },
    },
  );
}
