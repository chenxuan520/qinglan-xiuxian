import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SAFE_AREA_LAUNCH_RETRIES,
  SAFE_AREA_LAUNCH_TIMEOUT_MS,
  safeAreaBrowser,
  type SafeAreaBrowserHandle,
} from '../../../scripts/ui/ui-safe-area.ts';

function fakeHandle(): SafeAreaBrowserHandle {
  return {
    call: async () => '',
    close: async () => {},
    inset: async () => {},
  };
}

async function withChromePath<T>(path: string, run: () => Promise<T>): Promise<T> {
  const prev = process.env.CHROME_PATH;
  process.env.CHROME_PATH = path;
  try {
    return await run();
  } finally {
    if (prev === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = prev;
  }
}

test('独立 Chrome 启动默认配置为最多自动重试 3 次、冷启动超时 30 秒', () => {
  assert.equal(SAFE_AREA_LAUNCH_RETRIES, 3);
  assert.equal(SAFE_AREA_LAUNCH_TIMEOUT_MS, 30_000);
});

test('首次启动成功时不触发重试', async () => {
  let calls = 0;
  const retried: number[] = [];
  const handle = fakeHandle();
  const result = await safeAreaBrowser('/tmp/unused', {
    retryDelayMs: 0,
    launch: async () => {
      calls++;
      return handle;
    },
    onRetry: (attempt) => retried.push(attempt),
  });
  assert.equal(result, handle);
  assert.equal(calls, 1);
  assert.deepEqual(retried, []);
});

test('启动连续偶发失败 3 次后在第 4 次自动重试成功', async () => {
  let calls = 0;
  const retried: number[] = [];
  const handle = fakeHandle();
  const result = await safeAreaBrowser('/tmp/unused', {
    retryDelayMs: 0,
    launch: async () => {
      calls++;
      if (calls <= 3) throw new Error(`独立Chrome未能启动（attempt=${calls}）`);
      return handle;
    },
    onRetry: (attempt) => retried.push(attempt),
  });
  assert.equal(result, handle);
  assert.equal(calls, 4);
  assert.deepEqual(retried, [1, 2, 3]);
});

test('连续 4 次启动均失败时抛出最后一次错误且不再继续重试', async () => {
  let calls = 0;
  const retried: number[] = [];
  await assert.rejects(
    safeAreaBrowser('/tmp/unused', {
      retryDelayMs: 0,
      launch: async () => {
        calls++;
        throw new Error(`独立Chrome未能启动（attempt=${calls}）`);
      },
      onRetry: (attempt) => retried.push(attempt),
    }),
    /attempt=4/,
  );
  assert.equal(calls, 4);
  assert.deepEqual(retried, [1, 2, 3]);
});

test('找不到 Chrome 可执行路径时直接报错，不做无效重试', async () => {
  const retried: number[] = [];
  await withChromePath('/nonexistent/qinglan-chrome-binary', async () => {
    await assert.rejects(
      safeAreaBrowser('/tmp/unused', {
        retryDelayMs: 0,
        onRetry: (attempt) => retried.push(attempt),
      }),
      /未找到 Chrome/,
    );
  });
  assert.deepEqual(retried, []);
});

test('真实子进程输出超长 stderr 后非零退出：默认重试 3 次、截断末尾诊断并清理临时目录', async () => {
  const work = await mkdtemp(join(tmpdir(), 'qinglan-safe-test-'));
  const script = join(work, 'fake-chrome-exit.sh');
  const logFile = join(work, 'profiles.log');
  await writeFile(
    script,
    `#!/usr/bin/env bash
for arg in "$@"; do
  case "$arg" in
    --user-data-dir=*) printf '%s\\n' "\${arg#--user-data-dir=}" >> ${JSON.stringify(logFile)} ;;
  esac
done
printf 'HEAD_MARKER' >&2
printf 'x%.0s' {1..4500} >&2
printf 'TAIL_MARKER\\n' >&2
exit 1
`,
  );
  await chmod(script, 0o755);
  const retried: number[] = [];
  try {
    let caught: Error | undefined;
    await withChromePath(script, async () => {
      try {
        await safeAreaBrowser(work, {
          retryDelayMs: 0,
          timeoutMs: 2_000,
          onRetry: (attempt) => retried.push(attempt),
        });
      } catch (error) {
        caught = error as Error;
      }
    });
    assert.ok(caught, '应抛出启动失败错误');
    assert.match(caught.message, /独立Chrome未能启动（exit=1）：/);
    assert.ok(caught.message.includes('TAIL_MARKER'), '应完整捕获退出前末尾 stderr');
    assert.ok(!caught.message.includes('HEAD_MARKER'), '超长 stderr 应截断保留末尾 4000 字符');
    const detail = caught.message.split('）：')[1] ?? '';
    assert.ok(detail.length <= 4_000, `stderr 诊断长度超出上限：${detail.length}`);
    assert.deepEqual(retried, [1, 2, 3]);
    const profiles = (await readFile(logFile, 'utf8')).trim().split('\n');
    assert.equal(profiles.length, 4);
    for (const dir of profiles) {
      assert.equal(existsSync(dir), false, `失败重试后应清理临时目录：${dir}`);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('真实子进程卡死超时时终止子进程、清理临时目录并报告 timeout', async () => {
  const work = await mkdtemp(join(tmpdir(), 'qinglan-safe-timeout-'));
  const script = join(work, 'fake-chrome-hang.sh');
  const logFile = join(work, 'runs.log');
  await writeFile(
    script,
    `#!/usr/bin/env bash
dir=""
for arg in "$@"; do
  case "$arg" in
    --user-data-dir=*) dir="\${arg#--user-data-dir=}" ;;
  esac
done
printf '%s %s\\n' "$$" "$dir" >> ${JSON.stringify(logFile)}
exec sleep 30
`,
  );
  await chmod(script, 0o755);
  const retried: number[] = [];
  try {
    await withChromePath(script, async () => {
      await assert.rejects(
        safeAreaBrowser(work, {
          retries: 1,
          retryDelayMs: 0,
          timeoutMs: 200,
          onRetry: (attempt) => retried.push(attempt),
        }),
        /独立Chrome未能启动（timeout=200ms）/,
      );
    });
    assert.deepEqual(retried, [1]);
    const lines = (await readFile(logFile, 'utf8')).trim().split('\n');
    assert.equal(lines.length, 2);
    for (const line of lines) {
      const [pidText, dir] = line.split(' ');
      const pid = Number(pidText);
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, `超时子进程 ${pid} 应已终止`);
      assert.equal(existsSync(dir), false, `超时后应清理临时目录：${dir}`);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
