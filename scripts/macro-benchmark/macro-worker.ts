import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { decodeStrongWeights } from '../../src/battle/neural-weights.ts';
import { decodeMacroWeights } from '../../src/macro/macro-weights.ts';
import { simulateMacroCampaign, type MacroCase } from './macro-simulation.ts';

const { battleWeightsPath, macroWeightsPath } = workerData as {
  battleWeightsPath: string;
  macroWeightsPath: string;
};

assert.ok(battleWeightsPath && macroWeightsPath, '宏观测评 worker 缺少权重路径');
const battleBuf = readFileSync(battleWeightsPath);
const macroBuf = readFileSync(macroWeightsPath);
const [battleWeights, macroWeights] = await Promise.all([
  decodeStrongWeights(
    battleBuf.buffer.slice(battleBuf.byteOffset, battleBuf.byteOffset + battleBuf.byteLength),
  ),
  decodeMacroWeights(
    macroBuf.buffer.slice(macroBuf.byteOffset, macroBuf.byteOffset + macroBuf.byteLength),
  ),
]);

parentPort!.on('message', (c: MacroCase | null) => {
  if (c === null) {
    parentPort!.close();
    return;
  }
  try {
    parentPort!.postMessage(simulateMacroCampaign(c, battleWeights, macroWeights));
  } catch (error) {
    parentPort!.postMessage({
      key: c.key,
      case: c,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
