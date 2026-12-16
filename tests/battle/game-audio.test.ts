import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { GameAudio, battleTrack, settlementTrack } from '../../src/battle/game-audio.ts';
import { SoundSettings } from '../../src/services/sound-settings.ts';

function harness(fadeOutMs = 0) {
  const state = { sound: false, volume: 0.37 };
  const gains: { value: number; targets: number[]; sets: number[] }[] = [];
  const notes: { frequency: number; time: number; type: string; stop: number }[] = [];
  const filters: { type: string; frequency: number; q: number }[] = [];
  const noises: { time: number; stop: number; loop: boolean }[] = [];
  let contexts = 0;
  let musicSources = 0;
  let mediaNodes = 0;
  let buffers = 0;
  let plays = 0;
  let pauses = 0;
  let resumes = 0;
  let writes = 0;
  let source = '';
  let play: () => Promise<void> = async () => {
    music.paused = false;
  };
  const music = {
    src: '',
    loop: false,
    paused: true,
    pause() {
      pauses++;
      this.paused = true;
    },
    play() {
      plays++;
      return play();
    },
  };
  const context = {
    currentTime: 1,
    sampleRate: 8000,
    state: 'running',
    destination: {},
    async resume() {
      resumes++;
      this.state = 'running';
    },
    createGain() {
      const gain = {
        value: 1,
        targets: [] as number[],
        sets: [] as number[],
        setTargetAtTime(value: number) {
          this.targets.push(value);
        },
        setValueAtTime(value: number) {
          this.sets.push(value);
        },
        exponentialRampToValueAtTime() {},
      };
      gains.push(gain);
      return { gain, connect() {} };
    },
    createBiquadFilter() {
      const filter = { type: 'lowpass', frequency: 0, q: 1 };
      filters.push(filter);
      return {
        get type() {
          return filter.type;
        },
        set type(value: string) {
          filter.type = value;
        },
        frequency: {
          setValueAtTime(frequency: number) {
            filter.frequency = frequency;
          },
          exponentialRampToValueAtTime() {},
        },
        Q: {
          setValueAtTime(q: number) {
            filter.q = q;
          },
        },
        connect() {},
      };
    },
    createBuffer(_channels: number, length: number) {
      buffers++;
      const data = new Float32Array(length);
      return {
        getChannelData: () => data,
      };
    },
    createBufferSource() {
      const item = { time: 0, stop: 0, loop: false };
      return {
        buffer: null as unknown,
        loop: false,
        connect() {},
        start(time: number) {
          item.time = time;
          item.loop = this.loop;
          noises.push(item);
        },
        stop(time: number) {
          item.stop = time;
        },
      };
    },
    createMediaElementSource(element: unknown) {
      assert.equal(element, music);
      mediaNodes++;
      return { connect() {} };
    },
    createOscillator() {
      const note = { frequency: 0, time: 0, type: '', stop: 0 };
      return {
        type: '',
        frequency: {
          setValueAtTime(frequency: number, time: number) {
            Object.assign(note, { frequency, time });
          },
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        start() {
          note.type = this.type;
          notes.push(note);
        },
        stop(time: number) {
          note.stop = time;
        },
      };
    },
  };
  const audio = new GameAudio(state, {
    createContext() {
      contexts++;
      return context as unknown as AudioContext;
    },
    createMusic(url: string) {
      musicSources++;
      source = url;
      return music as unknown as HTMLAudioElement;
    },
    ...(fadeOutMs > 0 ? { fadeOutMs } : {}),
  });
  const settings = new SoundSettings(state, audio, () => writes++);
  return {
    state,
    audio,
    settings,
    music,
    context,
    gains,
    notes,
    filters,
    noises,
    setPlay: (next: () => Promise<void>) => (play = next),
    counts: () => ({
      contexts,
      musicSources,
      mediaNodes,
      buffers,
      plays,
      pauses,
      resumes,
      writes,
      source,
    }),
  };
}

test('静音初始化、普通音效与静音时调音量均不创建音乐；显式开声才开始播放', () => {
  const h = harness();
  h.audio.sync();
  h.audio.play('select');
  h.settings.setVolume(0.23);
  assert.equal(h.state.sound, false);
  assert.equal(h.counts().contexts, 0);
  assert.equal(h.counts().plays, 0);
  assert.equal(h.notes.length, 0);
  assert.equal(h.counts().writes, 1);

  h.settings.toggle();
  assert.equal(h.counts().contexts, 1);
  assert.equal(h.counts().musicSources, 1);
  assert.equal(h.counts().mediaNodes, 1);
  assert.equal(h.counts().plays, 1);
  assert.match(h.counts().source, /\/assets\/audio\/qinglan-mist\.m4a(?:\?|$)/);
  assert.equal(h.music.loop, true);
  assert.deepEqual(h.gains[0].targets, [0.23]);
  assert.equal(h.gains[1].value, 0.4);
});

test('总音量和静音同时作用于同一音乐输出，切换与存档内容替换不重复创建音源', async () => {
  const h = harness();
  h.settings.setEnabled(true, true);
  await setImmediate();
  assert.equal(h.notes.length, 2);
  h.settings.setVolume(0);
  assert.equal(h.state.sound, true);
  assert.equal(h.state.volume, 0);
  h.settings.setEnabled(false, true);
  assert.equal(h.music.paused, true);
  h.audio.play('boss');
  assert.equal(h.notes.length, 2);
  assert.equal(h.state.volume, 0);
  h.settings.toggle();
  await setImmediate();
  assert.equal(h.state.volume, 0, '普通开启声音保留零音量');
  Object.assign(h.state, { volume: 0.71 });
  h.audio.sync();
  assert.deepEqual(h.gains[0].targets, [0.37, 0, 0, 0, 0.71]);
  assert.equal(h.counts().contexts, 1);
  assert.equal(h.counts().musicSources, 1);
  assert.equal(h.counts().mediaNodes, 1);
  assert.equal(h.counts().plays, 2);
});

test('播放未完成时不重复请求，被浏览器拒绝后可在下一次操作重试', async () => {
  const h = harness();
  let reject!: (reason: Error) => void;
  h.setPlay(() => new Promise<void>((_, fail) => (reject = fail)));
  h.context.state = 'suspended';
  h.settings.setEnabled(true);
  h.audio.sync();
  h.settings.setVolume(0.28);
  assert.equal(h.counts().resumes, 1);
  assert.equal(h.counts().plays, 1);
  reject(new Error('NotAllowedError'));
  await setImmediate();
  assert.equal(h.state.sound, true);
  h.setPlay(async () => {
    h.music.paused = false;
  });
  h.audio.sync();
  await setImmediate();
  assert.equal(h.music.paused, false);
  assert.equal(h.counts().plays, 2);
  assert.equal(h.counts().contexts, 1);
});

test('暂停的音频上下文不播放音效，恢复后连续拾取保持原音阶与节流规则', () => {
  const h = harness();
  h.settings.setEnabled(true);
  h.context.state = 'suspended';
  h.audio.play('pickup');
  assert.equal(h.notes.length, 0);
  h.context.state = 'running';
  h.audio.play('pickup');
  h.context.currentTime += 0.02;
  h.audio.play('pickup');
  assert.equal(h.notes.length, 2);
  h.context.currentTime += 0.08;
  h.audio.play('pickup');
  h.context.currentTime += 0.5;
  h.audio.play('pickup');
  assert.deepEqual(
    h.notes.map((note) => note.frequency),
    [523.25, 1046.5, 587.33, 1174.66, 523.25, 1046.5],
  );
  assert.ok(h.notes.every((note) => note.stop > note.time));
  h.audio.play('cast');
  h.context.currentTime += 0.2;
  h.audio.play('cast');
  assert.equal(h.notes.length, 7);
  h.context.currentTime += 0.11;
  h.audio.play('cast');
  assert.equal(h.notes.length, 8);
});

test('多音效编排、滤波泛音与复用的噪声层互不共享节流时间', () => {
  const h = harness();
  h.settings.setEnabled(true);
  const cases = new Map([
    ['evolve', { notes: [659.25, 329.625, 987.77, 493.885, 1318.51, 659.255], noises: 1 }],
    ['chest', { notes: [1318.51, 1975.53, 1760], noises: 1 }],
    ['heal', { notes: [659.25, 987.77, 1318.51], noises: 0 }],
    ['iron', { notes: [1567.98, 2349.32], noises: 1 }],
    ['magnet', { notes: [392, 587.33], noises: 1 }],
    ['elite', { notes: [150, 1200], noises: 1 }],
    ['boss', { notes: [73.42, 146.83, 220], noises: 1 }],
    ['loot', { notes: [98, 196, 293.66, 1567.98, 2349.32], noises: 1 }],
    ['cast', { notes: [440], noises: 1 }],
    ['hurt', { notes: [110, 73.42], noises: 1 }],
    ['upgrade', { notes: [660, 880, 1320], noises: 0 }],
    ['breakthrough', { notes: [784, 392, 987.77, 1174.66], noises: 1 }],
    ['select', { notes: [880, 1760], noises: 0 }],
    ['lightning', { notes: [160, 80], noises: 2 }],
    ['win', { notes: [1046, 523.25, 1174.66, 1318.51, 1567.98], noises: 0 }],
    ['lose', { notes: [147, 110], noises: 0 }],
    ['cache', { notes: [587.33, 880, 1174.66], noises: 1 }],
    ['unknown', { notes: [523], noises: 0 }],
  ]);
  for (const [name, expected] of cases) {
    const previousNotes = h.notes.length;
    const previousNoises = h.noises.length;
    h.audio.play(name);
    assert.deepEqual(
      h.notes.slice(previousNotes).map((note) => note.frequency),
      expected.notes,
      name,
    );
    assert.equal(h.noises.length - previousNoises, expected.noises, `${name} 噪声层数量`);
    h.audio.play(name);
    assert.equal(h.notes.length, previousNotes + expected.notes.length, `${name} 重复音效应限频`);
    assert.equal(h.noises.length, previousNoises + expected.noises, `${name} 重复噪声应限频`);
  }
  assert.equal(h.counts().buffers, 1, '全部噪声瞬态共用单个噪声缓冲');
  assert.ok(h.filters.some((f) => f.type === 'bandpass' && f.frequency >= 1600));
  assert.ok(h.filters.some((f) => f.type === 'lowpass' && f.frequency <= 420));
});

test('五行觉醒各有音色，关键音效期间减少高频杂音，界面音量独立', () => {
  const patterns = new Set<string>();
  for (const name of ['metal', 'wood', 'water', 'fire', 'earth', 'major', 'tribulationWon']) {
    const h = harness();
    h.settings.setEnabled(true);
    h.audio.play(name);
    const count = h.notes.length;
    assert.ok(count >= 3);
    patterns.add(h.notes.map((n) => n.frequency).join(','));
    h.audio.play('pickup');
    assert.equal(h.notes.length, count);
    h.audio.play('forge');
    assert.ok(h.notes.length > count);
    h.context.currentTime += 0.7;
    const after = h.notes.length;
    h.audio.play('pickup');
    assert.equal(h.notes.length, after + 2);
  }
  assert.equal(patterns.size, 7);
});
test('分项音量不改变总音量，关闭界面音仍可播放战斗音', () => {
  const h = harness();
  h.audio.levels.ui = 0;
  h.audio.levels.music = 0.5;
  h.settings.setEnabled(true);
  assert.equal(h.gains[1].value, 0.2);
  for (const name of ['select', 'forge', 'brew', 'auction']) h.audio.play(name);
  assert.equal(h.notes.length, 0);
  h.audio.play('fire');
  assert.ok(h.notes.length > 0);
  assert.equal(h.state.volume, 0.37);
});

test('真仙首页首次开声才加载主题曲，离开切回原曲，重复绘制不重播', async () => {
  const h = harness();
  h.audio.setTrack('immortal-gate');
  assert.equal(h.counts().musicSources, 0);
  h.settings.setEnabled(true);
  await setImmediate();
  assert.match(h.counts().source, /immortal-gate\.m4a/);
  h.audio.setTrack('immortal-gate');
  assert.equal(h.counts().plays, 1);
  h.audio.setTrack('qinglan-mist');
  await setImmediate();
  assert.match(h.music.src, /qinglan-mist\.m4a/);
  h.audio.setTrack('immortal-gate');
  await setImmediate();
  assert.match(h.music.src, /immortal-gate\.m4a/);
  assert.equal(h.counts().plays, 3);
  assert.equal(h.counts().mediaNodes, 1);
});

test('七首场景音乐按需切换，静音跨场景只在重新开声时加载最后一首', async () => {
  const h = harness();
  h.settings.setEnabled(true);
  await setImmediate();
  for (const track of [
    'moon-spring',
    'market-lights',
    'sword-tide',
    'abyss',
    'tribulation',
    'immortal-gate',
  ] as const) {
    h.audio.setTrack(track);
    h.audio.setTrack(track);
    await setImmediate();
    assert.ok(h.music.src.includes('/assets/audio/' + track + '.m4a'));
  }
  assert.equal(h.counts().plays, 7);
  h.settings.setEnabled(false);
  h.audio.setTrack('abyss');
  h.audio.setTrack('qinglan-mist');
  assert.ok(h.music.src.includes('immortal-gate'));
  h.settings.setEnabled(true);
  await setImmediate();
  assert.ok(h.music.src.includes('qinglan-mist'));
  assert.equal(h.counts().plays, 8);
  assert.equal(h.counts().mediaNodes, 1);
});

test('妖王存活期间保持妖王曲，天劫独立于普通妖王', () => {
  const boss = {} as NonNullable<Parameters<typeof battleTrack>[0]['boss']>;
  assert.equal(battleTrack({ tribulation: 0, boss: undefined }), 'sword-tide');
  assert.equal(battleTrack({ tribulation: 0, boss }), 'abyss');
  assert.equal(battleTrack({ tribulation: 2, boss }), 'tribulation');
});
test('快速换曲时上一次播放失败不能打断或重复启动新曲', async () => {
  const h = harness();
  const pending: ((reason: Error) => void)[] = [];
  h.setPlay(() => new Promise<void>((_, reject) => pending.push(reject)));
  h.settings.setEnabled(true);
  h.audio.setTrack('sword-tide');
  pending[0](new Error('AbortError'));
  await setImmediate();
  h.audio.sync();
  assert.equal(h.counts().plays, 2);
  pending[1](new Error('NotAllowedError'));
  await setImmediate();
  h.audio.sync();
  assert.equal(h.counts().plays, 3);
});

test('settlementTrack 按普通胜负与破关终局切换对应曲目', () => {
  assert.equal(
    settlementTrack({ state: 'won', stage: 2, tribulation: 0 }, false, 6),
    'qinglan-mist',
  );
  assert.equal(
    settlementTrack({ state: 'lost', stage: 2, tribulation: 0 }, false, 6),
    'moon-spring',
  );
  assert.equal(
    settlementTrack({ state: 'won', stage: 6, tribulation: 0 }, true, 6),
    'immortal-gate',
  );
  assert.equal(
    settlementTrack({ state: 'won', stage: 2, tribulation: 0 }, true, 6),
    'qinglan-mist',
  );
  assert.equal(
    settlementTrack({ state: 'lost', stage: 6, tribulation: 0 }, true, 6),
    'moon-spring',
  );
});

test('切歌先淡出旧曲再换源，期间连切合并为最终曲、切回原曲取消换源、静音取消挂起换源', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness(180);
  h.settings.setEnabled(true);
  await Promise.resolve();
  assert.equal(h.music.paused, false);
  const musicGain = h.gains[1];
  musicGain.targets.length = 0;

  // A -> B -> C during 180ms fade-out: never loads B, switches straight to C after 180ms
  h.audio.setTrack('abyss');
  assert.equal(h.counts().pauses, 0);
  assert.equal(h.music.src, '');
  assert.deepEqual(musicGain.targets, [0]);
  h.audio.setTrack('tribulation');
  t.mock.timers.tick(179);
  assert.equal(h.counts().pauses, 0);
  t.mock.timers.tick(1);
  await Promise.resolve();
  assert.equal(h.counts().pauses, 1);
  assert.match(h.music.src, /tribulation\.m4a/);
  assert.equal(h.counts().plays, 2);
  assert.equal(musicGain.targets.at(-1), 0.4);

  // Revert back to current track mid-fade: cancels pause/reload and restores gain
  musicGain.targets.length = 0;
  h.audio.setTrack('moon-spring');
  assert.deepEqual(musicGain.targets, [0]);
  h.audio.setTrack('tribulation');
  t.mock.timers.tick(200);
  assert.equal(h.counts().pauses, 1);
  assert.match(h.music.src, /tribulation\.m4a/);
  assert.equal(musicGain.targets.at(-1), 0.4);

  // Mute during fade-out: cancels pending swap so target track is never loaded
  h.audio.setTrack('market-lights');
  h.settings.setEnabled(false);
  t.mock.timers.tick(200);
  assert.match(h.music.src, /tribulation\.m4a/);
  assert.equal(h.counts().plays, 2);
});

