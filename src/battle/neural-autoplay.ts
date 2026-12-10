import type { Game } from './game.ts';
import { CHOICE_OBS_DIM, encodeChoiceObservation } from './neural-choice-observation.ts';
import { createChoiceActor } from './neural-choice-actor.ts';
import { createMovementActor } from './neural-movement-actor.ts';
import { OBS_DIM, actionToVector, encodeObservation } from './neural-observation.ts';
import { loadStrongWeights } from './neural-weights.ts';
import type { StrongWeights } from './neural-weights.ts';

/** 每个实例持有自己的前一动作和 Actor 暂存区，冻结权重仅供读取。 */
export function createStrongAutoplay(weights: StrongWeights) {
  const movementActor = createMovementActor(weights.movement);
  const choiceActor = createChoiceActor(weights.choice);
  const movementObs = new Float32Array(OBS_DIM);
  const choiceObs = new Float32Array(CHOICE_OBS_DIM);
  let prevAction = 16;

  return {
    reset(): void {
      prevAction = 16;
    },
    input(game: Game): { x: number; y: number } | null {
      try {
        if (
          !Number.isFinite(game.player.x) ||
          !Number.isFinite(game.player.y) ||
          !Number.isFinite(game.player.hp) ||
          !Number.isFinite(game.player.maxHp)
        )
          return null;
        encodeObservation(game, prevAction, movementObs);
        const logits = movementActor(movementObs);
        if (!logits.every(Number.isFinite)) return null;
        let action = 0;
        for (let i = 1; i < logits.length; i++) {
          if (logits[i] > logits[action]) action = i;
        }
        const input = actionToVector(action);
        if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
        prevAction = action;
        return input;
      } catch {
        return null;
      }
    },
    choice(game: Game): { index: number; reroll: boolean } | null {
      try {
        if (
          game.choices.length === 0 ||
          !Number.isFinite(game.player.hp) ||
          !Number.isFinite(game.player.maxHp) ||
          !Number.isFinite(game.rerolls)
        )
          return null;
        const { numCards, canReroll } = encodeChoiceObservation(game, choiceObs);
        const logits = choiceActor(choiceObs, numCards, canReroll);
        if (!logits.every(Number.isFinite)) return null;
        let action = 0;
        for (let i = 1; i < numCards; i++) {
          if (logits[i] > logits[action]) action = i;
        }
        if (canReroll && logits[3] > logits[action]) action = 3;
        return { index: action === 3 ? 0 : action, reroll: action === 3 };
      } catch {
        return null;
      }
    },
  };
}

let singleton: ReturnType<typeof createStrongAutoplay> | undefined;
let loading: Promise<void> | undefined;

// 入口代理负责构建开关；导入本模块本身不会请求权重。
export function ensureStrongAutoplayLoaded(): Promise<void> {
  if (singleton) return Promise.resolve();
  if (!loading) {
    loading = loadStrongWeights()
      .then((weights) => {
        singleton = createStrongAutoplay(weights);
      })
      .finally(() => {
        loading = undefined;
      });
  }
  return loading;
}

export function isStrongAutoplayReady(): boolean {
  return singleton !== undefined;
}

export function resetStrongAutoplayState(): void {
  singleton?.reset();
}

export function strongAutoplayInput(game: Game): { x: number; y: number } | null {
  return singleton?.input(game) ?? null;
}

export function strongAutoplayChoice(game: Game): { index: number; reroll: boolean } | null {
  return singleton?.choice(game) ?? null;
}
