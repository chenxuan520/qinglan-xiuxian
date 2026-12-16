import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  binaryBreaches,
  commitBinaryBreaches,
  isBinary,
  PUBLIC_FONT_CSS,
  EXPLICITLY_APPROVED_ART,
} from '../../../scripts/assets/check-binaries.ts';

const original = Buffer.from([0, 1, 2]);
const approval = (data: Buffer) => ({
  bytes: data.length,
  sha256: createHash('sha256').update(data).digest('hex'),
});

test('逐提交检查可读超过1MiB的文本，末尾的未授权二进制字节仍拒绝', () => {
  const r = repository();
  try {
    r.write('large.md', '记录'.repeat(200_000));
    r.commit();
    assert.deepEqual(r.check(), []);
    const hidden = Buffer.from('a'.repeat(1_200_000));
    hidden[hidden.length - 1] = 0;
    r.write('hidden.md', hidden);
    r.commit();
    assert.ok(r.check().some((message) => message.includes('禁止新增二进制文件：hidden.md')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

function repository(withLegacyCommit = false) {
  const cwd = mkdtempSync(join(tmpdir(), 'qinglan-binary-gate-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
      .toString()
      .trim();
  git('init');
  git('config', 'user.name', 'gate-test');
  git('config', 'user.email', 'gate-test@example.invalid');
  const write = (path: string, data: string | Buffer) => writeFileSync(join(cwd, path), data);
  const commit = () => {
    git('add', '.');
    git('commit', '-m', 'test change');
    return git('rev-parse', 'HEAD');
  };
  let legacy = '';
  if (withLegacyCommit) {
    write('legacy.md', '门禁建立前的既有历史');
    legacy = commit();
  }
  mkdirSync(join(cwd, 'scripts/assets'), { recursive: true });
  const approved = { 'approved.bin': approval(original) };
  write('approved.bin', original);
  write('scripts/assets/approved-binaries.json', JSON.stringify(approved));
  write('scripts/assets/approved-art.json', JSON.stringify(EXPLICITLY_APPROVED_ART));
  const before = commit();
  const check = (eventName = 'push', missingBase = false) => {
    const after = git('rev-parse', 'HEAD'),
      base = missingBase ? '1'.repeat(40) : before;
    return commitBinaryBreaches(
      cwd,
      approved,
      eventName,
      eventName === 'pull_request'
        ? { pull_request: { base: { sha: base }, head: { sha: after } } }
        : { before: base, after },
    );
  };
  return { cwd, git, approved, write, commit, check, legacy };
}

test('中文源代码可提交；NUL、非UTF8、ASCII PDF和伪装成文本的素材扩展被识别', () => {
  assert.equal(isBinary(Buffer.from('中文界面与 TypeScript 源代码\n')), false);
  assert.equal(isBinary(Buffer.from([0, 1, 2])), true);
  assert.equal(isBinary(Buffer.from([255, 255])), true);
  assert.equal(isBinary(Buffer.from('%PDF-1.4\n%%EOF')), true);
  assert.equal(isBinary(Buffer.from('ascii'), 'asset.woff2'), true);
  assert.equal(isBinary(Buffer.from('ascii'), 'archive.zip'), true);
});

test('文件树检查拒绝新增素材和替换素材，不把删除视为新增', () => {
  const files = [
    { path: 'approved.bin', data: original },
    { path: 'new-picture.webp', data: original },
  ];
  const approved = { ['approved.bin']: approval(original) };
  assert.ok(
    binaryBreaches(files, approved).some(
      (x) => x.includes('禁止新增') && x.includes('new-picture'),
    ),
  );
  assert.ok(
    binaryBreaches([{ path: 'approved.bin', data: Buffer.from([0, 9, 8]) }], approved).some((x) =>
      x.includes('被替换'),
    ),
  );
  assert.deepEqual(binaryBreaches([{ path: 'approved.bin', data: original }], approved), []);
});

test('禁止本地字体和未经批准的加载，批准公共源及系统回退正常通过', () => {
  for (const [path, text] of [
    ['public/extra.woff2', 'ascii'],
    ['src/styles/style.css', '@font-face{font-family:test;src:url(extra.woff2)}'],
    ['src/styles/style.css', '@import url("https://cdn.example.invalid/theme.css");'],
    ['src/example.ts', 'new FontFace("test", "url(https://cdn.example.invalid/font.woff2)");'],
    ['src/example.ts', 'document.fonts.add(font);'],
    ['index.html', '<link href="https://fonts.googleapis.com/css2?family=Test">'],
    ['index.html', '<link href="https://cdn.example.invalid/theme.css" rel="stylesheet">'],
    ['index.html', `<link href="${PUBLIC_FONT_CSS}&text=other" rel="stylesheet">`],
    ['index.html', '<link rel="preload" as="font" href="https://cdn.example.invalid/font">'],
    ['public/extra.CSS', '@font-face{font-family:test;src:url(extra.woff2)}'],
    ['public/extra.HTML', '<link rel="stylesheet" href="https://cdn.example.invalid/theme.css">'],
    ['src/extra.TS', 'new FontFace("test", "url(extra.woff2)");'],
  ])
    assert.ok(binaryBreaches([{ path, data: Buffer.from(text) }], {}).length > 0, path);
  assert.deepEqual(
    binaryBreaches(
      [
        {
          path: 'index.html',
          data: Buffer.from(
            `<link rel="stylesheet" href="${PUBLIC_FONT_CSS}" media="print" onload="this.media='all'" onerror="this.remove()">`,
          ),
        },
      ],
      {},
    ),
    [],
  );
  assert.deepEqual(
    binaryBreaches(
      [
        { path: 'src/styles/style.css', data: Buffer.from(':root{font-family:serif}') },
        { path: 'src/example.ts', data: Buffer.from('await document.fonts.ready;') },
      ],
      {},
    ),
    [],
  );
});

test('二进制加入后在后续提交删除，push与PR仍失败', () => {
  const r = repository();
  try {
    r.write('new.bin', original);
    r.commit();
    rmSync(join(r.cwd, 'new.bin'));
    r.commit();
    for (const event of ['push', 'pull_request'])
      assert.ok(r.check(event).some((x) => x.includes('new.bin')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('既有素材中间被替换后恢复，仍报告违规提交', () => {
  const r = repository();
  try {
    r.write('approved.bin', Buffer.from([0, 9, 8]));
    r.commit();
    r.write('approved.bin', original);
    r.commit();
    assert.ok(r.check().some((x) => x.includes('替换了已批准')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('旧基点侧支加入再删除二进制，合并后 push、PR 和未知基点仍拒绝', () => {
  const r = repository(true);
  try {
    const main = r.git('rev-parse', '--abbrev-ref', 'HEAD');
    r.git('checkout', '-b', 'old-base', r.legacy);
    r.write('temporary.bin', original);
    r.commit();
    rmSync(join(r.cwd, 'temporary.bin'));
    r.commit();
    r.git('checkout', main);
    r.git('merge', '--no-ff', 'old-base', '-m', 'merge side branch');
    for (const event of ['push', 'pull_request']) {
      assert.ok(r.check(event).some((x) => x.includes('temporary.bin')));
      assert.ok(r.check(event, true).some((x) => x.includes('temporary.bin')));
    }
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('旧基点纯文本侧支合并通过，不将未继承基线误报为删除', () => {
  const r = repository(true);
  try {
    const main = r.git('rev-parse', '--abbrev-ref', 'HEAD');
    r.git('checkout', '-b', 'old-base', r.legacy);
    r.write('note.md', '只添加文本。');
    r.commit();
    r.git('checkout', main);
    r.git('merge', '--no-ff', 'old-base', '-m', 'merge text side branch');
    assert.deepEqual(r.check(), []);
    assert.deepEqual(r.check('pull_request'), []);
    assert.deepEqual(r.check('push', true), []);
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('旧基点侧支写入损坏基线后删除，合并也不能绕过', () => {
  const r = repository(true);
  try {
    const main = r.git('rev-parse', '--abbrev-ref', 'HEAD');
    r.git('checkout', '-b', 'old-base', r.legacy);
    mkdirSync(join(r.cwd, 'scripts/assets'), { recursive: true });
    r.write('scripts/assets/approved-binaries.json', 'not-json');
    r.commit();
    rmSync(join(r.cwd, 'scripts'), { recursive: true });
    r.commit();
    r.git('checkout', main);
    r.git('merge', '--no-ff', 'old-base', '-m', 'merge side branch');
    assert.ok(r.check().some((x) => x.includes('删除或损坏')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('修改白名单加入素材不会放行；当前白名单也必须与首次批准一致', () => {
  const r = repository();
  try {
    const extended = { ...r.approved, 'new.bin': approval(original) };
    r.write('scripts/assets/approved-binaries.json', JSON.stringify(extended));
    r.write('new.bin', original);
    const after = r.commit();
    const breaches = commitBinaryBreaches(r.cwd, extended, 'push', { after });
    assert.ok(breaches.some((x) => x.includes('禁止修改')));
    assert.ok(breaches.some((x) => x.includes('new.bin')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('删除白名单时加入二进制、随后都恢复也无法绕过', () => {
  const r = repository();
  try {
    rmSync(join(r.cwd, 'scripts/assets/approved-binaries.json'));
    r.write('new.bin', original);
    r.commit();
    r.write('scripts/assets/approved-binaries.json', JSON.stringify(r.approved));
    rmSync(join(r.cwd, 'new.bin'));
    r.commit();
    const breaches = r.check();
    assert.ok(breaches.some((x) => x.includes('删除或损坏')));
    assert.ok(breaches.some((x) => x.includes('new.bin')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('未知比较范围仍扫描已启用门禁的所有提交，不能把强推当作豁免', () => {
  const r = repository();
  try {
    r.write('report.pdf', '%PDF-1.4\n%%EOF');
    r.commit();
    rmSync(join(r.cwd, 'report.pdf'));
    r.commit();
    assert.ok(r.check('push', true).some((x) => x.includes('report.pdf')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('普通文本修改、批准素材原样恢复和删除素材均允许', () => {
  const r = repository();
  try {
    r.write('note.md', '只修改中文说明。');
    r.commit();
    rmSync(join(r.cwd, 'approved.bin'));
    r.commit();
    r.write('approved.bin', original);
    r.commit();
    assert.deepEqual(r.check(), []);
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('仅用户明确批准的奇物图集可新增，错路径、大小或任何字节变化仍拒绝', () => {
  const path = 'public/assets/curios.webp',
    data = readFileSync(new URL('../../../public/assets/curios.webp', import.meta.url));
  assert.deepEqual(binaryBreaches([{ path, data }], {}), []);
  assert.ok(binaryBreaches([{ path: 'public/assets/other.webp', data }], {}).length);
  const damaged = Buffer.from(data);
  damaged[damaged.length - 1] ^= 1;
  assert.ok(binaryBreaches([{ path, data: damaged }], {}).some((b) => b.includes('被替换')));
  assert.ok(binaryBreaches([{ path, data: data.subarray(0, data.length - 1) }], {}).length);
  const r = repository();
  try {
    mkdirSync(join(r.cwd, 'public/assets'), { recursive: true });
    r.write(path, data);
    r.commit();
    assert.deepEqual(r.check(), []);
    r.write(path, damaged);
    r.commit();
    assert.ok(r.check().some((b) => b.includes('替换')));
  } finally {
    rmSync(r.cwd, { recursive: true, force: true });
  }
});

test('2026-10-27 批准的山门图标可替换基线旧版，旧版仍有效，其余基线素材和错字节仍拒绝', () => {
  const path = 'public/icons/icon-512.png',
    data = readFileSync(new URL('../../../public/icons/icon-512.png', import.meta.url));
  const legacy = Buffer.from('legacy-sword-icon');
  const baseline = { [path]: approval(legacy), 'public/assets/other.webp': approval(original) };
  // 基线旧版与明确批准的新版都可通过，历史提交与当前文件树均不误报。
  assert.deepEqual(binaryBreaches([{ path, data }], baseline), []);
  assert.deepEqual(binaryBreaches([{ path, data: legacy }], baseline), []);
  const damaged = Buffer.from(data);
  damaged[damaged.length - 1] ^= 1;
  assert.ok(binaryBreaches([{ path, data: damaged }], baseline).some((b) => b.includes('被替换')));
  // 批准只针对这四个路径：同样内容放到其他基线路径仍视为替换。
  assert.ok(
    binaryBreaches([{ path: 'public/assets/other.webp', data }], baseline).some((b) =>
      b.includes('被替换'),
    ),
  );
  assert.ok(binaryBreaches([{ path: 'public/icons/icon-1024.png', data }], {}).length);
});

for (const attack of ['manifest', 'inline']) {
  test(`同提交新增素材并扩大${attack}白名单仍被CLI及逐提交门禁拒绝`, () => {
    const r = repository();
    try {
      const checker = readFileSync(
        new URL('../../../scripts/assets/check-binaries.ts', import.meta.url),
        'utf8',
      );
      r.write('scripts/assets/check-binaries.ts', checker);
      const before = r.commit();
      const path = 'unapproved.webp';
      r.write(path, original);
      if (attack === 'manifest')
        r.write(
          'scripts/assets/approved-art.json',
          JSON.stringify({ ...EXPLICITLY_APPROVED_ART, [path]: approval(original) }),
        );
      else
        r.write(
          'scripts/assets/check-binaries.ts',
          checker.replace(
            '// 一个路径可匹配',
            `EXPLICITLY_APPROVED_ART[${JSON.stringify(path)}] = ${JSON.stringify(approval(original))};\n// 一个路径可匹配`,
          ),
        );
      const after = r.commit();
      if (attack === 'manifest') assert.ok(r.check().some((s) => s.includes('补充素材授权基线')));
      r.write('event.json', JSON.stringify({ before, after }));
      let output = '';
      try {
        execFileSync(process.execPath, ['scripts/assets/check-binaries.ts'], {
          cwd: r.cwd,
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: 'push',
            GITHUB_EVENT_PATH: join(r.cwd, 'event.json'),
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        assert.fail('expanded allowlist must fail');
      } catch (error: any) {
        assert.equal(error.status, 1);
        output = String(error.stderr);
      }
      assert.match(output, /补充素材授权基线/);
      // 恢复最终文件仍不能掩盖中间提交改过授权基线。
      if (attack === 'manifest') {
        r.write('scripts/assets/approved-art.json', JSON.stringify(EXPLICITLY_APPROVED_ART));
        r.commit();
        assert.ok(r.check().some((s) => s.includes('补充素材授权基线')));
      }
    } finally {
      rmSync(r.cwd, { recursive: true, force: true });
    }
  });
}

test('场景音乐只放行定稿路径和内容，新增、改名或改动一个字节仍然拒绝', () => {
  for (const track of [
    'qinglan-mist',
    'moon-spring',
    'market-lights',
    'sword-tide',
    'abyss',
    'tribulation',
    'immortal-gate',
  ]) {
    const path = 'public/assets/audio/' + track + '.m4a';
    const data = readFileSync(new URL('../../../' + path, import.meta.url));
    assert.deepEqual(binaryBreaches([{ path, data }], {}), []);
    assert.ok(binaryBreaches([{ path: path + '.m4a', data }], {}).length);
    data[data.length - 1] ^= 1;
    assert.ok(binaryBreaches([{ path, data }], {}).length);
  }
});
