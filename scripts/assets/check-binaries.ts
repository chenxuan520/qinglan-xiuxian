import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PUBLIC_FONT_CSS =
  'https://fonts.loli.net/css2?family=Noto+Serif+SC:wght@200..900&display=swap';
export interface BinaryApproval {
  bytes: number;
  sha256: string;
}
export type ApprovedBinaries = Record<string, BinaryApproval>;
// 2026-10-19 用户明确批准的新增奇物九宫格（上限260,000字节）。
// 原始素材基线仍不可改；仅此路径、长度和散列获准，不允许扩展名或目录豁免。
// 2026-10-27 用户明确批准把四张 PWA 图标替换为与 favicon.svg 同源的山门图案
// （由 scripts/assets/generate-icons.py 生成）。基线中的旧版本仍然有效，历史提交照常通过；
// 只额外接受下列路径的这一版内容，其他已批准素材仍按原基线严格比对。
export const EXPLICITLY_APPROVED_ART: ApprovedBinaries = JSON.parse(
  readFileSync(new URL('./approved-art.json', import.meta.url), 'utf8'),
);
// 本次单独授权的七首场景音乐。只接受定稿的具体路径、长度和 SHA-256，历史原曲仍由原基线校验。
const SCENE_MUSIC: ApprovedBinaries = Object.freeze({
  'public/assets/audio/qinglan-mist.m4a': {
    bytes: 373507,
    sha256: '7c5f0d3d7dc28f74e897b1bc021a8b29c970739bbc27396400c88b9a7c39aeff',
  },
  'public/assets/audio/moon-spring.m4a': {
    bytes: 280141,
    sha256: '55c9f11a9b71be09c2f5075618d91949dd9c0cfa908d3f8b3cf810581783a7df',
  },
  'public/assets/audio/market-lights.m4a': {
    bytes: 248355,
    sha256: 'f3a3446aaaa1d75d85722ccbc8ba2e0dfbb5f5e6cbfe990280b1959721087561',
  },
  'public/assets/audio/sword-tide.m4a': {
    bytes: 149613,
    sha256: 'b70eefa4b6a92270365bab43626f47f41b9fe866d4a31d1a1181ca319d31d4d5',
  },
  'public/assets/audio/abyss.m4a': {
    bytes: 186974,
    sha256: 'a51a955c2468ee838d392938cb8e489822e60dce16a0ab6c69c10715acb638c4',
  },
  'public/assets/audio/tribulation.m4a': {
    bytes: 187164,
    sha256: '898f8ed040ee9437f87658544ed99431c95be08c4dc7488ca57887c62dc01a09',
  },
  'public/assets/audio/immortal-gate.m4a': {
    bytes: 373114,
    sha256: '98a1a847c88dd621fd146b818a45615ea87310170851562dc3e148832f85ddf5',
  },
});
// 一个路径可匹配原基线或明确批准中的任一版本；两者都没有记录时按新增二进制处理。
function approvalsFor(base: ApprovedBinaries, path: string, art = EXPLICITLY_APPROVED_ART) {
  return [base[path], art[path], SCENE_MUSIC[path]].filter(
    (item): item is BinaryApproval => item !== undefined,
  );
}
function matchesApproval(data: Uint8Array, approvals: BinaryApproval[]) {
  const hash = createHash('sha256').update(data).digest('hex');
  return approvals.some((item) => data.length === item.bytes && hash === item.sha256);
}
export interface RepositoryFile {
  path: string;
  data: Uint8Array;
}

export function isBinary(data: Uint8Array, path = '') {
  if (new TextDecoder().decode(data.subarray(0, 5)) === '%PDF-') return true;
  if (
    /\.(?:woff2?|ttf|otf|eot|ttc|png|jpe?g|webp|gif|avif|ico|bmp|pdf|mp3|wav|ogg|m4a|flac|mp4|webm|mov|zip|gz|br|7z|rar|tar|wasm|exe|dll|so|bin)$/i.test(
      path,
    )
  )
    return true;
  if (data.includes(0) || data.some((byte) => byte < 32 && ![9, 10, 13].includes(byte)))
    return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data);
    return false;
  } catch {
    return true;
  }
}