test('弱网换曲等待 play 成功才淡入，迟到或旧曲的 play 完成不误拉音量', async () => {
  const h = harness();
  const resolvers: (() => void)[] = [];
  h.setPlay(
    () =>
      new Promise<void>((resolve) => {
        resolvers.push(() => {
          h.music.paused = false;
          resolve();
        });
      }),
  );
  h.settings.setEnabled(true);
  resolvers[0]();
  await setImmediate();
  const musicGain = h.gains[1];
  musicGain.targets.length = 0;
  musicGain.sets.length = 0;

  h.audio.setTrack('sword-tide');
  // While still buffering, gain is pinned to 0 and slider adjustments do not prematurely raise it
  assert.deepEqual(musicGain.sets, [0]);
  assert.deepEqual(musicGain.targets, []);
  h.audio.levels.music = 0.5;
  h.audio.sync();
  assert.deepEqual(musicGain.targets, []);

  // Switch again before sword-tide finishes buffering: stale resolve must be ignored
  h.audio.setTrack('abyss');
  resolvers[1]();
  await setImmediate();
  assert.deepEqual(musicGain.targets, []);

  // Resolve active abyss play: now resets to 0 and fades smoothly into updated music level (0.5 * 0.4 = 0.2)
  resolvers[2]();
  await setImmediate();
  assert.deepEqual(musicGain.targets, [0.2]);
});

