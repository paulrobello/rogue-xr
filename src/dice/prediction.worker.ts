import type { PredictionReply, PredictionRequest } from './prediction.ts';
import { DiceWorld } from './world.ts';

const ready = DiceWorld.warmUp().then(
  () => true,
  () => false,
);
globalThis.onmessage = async ({ data }: MessageEvent<PredictionRequest>) => {
  const { id, batch } = data;
  let faces: PredictionReply['faces'] = null;
  try {
    if (await ready) faces = await DiceWorld.predictBatch(batch);
  } catch {
    // A failed prediction leaves the game's seeded-face correction in charge.
  }
  const reply: PredictionReply = { id, faces };
  globalThis.postMessage(reply);
};
