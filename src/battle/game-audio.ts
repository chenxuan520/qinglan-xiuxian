import { readMix, mixKey, type Mix, type Channel } from './audio-mix.ts';
import { assetUrl } from '../core/asset-url.ts';
import type { SaveData } from '../core/progress.ts';

export type MusicTrack =
  | 'qinglan-mist'
  | 'moon-spring'
  | 'market-lights'
  | 'sword-tide'
  | 'abyss'
  | 'tribulation'
  | 'immortal-gate';

export function battleTrack(
  game: Pick<import('./game.ts').Game, 'tribulation' | 'boss'>,
): MusicTrack {
  if (game.tribulation) return 'tribulation';
  return game.boss ? 'abyss' : 'sword-tide';
}

export function settlementTrack(
  run: Pick<import('./game.ts').Game, 'state' | 'stage' | 'tribulation'>,
  completedFinalTrial: boolean,
  finalTrialStage: number,
): MusicTrack {
  if (
    run.state === 'won' &&
    !run.tribulation &&
    completedFinalTrial &&
    run.stage === finalTrialStage
  )
    return 'immortal-gate';
  return run.state === 'lost' ? 'moon-spring' : 'qinglan-mist';
}

type SoundState = Pick<SaveData, 'sound' | 'volume'>;
type AudioPlatform = {
  createContext(): AudioContext;
  createMusic(source: string): HTMLAudioElement;
  fadeOutMs?: number;
};
const browserAudio: AudioPlatform = {
  createContext: () => new AudioContext(),
  createMusic: (source) => new Audio(source),
  fadeOutMs: 180,
};