test('关键突破与觉醒音效触发背景音乐温柔闪避并在 900ms 后恢复，尊重静音与音量调整', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.settings.setEnabled(true);
  await Promise.resolve();
  const musicGain = h.gains[1];
  musicGain.targets.length = 0;

  h.audio.play('metal');
  assert.equal(musicGain.targets.length, 1);
  assert.ok(Math.abs(musicGain.targets[0] - 0.22) < 1e-9);

  // Adjusting music slider while ducked keeps ducking ratio, then restores to new full target
  h.audio.levels.music = 0.5;
  h.audio.sync();
  assert.ok(Math.abs(musicGain.targets.at(-1)! - 0.11) < 1e-9);

  t.mock.timers.tick(900);
  assert.ok(Math.abs(musicGain.targets.at(-1)! - 0.2) < 1e-9);

  // Muting while ducked cancels restore timer
  musicGain.targets.length = 0;
  h.context.currentTime += 1;
  h.audio.play('major');
  assert.equal(musicGain.targets.length, 1);
  h.settings.setEnabled(false);
  t.mock.timers.tick(1000);
  assert.equal(musicGain.targets.length, 1);
});

test('浏览器同步置 paused=false 的缓冲期连切与切回原曲不卡死 awaitingPlay，滑块与闪避仍有效', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness(180);
  const resolvers: (() => void)[] = [];
  h.setPlay(() => {
    // 贴合 WHATWG HTMLMediaElement.play()：调用时同步置 paused=false，就绪后才 resolve。
    h.music.paused = false;
    return new Promise<void>((resolve) => resolvers.push(resolve));
  });
  h.settings.setEnabled(true);
  resolvers[0]();
  await Promise.resolve();
  const musicGain = h.gains[1];
  musicGain.targets.length = 0;

  // 正常切到 abyss：先淡出 180ms 再换源，此时 abyss 进入 awaitingPlay 缓冲中且 music.paused===false
  h.audio.setTrack('abyss');
  t.mock.timers.tick(180);
  assert.match(h.music.src, /abyss\.m4a/);
  assert.equal(h.music.paused, false);

  // 缓冲中尚未出声就切到 tribulation 再切回 abyss：立即换源不空等淡出，且不卡死 awaitingPlay
  h.audio.setTrack('tribulation');
  assert.match(h.music.src, /tribulation\.m4a/);
  h.audio.setTrack('abyss');
  assert.match(h.music.src, /abyss\.m4a/);

  // 仅最后一个 play resolve 才拉起增益；之后调音乐滑块与触发关键音效闪避均正常生效
  musicGain.targets.length = 0;
  resolvers[1]();
  resolvers[2]();
  await Promise.resolve();
  assert.deepEqual(musicGain.targets, []);

  resolvers[3]();
  await Promise.resolve();
  assert.deepEqual(musicGain.targets, [0.4]);

  h.audio.levels.music = 0.5;
  h.audio.sync();
  assert.ok(Math.abs(musicGain.targets.at(-1)! - 0.2) < 1e-9);

  h.audio.play('metal');
  assert.ok(Math.abs(musicGain.targets.at(-1)! - 0.11) < 1e-9);
  t.mock.timers.tick(900);
  assert.ok(Math.abs(musicGain.targets.at(-1)! - 0.2) < 1e-9);
});

