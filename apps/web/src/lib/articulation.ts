import type { Viseme } from "./tts";

type Pose = Record<string, number>;
type Cue = { start: number; end: number; pose: Pose };
const silent: Pose = {};
const phonemes: [string, Pose][] = [
  ["mpb", { seal: 1 }],
  ["fv", { fv: 0.92 }],
  ["ʃʒ", { sh: 0.85 }],
  ["sz", { s: 0.83 }],
  ["kgŋxɡ", { kg: 0.48 }],
  ["tdnlθð", { ih: 0.4 }],
  ["wʊʷ", { round: 0.86 }],
  ["ɹr", { round: 0.42 }],
  ["jiyɪɨ", { ih: 0.83 }],
  ["u", { ou: 1 }],
  ["oɔɒ", { oh: 0.92 }],
  ["ɚɝɜə", { ee: 0.44, round: 0.18 }],
  ["ɛeøœ", { ee: 0.92 }],
  ["aɑɐʌæ", { aa: 0.84 }]
];

function poseFor(symbol: string, fallback?: Viseme): Pose {
  if (!symbol || /[\s^$.,;:!?]/u.test(symbol)) return silent;
  return (
    phonemes.find(([members]) => members.includes(symbol))?.[1] ??
    (fallback ? { [fallback.viseme]: fallback.weight } : { ee: 0.28 })
  );
}

// Begin the questioning expression on the final syllable, before the pause.
function question(cues: Cue[], start: number) {
  for (let i = cues.length - 1; i >= 0 && cues[i].end > start - 0.3; i--) {
    const cue = cues[i];
    cue.pose = { ...cue.pose, question: Math.min(1, (cue.end - start + 0.3) / 0.18) };
  }
}

// Preserve the audio clock while merging stress, length and syllable marks
// with their sounds. Split diphthongs and affricates into their two poses.
export function articulationTrack(frames: Viseme[]): Cue[] {
  const cues: Cue[] = [];
  let stress: Viseme | undefined;
  for (const frame of frames) {
    const { phoneme, start, end } = frame;
    if (end <= start) continue;
    if (phoneme === "ˈ" || phoneme === "ˌ") {
      stress = frame;
      continue;
    }
    const last = cues.at(-1);
    if (last && (phoneme === "ː" || phoneme === "ʲ" || phoneme === "ˑ")) {
      last.end = end;
      continue;
    }
    if (phoneme === "?") question(cues, start);
    const symbols = Array.from(phoneme ?? "").filter((c) => !/\p{M}/u.test(c));
    const begin = stress?.start ?? start;
    const emphasis = stress?.phoneme === "ˈ" ? 1 : stress?.phoneme === "ˌ" ? 0.55 : 0;
    stress = undefined;
    if (phoneme === undefined) {
      cues.push({ start: begin, end, pose: { [frame.viseme]: frame.weight } });
      continue;
    }
    const count = Math.max(1, symbols.length);
    for (let i = 0; i < count; i++) {
      const pose = poseFor(symbols[i], frame);
      cues.push({
        start: begin + ((end - begin) * i) / count,
        end: begin + ((end - begin) * (i + 1)) / count,
        pose: emphasis ? { ...pose, emphasis } : pose
      });
    }
  }
  return cues;
}

function blend(a: Pose, b: Pose, t: number): Pose {
  const result: Pose = {};
  for (const key in a) result[key] = a[key] * (1 - t);
  for (const key in b) result[key] = (result[key] ?? 0) + b[key] * t;
  return result;
}

// Crossfade about each boundary, anticipating the next sound by 18ms.
// The blend never extends beyond a cue midpoint, preserving brief closures.
export function articulationAt(track: Cue[], time: number): Pose {
  if (!track.length || time < track[0].start || time >= track[track.length - 1].end) return silent;
  const t = time + 0.018;
  let low = 0,
    high = track.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (track[mid].end <= t) low = mid + 1;
    else high = mid;
  }
  const cue = track[low];
  if (!cue || t < cue.start) return silent;
  const prev = track[low - 1],
    next = track[low + 1];
  const half = Math.min(0.042, (cue.end - cue.start) * 0.5);
  const ahead = next ? Math.min(half, (next.end - next.start) * 0.5) : half;
  const behind = prev ? Math.min(half, (prev.end - prev.start) * 0.5) : half;
  if (t - cue.start < behind) return blend(prev?.pose ?? silent, cue.pose, 0.5 + (0.5 * (t - cue.start)) / behind);
  if (cue.end - t < ahead) return blend(cue.pose, next?.pose ?? silent, 0.5 - (0.5 * (cue.end - t)) / ahead);
  return cue.pose;
}

// Web Speech exposes word boundaries on some systems, but no phoneme times.
// Estimate a local track from spelling, then re-anchor to each reported word.
export function browserArticulation(text: string, speed: number) {
  const starts = new Map<number, number>();
  const cues: Cue[] = [];
  const digraphs: Record<string, string> = {
    sh: "ʃ",
    ch: "ʃ",
    ph: "f",
    th: "θ",
    ee: "i",
    oo: "u",
    ou: "o",
    qu: "w"
  };
  let time = 0;
  for (const match of text.toLowerCase().matchAll(/sh|ch|ph|th|ee|oo|ou|qu|./gsu)) {
    const c = match[0];
    const symbol = digraphs[c] ?? c.normalize("NFD")[0];
    starts.set(match.index, time);
    if (c === "?") question(cues, time);
    const duration =
      (/[.!?,;]/.test(c) ? 0.23 : /\s/.test(c) ? 0.052 : /[aeiou]/.test(symbol) ? 0.104 : 0.057) / speed;
    cues.push({ start: time, end: time + duration, pose: poseFor(symbol) });
    time += duration;
  }
  let offset = 0;
  return {
    align(index: number, elapsed: number) {
      const start = starts.get(index);
      if (start !== undefined) offset = start - elapsed;
    },
    sample(elapsed: number) {
      return elapsed + offset < time ? articulationAt(cues, elapsed + offset) : null;
    }
  };
}
