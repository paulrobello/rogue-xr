import { Stream } from '../core/rng.ts';

export type CofferCue = 'lock-release' | 'chest-open';

/** A short brass double click, or a hinge rubbing up to the lid's wooden stop. */
export function cofferSound(cue: CofferCue): AudioBuffer {
  const rate = 24000;
  const unlock = cue === 'lock-release';
  const buffer = new AudioBuffer({
    numberOfChannels: 1,
    sampleRate: rate,
    length: rate * (unlock ? 0.48 : 0.78),
  });
  const data = buffer.getChannelData(0);
  const noise = Stream.fromKey(cue);
  const strike = (start: number, gain: number, frequency: number, decay: number) => {
    for (let i = Math.round(rate * start); i < data.length; i++) {
      const t = i / rate - start;
      const phase = 2 * Math.PI * frequency * t;
      const impact =
        Math.sin(phase) + 0.47 * Math.sin(2.31 * phase) + 0.28 * Math.sin(3.86 * phase);
      data[i] +=
        gain * (impact * Math.exp(-decay * t) + 1.6 * (noise.next() - 0.5) * Math.exp(-125 * t));
    }
  };
  if (unlock) {
    strike(0, 0.22, 912, 40);
    strike(0.059, 0.16, 1320, 51);
    strike(0.134, 0.39, 312, 28);
    strike(0.142, 0.15, 1735, 14);
    strike(0.187, 0.13, 679, 34);
  } else {
    strike(0, 0.27, 487, 40);
    strike(0.049, 0.28, 196, 24);
    let phase = 0;
    for (let i = 0; i < rate * 0.48; i++) {
      const t = i / rate;
      phase +=
        (2 * Math.PI * (214 + 124 * t + 12 * Math.sin(t * 47) + 6 * (noise.next() - 0.5))) / rate;
      const rasp = Math.sin(phase) + 0.36 * Math.sin(3 * phase) + 0.19 * Math.sin(4.01 * phase);
      data[i] +=
        0.125 *
        Math.sin((Math.PI * t) / 0.48) *
        (0.7 + 0.3 * Math.cos(131 * t)) *
        (rasp + 0.4 * (noise.next() - 0.5));
    }
    strike(0.445, 0.42, 125, 22);
    strike(0.457, 0.18, 262, 31);
    strike(0.501, 0.1, 825, 22);
  }
  for (let i = 0; i < data.length; i++)
    data[i] = 0.82 * Math.tanh(data[i] * 1.35) * Math.min(1, i / 18, (data.length - 1 - i) / 380);
  return buffer;
}