test('play 挂起期间静音并立即重开声音不会被旧 starting 阻塞，旧 Promise 就绪不误触音量', async () => {
  const h = harness();
  const resolvers: (() => void)[] = [];
  h.setPlay(
    () =>
      new Promise<void>((resolve) => {
        resolvers.push(() => {
          h.music.paused = false;
          resolve();
        });
      }),
  );
  h.settings.setEnabled(true);
  assert.equal(h.counts().plays, 1);

  h.settings.setEnabled(false);
  h.settings.setEnabled(true);
  assert.equal(h.counts().plays, 2);

  const musicGain = h.gains[1];
  musicGain.targets.length = 0;
  resolvers[0]();
  await setImmediate();
  assert.deepEqual(musicGain.targets, []);

  resolvers[1]();
  await setImmediate();
  assert.equal(h.music.paused, false);
});

test('限频拦截的重复关键音效不再次压低背景音乐或延长闪避计时', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.settings.setEnabled(true);
  await Promise.resolve();
  const musicGain = h.gains[1];
  musicGain.targets.length = 0;

  h.audio.play('major');
  assert.equal(musicGain.targets.length, 1);
  assert.ok(Math.abs(musicGain.targets[0] - 0.22) < 1e-9);

  // major 限频 0.8s；0.3s 处重复调用应被限频拦截，既不新增压低记录，也不顺延 900ms 恢复时间
  h.context.currentTime += 0.3;
  t.mock.timers.tick(450);
  h.audio.play('major');
  assert.equal(musicGain.targets.length, 1);

  t.mock.timers.tick(450);
  assert.equal(musicGain.targets.length, 2);
  assert.ok(Math.abs(musicGain.targets[1] - 0.4) < 1e-9);
});
