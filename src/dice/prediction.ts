import type { DicePredictionBatch, DicePredictor } from './world.ts';

export interface PredictionRequest {
  id: number;
  batch: DicePredictionBatch;
}

export interface PredictionReply {
  id: number;
  faces: (number | null)[] | null;
}

const PREDICTION_TIMEOUT_MS = 300;
let worker: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, (faces: PredictionReply['faces']) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./prediction.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<PredictionReply>) =>
      pending.get(data.id)?.(data.faces);
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
      for (const finish of pending.values()) finish(null);
    };
  } catch {
    worker = null;
  }
  return worker;
}

export function warmDicePredictionWorker(): void {
  getWorker();
}

export const predictDiceInWorker: DicePredictor = (batch) => {
  const predictor = getWorker();
  if (!predictor) return Promise.resolve(null);
  const id = ++nextId;
  return new Promise((resolve) => {
    const finish = (faces: PredictionReply['faces']) => {
      clearTimeout(timeout);
      pending.delete(id);
      resolve(faces);
    };
    const timeout = setTimeout(() => finish(null), PREDICTION_TIMEOUT_MS);
    pending.set(id, finish);
    try {
      const request: PredictionRequest = { id, batch };
      const { buffer } = batch.snapshot;
      predictor.postMessage(request, buffer instanceof ArrayBuffer ? [buffer] : []);
    } catch {
      finish(null);
    }
  });
};