const SOUND_GAPS: Record<string, number> = {
  cast: 0.3,
  pickup: 0.085,
  hurt: 0.14,
  lightning: 0.18,
  major: 0.8,
  breakthrough: 0.35,
  boss: 0.6,
  chest: 0.22,
  select: 0.08,
  elite: 0.08,
  iron: 0.1,
};
const P = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
type ToneSpec = [
  frequency: number,
  delay: number,
  length: number,
  volume: number,
  cutoff?: number,
  glide?: number,
];
type NoiseSpec = [
  length: number,
  volume: number,
  frequency: number,
  q: number,
  glide: number,
  delay?: number,
];
const EVOLVE_NOTES: ToneSpec[] = [P[2], 987.77, P[7]].flatMap((n, i) => [
  [n, i * 0.09, 0.9, 0.05],
  [n * 0.5, i * 0.09, 0.75, 0.018, n * 2.5],
]);
const SOUNDS: Record<string, [ToneSpec[], NoiseSpec[]?]> = {
  major: [
    [
      [196, 0, 0.32, 0.035, 1200, 3],
      [146.83, 0.21, 2.28, 0.065],
      [293.66, 0.21, 1.86, 0.045],
      [441, 0.22, 1.6, 0.029],
      [713, 0.22, 1, 0.018],
      [880, 0.38, 1.4, 0.026],
      [1174.66, 0.53, 1.65, 0.021],
    ],
    [
      [0.33, 0.024, 650, 1.6, 4],
      [0.76, 0.035, 260, 1, 0.34, 0.2],
    ],
  ],
  metal: [
    [
      [1174, 0, 1.5, 0.038],
      [1849, 0.01, 1.1, 0.022],
      [2761, 0.015, 0.63, 0.012],
      [587, 0.08, 1.45, 0.04],
    ],
    [[0.24, 0.027, 1400, 2, 3.6]],
  ],
  wood: [
    [
      [392, 0, 0.43, 0.044, 1800],
      [587, 0.09, 0.65, 0.035, 2200],
      [784, 0.2, 0.79, 0.034],
      [988, 0.31, 1.26, 0.028],
    ],
    [[0.63, 0.019, 3200, 1.4, 0.38]],
  ],
  water: [
    [
      [430, 0, 0.23, 0.054, 0, 2.1],
      [590, 0.14, 0.28, 0.037, 0, 1.8],
      [784, 0.31, 0.41, 0.03, 0, 1.4],
      [587, 0.46, 1.12, 0.024],
    ],
    [[0.85, 0.025, 800, 2, 2.7]],
  ],
  fire: [
    [
      [185, 0, 0.52, 0.075, 1150, 0.29],
      [350, 0.06, 0.4, 0.036, 1400, 0.39],
      [110, 0.1, 1.42, 0.04],
    ],
    [
      [0.3, 0.05, 3500, 1, 0.3],
      [0.98, 0.058, 480, 1, 0.25],
    ],
  ],
  earth: [
    [
      [126, 0, 1.56, 0.083, 420, 0.41],
      [196, 0.07, 0.86, 0.04, 700, 0.49],
      [82, 0.22, 1.23, 0.05],
    ],
    [
      [0.7, 0.046, 330, 2, 0.36],
      [0.21, 0.021, 1300, 1, 0.24, 0.13],
    ],
  ],
  tribulationWon: [
    [
      [196, 0, 1.94, 0.051],
      [392, 0.05, 1.72, 0.041],
      [587, 0.2, 1.45, 0.037],
      [784, 0.36, 1.58, 0.031],
    ],
    [[0.64, 0.028, 300, 1, 0.3]],
  ],
  forge: [
    [
      [730, 0, 0.32, 0.045, 3000],
      [1481, 0, 0.53, 0.021],
      [1100, 0.12, 0.74, 0.025],
    ],
    [[0.09, 0.023, 2500, 1, 0.4]],
  ],
  brew: [
    [
      [520, 0, 0.19, 0.036, 0, 1.6],
      [784, 0.09, 0.26, 0.032, 0, 1.35],
      [1175, 0.19, 0.57, 0.024],
    ],
  ],
  auction: [
    [
      [1250, 0, 0.26, 0.028],
      [1760, 0.064, 0.38, 0.021],
      [880, 0.11, 0.48, 0.021],
    ],
  ],
  rare: [
    [
      [880, 0, 0.65, 0.028],
      [1175, 0.09, 0.72, 0.026],
      [1760, 0.18, 0.9, 0.018],
    ],
  ],
  evolve: [EVOLVE_NOTES, [[0.55, 0.012, 1100, 2.5, 2.4]]],
  chest: [
    [
      [P[7], 0, 0.7, 0.035],
      [1975.53, 0.06, 0.6, 0.02],
      [P[9], 0.14, 0.8, 0.03],
    ],
    [[0.07, 0.01, 3200, 4, 0.7]],
  ],
  heal: [
    [
      [P[2], 0, 0.3, 0.03],
      [987.77, 0.08, 0.4, 0.03],
      [P[7], 0.14, 0.35, 0.014, 2800],
    ],
  ],
  sectArt: [
    [
      [P[2], 0, 0.9, 0.028, 0, 1.6],
      [P[5], 0.07, 0.8, 0.02, 2600],
      [P[9], 0.16, 0.7, 0.014, 3200],
    ],
    [[0.4, 0.006, 900, 2.2, 2.2]],
  ],
  iron: [
    [
      [P[8], 0, 0.18, 0.02, 4200],
      [2349.32, 0.03, 0.12, 0.012, 5200],
    ],
    [[0.045, 0.012, 3800, 5, 0.6]],
  ],
  magnet: [
    [
      [392, 0, 0.45, 0.03, 0, 3],
      [P[1], 0.04, 0.38, 0.014, 1800, 2],
    ],
    [[0.35, 0.008, 600, 2, 2.8]],
  ],
  elite: [
    [
      [150, 0, 0.22, 0.07, 0, 0.4],
      [1200, 0, 0.05, 0.012, 3000],
    ],
    [[0.14, 0.02, 420, 1.2, 0.35]],
  ],
  boss: [
    [
      [73.42, 0, 1.5, 0.045, 0, 0.65],
      [146.83, 0.08, 0.65, 0.025, 900, 0.75],
      [220, 0.18, 0.7, 0.015],
    ],
    [[0.55, 0.022, 260, 1.5, 0.3]],
  ],
  loot: [
    [
      [98, 0, 1.4, 0.06],
      [196, 0, 1.1, 0.035],
      [293.66, 0, 0.9, 0.02, 1200],
      [P[8], 0.12, 0.8, 0.025],
      [2349.32, 0.18, 0.65, 0.012],
    ],
    [[0.25, 0.014, 900, 1.8, 0.4]],
  ],
  cast: [[[440, 0, 0.16, 0.015, 1600, 1.12]], [[0.075, 0.007, 1800, 2.2, 0.45]]],
  hurt: [
    [
      [110, 0, 0.24, 0.055, 480, 0.48],
      [73.42, 0, 0.2, 0.035, 0, 0.5],
    ],
    [[0.11, 0.025, 340, 1.2, 0.3]],
  ],
  upgrade: [
    [
      [660, 0, 0.28, 0.045],
      [P[4], 0.07, 0.36, 0.04],
      [1320, 0.07, 0.24, 0.014, 3200],
    ],
  ],
  breakthrough: [
    [
      [784, 0, 0.55, 0.05],
      [392, 0, 0.65, 0.028, 1400],
      [987.77, 0.08, 0.55, 0.04],
      [P[6], 0.16, 0.7, 0.045],
    ],
    [[0.45, 0.01, 960, 2, 1.8]],
  ],
  select: [
    [
      [P[4], 0, 0.09, 0.035, 0, 0.94],
      [P[9], 0, 0.045, 0.01, 3600],
    ],
  ],
  lightning: [
    [
      [160, 0, 0.38, 0.055, 640, 0.32],
      [80, 0, 0.48, 0.04, 0, 0.45],
    ],
    [
      [0.09, 0.03, 1600, 1.4, 0.3],
      [0.45, 0.024, 240, 1.1, 0.3, 0.03],
    ],
  ],
  win: [
    [
      [1046, 0, 0.45, 0.045],
      [P[0], 0, 0.65, 0.024, 1800],
      [P[6], 0.08, 0.45, 0.04],
      [P[7], 0.16, 0.5, 0.045],
      [P[8], 0.25, 0.75, 0.05],
    ],
  ],
  lose: [
    [
      [147, 0, 0.45, 0.05, 520, 0.82],
      [110, 0.14, 0.55, 0.04, 0, 0.75],
    ],
  ],
  cache: [
    [
      [P[1], 0, 0.26, 0.03, 2200],
      [P[4], 0.06, 0.32, 0.03],
      [P[6], 0.12, 0.42, 0.028],
    ],
    [[0.05, 0.008, 2600, 3.5, 0.7]],
  ],
};
const noop = () => {};
const ramp = (param: AudioParam, from: number, to: number, start: number, end: number) => {
  param.setValueAtTime(from, start);
  if (to !== from) param.exponentialRampToValueAtTime(to, end);
};