export function binaryBreaches(files: RepositoryFile[], approved: ApprovedBinaries) {
  const breaches: string[] = [];
  const present = new Set(files.map((file) => file.path));
  for (const { path, data } of files) {
    const approvals = approvalsFor(approved, path);
    if (!approvals.length && isBinary(data, path)) breaches.push(`禁止新增二进制文件：${path}`);
    if (approvals.length && !matchesApproval(data, approvals))
      breaches.push(`已批准二进制素材被替换：${path}`);
  }
  const fonts = [...present].filter((path) => /\.(woff2?|ttf|otf|eot|ttc)$/i.test(path));
  if (fonts.length) breaches.push(`禁止提交字体文件：${fonts.join('、')}`);
  for (const { path, data } of files.filter(
    (file) =>
      /\.(css|html)$/i.test(file.path) ||
      (file.path.startsWith('src/') && /\.[cm]?[jt]s$/i.test(file.path)),
  )) {
    const text = new TextDecoder()
      .decode(data)
      .replaceAll(`"${PUBLIC_FONT_CSS}"`, '""')
      .replaceAll(`'${PUBLIC_FONT_CSS}'`, "''");
    if (
      /@font-face\b/i.test(text) ||
      /fonts\.(?:googleapis|gstatic)\.com/i.test(text) ||
      /\bFontFace\s*\(|\bfonts\s*\.\s*add\s*\(/.test(text) ||
      (/\.css$/i.test(path) && /@import\b/i.test(text)) ||
      (/\.html$/i.test(path) &&
        (/<link\b(?=[^>]*\bas\s*=\s*['"]font['"])[^>]*>/i.test(text) ||
          /<link\b(?=[^>]*\brel\s*=\s*['"]stylesheet['"])(?=[^>]*\bhref\s*=\s*['"](?:https?:|\/\/))[^>]*>/i.test(
            text,
          ))) ||
      /https?:\/\/[^\s'"`]+\.(?:woff2?|ttf|otf|eot)(?:[?'"`\s]|$)/i.test(text)
    )
      breaches.push(`禁止新增本地或外部字体加载：${path}`);
  }
  return breaches;
}

interface CommitEvent {
  before?: string;
  after?: string;
  pull_request?: { base?: { sha?: string }; head?: { sha?: string } };
}

export function commitBinaryBreaches(
  cwd: string,
  approved: ApprovedBinaries,
  eventName: string,
  event: CommitEvent,
) {
  const git = (args: string[]) =>
    execFileSync('git', args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    });
  class ApprovalPathAmbiguity extends Error {}
  const historicalPaths = (path: string) => {
    const filename = path.split('/').at(-1)!;
    const present = git(['ls-tree', '-r', '--name-only', 'HEAD', '--', 'scripts'])
      .toString()
      .trim()
      .split('\n')
      .filter((name) => name.split('/').at(-1) === filename);
    if (present.length > 1) throw new Error(`授权清单路径不唯一：${filename}`);
    const paths = new Set([path, ...present]);
    {
      const history = git([
        'log',
        '--follow',
        '--format=',
        '--name-status',
        'HEAD',
        '--',
        present[0] ?? path,
      ])
        .toString()
        .split('\n');
      for (const line of history) {
        const [status, ...names] = line.split('\t');
        if (/^[A-Z]\d*$/.test(status)) for (const name of names) paths.add(name);
      }
    }
    return [...paths];
  };
  const showAt = (commit: string, paths: string[]) => {
    const present = git(['ls-tree', '-r', '--name-only', commit, '--', ...paths])
      .toString()
      .trim()
      .split('\n')
      .filter((name) => paths.includes(name));
    if (present.length > 1) throw new ApprovalPathAmbiguity(`授权清单路径不唯一：${commit}`);
    if (present.length === 0) throw new Error(`授权清单缺失：${commit}`);
    return git(['show', `${commit}:${present[0]}`]);
  };
  const policyPath = 'scripts/assets/approved-binaries.json';
  const policyPaths = historicalPaths(policyPath);
  const bootstrap = git(['log', '--reverse', '--format=%H', 'HEAD', '--', ...policyPaths])
    .toString()
    .trim()
    .split('\n')[0];
  if (!bootstrap) return []; // 首次提交前由文件树检查；提交后基线不可增补或删除。
  const canonical = JSON.parse(showAt(bootstrap, policyPaths).toString());
  const artPath = 'scripts/assets/approved-art.json';
  const artPaths = historicalPaths(artPath);
  const artBootstrap = git(['log', '--reverse', '--format=%H', 'HEAD', '--', ...artPaths])
    .toString()
    .trim()
    .split('\n')[0];
  // 此次建立的补充基线只收录原有五项授权；建立后与原始基线一样冻结。
  const canonicalArt = artBootstrap
    ? JSON.parse(showAt(artBootstrap, artPaths).toString())
    : EXPLICITLY_APPROVED_ART;
  const sameArt = (value: ApprovedBinaries) =>
    JSON.stringify(Object.entries(value).sort()) ===
    JSON.stringify(Object.entries(canonicalArt).sort());
  const sameApproval = (value: ApprovedBinaries) =>
    JSON.stringify(Object.entries(value).sort()) ===
    JSON.stringify(Object.entries(canonical).sort());
  const before = eventName === 'pull_request' ? event.pull_request?.base?.sha : event.before;
  const after = eventName === 'pull_request' ? event.pull_request?.head?.sha : event.after;
  let range = ['HEAD'];
  if (after && /^[a-f0-9]{40}$/.test(after)) range = [after];
  if (before && /^[a-f0-9]{40}$/.test(before) && !/^0+$/.test(before)) {
    try {
      git(['cat-file', '-e', `${before}^{commit}`]);
      range.push(`^${before}`);
    } catch {
      // 强推或新分支：扫描历史，不能只检查最终文件树。
    }
  }
  const commits = git(['rev-list', ...range])
    .toString()
    .trim()
    .split('\n')
    .filter(Boolean);
  const breaches: string[] = [];
  if (!sameApproval(approved)) breaches.push('禁止修改已批准二进制基线来放行新增素材');
  if (!sameArt(EXPLICITLY_APPROVED_ART)) breaches.push('禁止修改补充素材授权基线来放行新增素材');
  if (artBootstrap) {
    try {
      if (!sameArt(JSON.parse(readFileSync(resolve(cwd, artPath), 'utf8'))))
        breaches.push('禁止修改补充素材授权基线来放行新增素材');
    } catch {
      breaches.push('禁止删除或损坏补充素材授权基线');
    }
  }
  for (const commit of commits) {
    // 只豁免基线建立时已经存在的历史。旧提交分出的新侧支也必须逐提交检查。
    if (commit !== bootstrap) {
      try {
        git(['merge-base', '--is-ancestor', commit, bootstrap]);
        continue;
      } catch {
        // 本次新增的提交，即使其分支没有继承基线，也不能放过中间二进制。
      }
    }
    let inheritsPolicy = false;
    try {
      git(['merge-base', '--is-ancestor', bootstrap, commit]);
      inheritsPolicy = true;
    } catch {
      // 旧基点上的文本分支可能尚无基线，不把这种情况误报为删除。
    }
    let policy: Buffer | null = null;
    try {
      policy = showAt(commit, policyPaths);
    } catch (error) {
      if (inheritsPolicy || error instanceof ApprovalPathAmbiguity)
        breaches.push(`提交 ${commit.slice(0, 7)} 删除或损坏了二进制基线`);
    }
    if (policy !== null) {
      try {
        if (!sameApproval(JSON.parse(policy.toString())))
          breaches.push(`提交 ${commit.slice(0, 7)} 禁止修改二进制基线`);
      } catch {
        breaches.push(`提交 ${commit.slice(0, 7)} 删除或损坏了二进制基线`);
      }
    }
    if (artBootstrap) {
      try {
        git(['merge-base', '--is-ancestor', artBootstrap, commit]);
        try {
          if (!sameArt(JSON.parse(showAt(commit, artPaths).toString())))
            breaches.push(`提交 ${commit.slice(0, 7)} 禁止修改补充素材授权基线`);
        } catch {
          breaches.push(`提交 ${commit.slice(0, 7)} 删除或损坏了补充素材授权基线`);
        }
      } catch {
        // 补充基线建立前的已授权历史仍按原有路径、大小及散列检查。
      }
    }
    const added = git([
      'diff-tree',
      '--root',
      '-m',
      '--no-renames',
      '--diff-filter=AM',
      '--name-only',
      '-r',
      '-z',
      '--no-commit-id',
      commit,
    ])
      .toString()
      .split('\0')
      .filter(Boolean);
    for (const path of new Set(added)) {
      const data = git(['show', `${commit}:${path}`]);
      const approvals = approvalsFor(canonical, path, canonicalArt);
      if (!approvals.length && isBinary(data, path))
        breaches.push(`提交 ${commit.slice(0, 7)} 禁止新增二进制文件：${path}`);
      if (approvals.length && !matchesApproval(data, approvals))
        breaches.push(`提交 ${commit.slice(0, 7)} 替换了已批准二进制素材：${path}`);
    }
  }
  return breaches;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const approved: ApprovedBinaries = JSON.parse(
    readFileSync('scripts/assets/approved-binaries.json', 'utf8'),
  );
  const files = execFileSync('git', [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
  ])
    .toString()
    .split('\0')
    .filter((path) => path && existsSync(path))
    .map((path) => ({ path, data: readFileSync(path) }));
  const event: CommitEvent = process.env.GITHUB_EVENT_PATH
    ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
    : {};
  const breaches = [
    ...binaryBreaches(files, approved),
    ...commitBinaryBreaches(process.cwd(), approved, process.env.GITHUB_EVENT_NAME ?? '', event),
  ];
  if (breaches.length) {
    for (const breach of breaches) console.error(breach);
    process.exitCode = 1;
  } else console.log(`二进制门禁通过：仅保留已批准素材，字体文件为 0，未批准新增二进制为 0。`);
}
