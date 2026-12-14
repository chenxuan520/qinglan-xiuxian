import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import config from '../../../vite.config.ts';
import { STRONG_AI_ENABLED } from '../../../src/core/build-mode.ts';

test('Node 源码测试默认关闭超强策略', () => {
  assert.equal(STRONG_AI_ENABLED, false);
});

test('编译期仅 VITE_STRONG_AI=1 开启，单机始终关闭', () => {
  const previous = process.env.VITE_STRONG_AI;
  try {
    for (const value of [undefined, '', '0', 'true', '1']) {
      if (value === undefined) delete process.env.VITE_STRONG_AI;
      else process.env.VITE_STRONG_AI = value;
      for (const mode of ['production', 'development', 'standalone']) {
        const result = config({ mode, command: 'build' });
        assert.equal(result.define?.__QINGLAN_STRONG_AI__, mode !== 'standalone' && value === '1');
      }
    }
  } finally {
    if (previous === undefined) delete process.env.VITE_STRONG_AI;
    else process.env.VITE_STRONG_AI = previous;
  }
});

test('Cloudflare 构建显式启用，并在视频恢复后、上传前恢复权重', () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
  );
  assert.match(scripts['build:cloudflare'], /VITE_STRONG_AI=1 npm run build/);
  assert.doesNotMatch(scripts.build, /VITE_STRONG_AI/);
  assert.doesNotMatch(scripts['build:standalone'], /VITE_STRONG_AI/);
  assert.match(
    scripts['deploy:cloudflare'],
    /restore-promo-video\.ts && node --experimental-strip-types scripts\/assets\/restore-ai-weights\.ts && wrangler pages deploy/,
  );
  const workflows = readFileSync('.github/workflows/cloudflare.yml', 'utf8');
  assert.match(workflows, /QINGLAN_AI_WEIGHTS_URL/);
  assert.match(workflows, /QINGLAN_MACRO_AI_WEIGHTS_URL/);
  assert.match(scripts['build:edgeone'], /VITE_STRONG_AI=1 npm run build/);
  assert.match(scripts['deploy:edgeone'], /restore-promo-video\.ts artifacts\/edgeone\/public/);
  assert.match(scripts['deploy:edgeone'], /edgeone makers deploy \.\/public -n qinglan-xiuxian/);
  const eoWorkflow = readFileSync('.github/workflows/edgeone.yml', 'utf8');
  assert.match(eoWorkflow, /EDGEONE_PAGES_API_TOKEN/);
  assert.match(eoWorkflow, /QINGLAN_AI_WEIGHTS_URL/);
  assert.match(eoWorkflow, /QINGLAN_MACRO_AI_WEIGHTS_URL/);
  assert.match(eoWorkflow, /npm run deploy:edgeone/);
});