/** 持有唯一音乐源和音效输出；构造时不创建音源或开始播放。 */
export class GameAudio {
  readonly levels: Mix = readMix();
  setChannel(channel: Channel, level: number) {
    if (!Number.isFinite(level) || level < 0 || level > 1) return false;
    try {
      localStorage.setItem(mixKey, JSON.stringify({ ...this.levels, [channel]: level }));
    } catch {
      return false;
    }
    this.levels[channel] = level;
    this.sync();
    return true;
  }
  play: (name: string) => void;
  sync: () => void;
  private selected: MusicTrack = 'qinglan-mist';
  setTrack(next: MusicTrack) {
    if (this.selected === next) return;
    this.selected = next;
    this.sync();
  }

  constructor(settings: SoundState, platform: AudioPlatform = browserAudio) {
    let audio: AudioContext | null = null,
      master: GainNode | null = null,
      noiseBuffer: AudioBuffer | null = null,
      music: HTMLAudioElement | null = null,
      track = '',
      starting: Promise<void> | null = null,
      streak = 0,
      transitionId = 0,
      fadingOut = false,
      awaitingPlay = false,
      ducked = false,
      switchTimer: ReturnType<typeof setTimeout> | null = null,
      duckTimer: ReturnType<typeof setTimeout> | null = null;
    const buses = {} as Record<Channel, GainNode>;
    let output: GainNode;
    let quietUntil = 0;
    const last: Record<string, number> = {};
    const unrefTimer = (timer: ReturnType<typeof setTimeout>) => {
      if (typeof timer === 'object' && timer !== null && 'unref' in timer)
        (timer as { unref?: () => void }).unref?.();
    };
    const clearSwitch = () => {
      if (switchTimer !== null) {
        clearTimeout(switchTimer);
        switchTimer = null;
      }
      fadingOut = false;
    };
    const clearDuck = () => {
      if (duckTimer !== null) {
        clearTimeout(duckTimer);
        duckTimer = null;
      }
      ducked = false;
    };
    const musicTarget = () => this.levels.music * 0.4 * (ducked ? 0.55 : 1);
    const startPlayback = (fadeIn: boolean) => {
      if (!music || !music.paused || starting) return;
      const id = transitionId;
      const request = music.play();
      starting = request;
      void request
        .then(() => {
          if (id !== transitionId || !settings.sound || !audio || !buses.music) return;
          if (fadeIn || awaitingPlay) {
            awaitingPlay = false;
            buses.music.gain.setValueAtTime(0, audio.currentTime);
            buses.music.gain.setTargetAtTime(musicTarget(), audio.currentTime, 0.25);
          }
        })
        .catch(noop)
        .finally(() => {
          if (starting === request) starting = null;
        });
    };
    const swapTrack = (next: MusicTrack) => {
      clearDuck();
      clearSwitch();
      transitionId++;
      music!.pause();
      track = next;
      starting = null;
      music!.src = assetUrl('assets/audio/' + track + '.m4a');
      awaitingPlay = true;
      buses.music.gain.setValueAtTime(0, audio!.currentTime);
      startPlayback(true);
    };
    const emit = (
      source: AudioScheduledSourceNode,
      node: AudioNode,
      start: number,
      len: number,
      vol: number,
    ) => {
      const gain = audio!.createGain();
      ramp(gain.gain, 0.0001, vol, start, start + Math.min(0.01, len * 0.3));
      gain.gain.exponentialRampToValueAtTime(0.0001, start + len);
      node.connect(gain);
      gain.connect(output);
      source.start(start);
      source.stop(start + len + 0.02);
    };
    const filter = (
      input: AudioNode,
      type: BiquadFilterType,
      freq: number,
      endFreq: number,
      start: number,
      end: number,
      q = 1,
    ) => {
      const node = audio!.createBiquadFilter();
      node.type = type;
      ramp(node.frequency, freq, endFreq, start, end);
      node.Q.setValueAtTime(q, start);
      input.connect(node);
      return node;
    };
    const tone = (freq: number, start: number, len: number, vol: number, cutoff = 0, glide = 1) => {
      const osc = audio!.createOscillator();
      osc.type = cutoff > 0 ? 'triangle' : 'sine';
      ramp(osc.frequency, freq, freq * glide, start, start + len * 0.65);
      emit(
        osc,
        cutoff > 0
          ? filter(osc, 'lowpass', cutoff, Math.max(80, cutoff * 0.35), start, start + len)
          : osc,
        start,
        len,
        vol,
      );
    };
    const noise = (
      start: number,
      len: number,
      vol: number,
      freq: number,
      q: number,
      glide: number,
    ) => {
      if (!noiseBuffer) {
        noiseBuffer = audio!.createBuffer(1, 22050, 22050);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0, seed = 0x6d2b79f5; i < data.length; i++) {
          seed = (Math.imul(seed ^ (seed >>> 15), seed | 1) + 0x9e3779b9) | 0;
          data[i] = ((seed ^ (seed >>> 14)) >>> 0) / 0x80000000 - 1;
        }
      }
      const source = audio!.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      emit(
        source,
        filter(
          source,
          freq < 500 ? 'lowpass' : 'bandpass',
          freq,
          freq * glide,
          start,
          start + len * 0.75,
          q,
        ),
        start,
        len,
        vol,
      );
    };
    this.play = (name) => {
      if (!settings.sound || !audio || audio.state !== 'running') return;
      const channel = ['select', 'forge', 'brew', 'auction'].includes(name) ? 'ui' : 'effects';
      if (!this.levels[channel] || !settings.volume) return;
      output = buses[channel];
      const now = audio.currentTime;
      if (
        now < quietUntil &&
        ['pickup', 'cast', 'elite', 'iron', 'loot', 'rare', 'upgrade'].includes(name)
      )
        return;
      const prev = last[name] ?? -Infinity;
      if (now - prev < (SOUND_GAPS[name] ?? 0.035)) return;
      last[name] = now;
      if (['major', 'tribulationWon', 'metal', 'wood', 'water', 'fire', 'earth'].includes(name)) {
        quietUntil = now + 0.65;
        if (buses.music && !fadingOut && !awaitingPlay) {
          ducked = true;
          buses.music.gain.setTargetAtTime(musicTarget(), now, 0.04);
          if (duckTimer !== null) clearTimeout(duckTimer);
          const duckId = transitionId;
          duckTimer = setTimeout(() => {
            duckTimer = null;
            ducked = false;
            if (
              duckId === transitionId &&
              settings.sound &&
              audio &&
              buses.music &&
              !fadingOut &&
              !awaitingPlay
            )
              buses.music.gain.setTargetAtTime(musicTarget(), audio.currentTime, 0.22);
          }, 900);
          unrefTimer(duckTimer);
        }
      }
      if (name === 'pickup') {
        streak = now - prev < 0.4 ? Math.min(streak + 1, P.length - 1) : 0;
        const note = P[streak];
        tone(note, now, 0.11, 0.014, note * 4);
        tone(note * 2, now, 0.055, 0.004);
        return;
      }
      const spec = SOUNDS[name];
      if (!spec) return tone(523, now, 0.35, 0.06, 0, 1.5);
      for (const [freq, delay, len, vol, cutoff, glide] of spec[0])
        tone(freq, now + delay, len, vol, cutoff, glide);
      for (const [len, vol, freq, q, glide, delay = 0] of spec[1] ?? [])
        noise(now + delay, len, vol, freq, q, glide);
    };
    this.sync = () => {
      if (!settings.sound) {
        clearSwitch();
        clearDuck();
        awaitingPlay = false;
        starting = null;
        transitionId++;
        if (master && audio) master.gain.setTargetAtTime(0, audio.currentTime, 0.02);
        music?.pause();
        return;
      }
      audio ??= platform.createContext();
      if (!master) {
        master = audio.createGain();
        master.connect(audio.destination);
      }
      master.gain.setTargetAtTime(settings.volume, audio.currentTime, 0.02);
      const nextTrack = this.selected;
      const changed = track !== nextTrack;
      if (!music) {
        track = nextTrack;
        music = platform.createMusic(assetUrl('assets/audio/' + track + '.m4a'));
        music.loop = true;
        const gain = audio.createGain();
        buses.music = gain;
        for (const key of ['effects', 'ui'] as const) {
          buses[key] = audio.createGain();
          buses[key].gain.value = this.levels[key];
          buses[key].connect(master);
        }
        gain.gain.value = 0.4 * this.levels.music;
        audio.createMediaElementSource(music).connect(gain);
        gain.connect(master);
        buses.music.gain.setTargetAtTime(musicTarget(), audio.currentTime, 0.02);
      } else {
        for (const key of ['effects', 'ui'] as const)
          buses[key].gain.setTargetAtTime(this.levels[key], audio.currentTime, 0.02);
        if (changed) {
          const fadeMs = !music.paused && !awaitingPlay ? (platform.fadeOutMs ?? 0) : 0;
          if (fadeMs > 0) {
            if (!fadingOut) {
              clearDuck();
              clearSwitch();
              transitionId++;
              const id = transitionId;
              fadingOut = true;
              buses.music.gain.setTargetAtTime(0, audio.currentTime, fadeMs / 4000);
              switchTimer = setTimeout(() => {
                if (id !== transitionId || !settings.sound || !audio || !music) return;
                switchTimer = null;
                fadingOut = false;
                const latest = this.selected;
                if (latest === track) {
                  buses.music.gain.setTargetAtTime(musicTarget(), audio.currentTime, 0.18);
                  return;
                }
                swapTrack(latest);
              }, fadeMs);
              unrefTimer(switchTimer);
            }
          } else {
            swapTrack(nextTrack);
          }
        } else if (fadingOut) {
          clearSwitch();
          transitionId++;
          buses.music.gain.setTargetAtTime(musicTarget(), audio.currentTime, 0.18);
        } else if (!awaitingPlay) {
          buses.music.gain.setTargetAtTime(musicTarget(), audio.currentTime, 0.02);
        }
      }
      if (audio.state === 'suspended') void audio.resume().catch(noop);
      if (!fadingOut) startPlayback(awaitingPlay);
    };
  }
}
