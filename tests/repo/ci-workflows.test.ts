import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { matchesGlob } from 'node:path';

const workflows = new URL('../../.github/workflows/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, workflows), 'utf8');
const testCommands =
  /npm (?:test|run (?:ui:check|format:check|balance(?::[\w:]+)?|perf:sim|check:npc-ai))\b/;

test('部署和Release只构建发布，不运行或等待测试，产物硬上限仍检查', () => {
  for (const name of ['pages.yml', 'release.yml']) {
    const source = read(name);
    assert.doesNotMatch(source, testCommands, name);
    assert.doesNotMatch(
      source,
      /^\s*(?:needs|workflow_run):|gh (?:run watch|api.*check-runs)/m,
      name,
    );
    assert.match(source, /npm run build\b/, name);
    assert.match(source, /scripts\/build\/size-check\.ts --dir /, name);
  }
});

test('单测只在独立门禁运行，保留PR和分支/版本标签触发及独立浏览器回归', () => {
  const unitWorkflows = readdirSync(workflows).filter((name) => /npm test\b/.test(read(name)));
  assert.deepEqual(unitWorkflows, ['checks.yml']);
  const source = read('checks.yml');
  assert.match(source, /pull_request:/);
  assert.match(source, /branches: \['\*\*'\]/);
  assert.match(source, /tags: \['v\*'\]/);
  assert.match(source, /contents: read/);
  assert.doesNotMatch(source, /(?:contents|pages|id-token): write|secrets\./);
  assert.doesNotMatch(source, /^\s*needs:/m);
  for (const job of ['unit', 'static', 'interface'])
    assert.match(source, new RegExp(`^  ${job}:`, 'm'));
  for (const command of [
    'npm test',
    'npm run format:check',
    'npm run check:npc-ai',
    'npm run ui:check',
  ])
    assert.ok(source.includes(command), command);
  assert.match(source, /npm ci --prefix scripts\/ui\/browser-tools/);
  assert.match(source, /name: ui-regression/);
  assert.match(source, /if: always\(\)/);
});

test('Pages保留六类报告并从独立性能artifact恢复，二进制与平衡门禁未遗漏', () => {
  const source = read('pages.yml');
  assert.doesNotMatch(source, /MONITOR_LOCAL_CHECKS/);
  for (const script of [
    'balance/restore-balance-report',
    'perf/restore-monitor-performance',
    'weapon-benchmark/restore-weapon-report',
    'perf/restore-autoplay-report',
    'macro-benchmark/restore-macro-report',
    'observer/restore-observer-report',
  ])
    assert.ok(source.includes(`scripts/${script}.ts`), script);
  assert.match(read('binaries.yml'), /scripts\/assets\/check-binaries\.ts/);
  for (const command of ['balance:ci', 'perf:sim', 'size:check'])
    assert.ok(read('balance.yml').includes(`npm run ${command}`), command);
  assert.match(read('balance.yml'), /uses: \.\/\.github\/workflows\/balance-full\.yml/);
  assert.match(read('balance-full.yml'), /workflow_call:/);
  assert.match(read('balance-full.yml'), /npm run balance:gate:full/);
});

test('所有Pages日报发布保留公开巡检结果，sparse工具同时包含纯协议', () => {
  for (const name of [
    'pages',
    'balance',
    'weapon-benchmark',
    'autoplay-balance',
    'macro-benchmark',
    'balance-import',
  ]) {
    const source = read(`${name}.yml`);
    assert.match(source, /scripts\/macro-benchmark\/restore-macro-report\.ts/);
    assert.match(source, /scripts\/observer\/restore-observer-report\.ts/);
    assert.ok(
      source.indexOf('scripts/observer/restore-observer-report.ts') <
        source.indexOf('actions/upload-pages-artifact@'),
    );
    if (name !== 'pages')
      assert.match(source, /ref: \$\{\{ steps\.game\.outputs\.sha \}\}\n\s+fetch-depth: 0/);
    if (source.includes('sparse-checkout:')) {
      assert.match(source, /src\/services\/observer-report\.ts/);
      assert.match(source, /src\/services\/macro-report\.ts/);
    }
  }
  const source = read('observer-report.yml');
  assert.match(
    source,
    /workflow_run:[\s\S]*workflows: \['Runtime observer'\][\s\S]*types: \[completed\]/,
  );
  assert.match(source, /head_repository.full_name == github.repository/);
  assert.match(source, /repository.full_name == github.repository/);
  assert.match(source, /conclusion != 'cancelled'/);
  assert.doesNotMatch(source, /conclusion == 'success'|workflow_run.head_sha|secrets\./);
  // Pages 部署允许原地重试；两次 continue-on-error 只用于前两次尝试，最终失败仍让 job 失败。
  assert.equal(source.match(/continue-on-error: true/g)?.length, 2);
  assert.match(source, /group: pages\s+cancel-in-progress: false/);
  assert.match(source, /--workflow pages.yml --branch master --status success/);
  assert.match(source, /ref: \$\{\{ steps\.game\.outputs\.sha \}\}\n\s+fetch-depth: 0/);
  assert.ok(source.indexOf('npm run build --') < source.indexOf('path: artifacts/report-tools'));
  // 平衡报告刷新按模块所在仓库校验dist路径，须使用已部署游戏工作树中的工具。
  assert.match(
    source,
    /run: node --experimental-strip-types scripts\/balance\/restore-balance-report\.ts/,
  );
  assert.doesNotMatch(
    source,
    /artifacts\/report-tools\/scripts\/balance\/restore-balance-report\.ts/,
  );
  for (const script of [
    'perf/restore-monitor-performance',
    'weapon-benchmark/restore-weapon-report',
    'perf/restore-autoplay-report',
    'macro-benchmark/restore-macro-report',
    'observer/restore-observer-report',
  ])
    assert.ok(source.includes(`artifacts/report-tools/scripts/${script}.ts`));
  assert.doesNotMatch(source, testCommands);
});

test('tag只打单机包，官网仍正常联网构建，独立门禁检查单机产物', () => {
  assert.match(read('release.yml'), /npm run build:standalone -- --outDir artifacts\/release\//);
  assert.doesNotMatch(read('pages.yml'), /build:standalone|--mode standalone/);
  const checks = read('checks.yml');
  assert.match(checks, /^  standalone:/m);
  assert.match(checks, /npm run build:standalone/);
  assert.match(checks, /scripts\/build\/standalone-check\.ts/);
});

const workerWorkflows = ['npc-ai', 'house-ads', 'leaderboard'];
function workerTriggered(worker: string, path: string) {
  const push = read(`${worker}.yml`).split('  workflow_dispatch:')[0];
  const paths = [...push.matchAll(/^ {6}-\s+(['"]?)(.+?)\1\s*$/gm)].map((m) => m[2]);
  assert.ok(paths.length > 0, `${worker} 必须按相关路径触发`);
  return paths.some((pattern) => matchesGlob(path, pattern));
}

test('三个Worker响应自己的代码、共享src与发布依赖，保留手动发布入口', () => {
  for (const worker of workerWorkflows) {
    const source = read(`${worker}.yml`);
    assert.match(source, /branches: \[master\]/);
    assert.match(source, /^  workflow_dispatch:/m);
    assert.doesNotMatch(source, /pull_request:|workflow_run:|^\s*needs:/m);
    for (const path of [
      `workers/${worker}/index.ts`,
      `workers/${worker}/wrangler.jsonc`,
      'src/core/data.ts',
      'src/core/setting.ts',
      'src/ads/house-ad-contract.ts',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      `.github/workflows/${worker}.yml`,
    ])
      assert.ok(workerTriggered(worker, path), `${worker} 漏掉 ${path}`);
  }
});

test('广告登录页更新也部署引用它的排行榜，不因文档或素材发布Worker', () => {
  assert.ok(workerTriggered('house-ads', 'workers/house-ads/admin.ts'));
  assert.ok(workerTriggered('leaderboard', 'workers/house-ads/admin.ts'));
  assert.equal(workerTriggered('npc-ai', 'workers/house-ads/admin.ts'), false);
  assert.equal(workerTriggered('leaderboard', 'workers/house-ads/index.ts'), false);
  for (const worker of workerWorkflows)
    for (const path of ['docs/development.md', 'README.md', 'public/assets/terrain.webp'])
      assert.equal(workerTriggered(worker, path), false, `${worker} 不应因 ${path} 发布`);
});

test('Worker部署沿用既有凭据与keep-vars，缺配置明确失败，不自动改库', () => {
  const scripts = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ).scripts;
  for (const worker of workerWorkflows) {
    const source = read(`${worker}.yml`);
    assert.ok(source.includes(`run: npm run deploy:${worker}`));
    assert.match(source, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
    assert.match(source, /if: env\.CLOUDFLARE_API_TOKEN == ''[\s\S]*?exit 1/);
    assert.match(source, /cancel-in-progress: false/);
    assert.match(source, /contents: read/);
    assert.doesNotMatch(
      source,
      /(?:contents|actions|pages|id-token): write|continue-on-error|wrangler login|secret (?:put|bulk)|migrations apply/,
    );
    assert.ok(
      scripts[`deploy:${worker}`].includes(`--config workers/${worker}/wrangler.jsonc --keep-vars`),
    );
  }
});

test('广告 Worker 不再绑定 ads.txt 路由', () => {
  const source = readFileSync(
    new URL('../../workers/house-ads/wrangler.jsonc', import.meta.url),
    'utf8',
  );
  assert.ok(!source.includes('ads.txt'));
});

test('所有 Pages 发布链的部署步骤在瞬时失败时自动重试两次', () => {
  for (const name of [
    'autoplay-balance.yml',
    'balance-import.yml',
    'balance.yml',
    'macro-benchmark.yml',
    'observer-report.yml',
    'pages.yml',
    'weapon-benchmark.yml',
  ]) {
    const source = read(name);
    assert.match(
      source,
      /- name: Wait for Pages artifact visibility\n\s+env:\n\s+GH_TOKEN: \$\{\{ github\.token \}\}\n\s+run: \|/,
      name,
    );
    assert.ok(
      source.indexOf('name: Wait for Pages artifact visibility\n') <
        source.indexOf('id: deployment'),
      name,
    );
    assert.match(
      source,
      /actions\/runs\/\$\{\{ github\.run_id \}\}\/artifacts\?name=github-pages/,
      name,
    );
    assert.match(source, /seq 1 24/, name);
    assert.ok(
      source.indexOf('upload-pages-artifact@') <
        source.indexOf('name: Wait for Pages artifact visibility\n'),
      name,
    );
    assert.match(source, /not visible after 120 seconds[\s\S]*exit 1/, name);
    assert.match(source, /sleep 5/, name);
    assert.match(
      source,
      /- name: Deploy\n\s+id: deployment\n\s+continue-on-error: true\n\s+uses: actions\/deploy-pages@[0-9a-f]{40}/,
      name,
    );
    assert.match(
      source,
      /- name: Wait before retrying deploy\n\s+if: steps\.deployment\.outcome == 'failure'\n\s+run: sleep 15/,
      name,
    );
    assert.match(
      source,
      /id: deployment-retry\n\s+if: steps\.deployment\.outcome == 'failure'\n\s+continue-on-error: true\n\s+uses: actions\/deploy-pages@[0-9a-f]{40}/,
      name,
    );
    assert.match(
      source,
      /- name: Wait before retrying deploy again\n\s+if: steps\.deployment-retry\.outcome == 'failure'\n\s+run: sleep 30/,
      name,
    );
    assert.match(
      source,
      /id: deployment-retry-2\n\s+if: steps\.deployment-retry\.outcome == 'failure'\n\s+uses: actions\/deploy-pages@[0-9a-f]{40}/,
      name,
    );
    assert.ok(
      source.indexOf('name: Wait before retrying deploy\n') <
        source.indexOf('id: deployment-retry'),
      name,
    );
    assert.ok(
      source.indexOf('name: Wait before retrying deploy again\n') <
        source.indexOf('id: deployment-retry-2'),
      name,
    );
    assert.match(
      source,
      /url: \$\{\{ steps\.deployment\.outputs\.page_url \|\| steps\.deployment-retry\.outputs\.page_url \|\| steps\.deployment-retry-2\.outputs\.page_url \}\}/,
      name,
    );
  }
});
