import { expect, it } from "vitest";
import { articulationAt, articulationTrack, browserArticulation } from "./articulation";

const trackFor = (...phones: string[]) =>
  articulationTrack(
    phones.map((phoneme, i) => ({
      start: i * 0.1,
      end: (i + 1) * 0.1,
      phoneme,
      viseme: "aa",
      weight: 0
    }))
  );

it("holds stressed and lengthened vowels without inserting silent mouth closures", () => {
  const cues = trackFor("ˈ", "i", "ː", "p");
  expect(cues).toHaveLength(2);
  expect(articulationAt(cues, 0.04)).toMatchObject({ ih: 0.83, emphasis: 1 });
  expect(articulationAt(cues, 0.22).ih).toBeCloseTo(0.83);
  expect(articulationAt(cues, 0.33).seal).toBeCloseTo(1);
});

it("blends neighboring poses without losing the closed center of a plosive", () => {
  const track = trackFor("ɑ", "b", "u");
  const transition = articulationAt(track, 0.082);
  expect(transition.aa).toBeCloseTo(0.42);
  expect(transition.seal).toBeCloseTo(0.5);
  expect(articulationAt(track, 0.13)).toEqual({ seal: 1 });
  expect(articulationAt(track, 0.23)).toEqual({ ou: 1 });
  expect(articulationAt(track, 0.31)).toEqual({});
});

it("articulates both halves of a diphthong and distinguishes consonants", () => {
  const track = trackFor("aɪ", "f", "ʃ", "s", "k", " ");
  expect(articulationAt(track, 0.007).aa).toBeGreaterThan(0.8);
  expect(articulationAt(track, 0.057).ih).toBeGreaterThan(0.8);
  for (const [index, key] of ["fv", "sh", "s", "kg"].entries()) {
    expect(articulationAt(track, 0.132 + index * 0.1)[key]).toBeGreaterThan(0.4);
  }
  expect(articulationAt(track, 0.532)).toEqual({});
});

it("accepts legacy voice timelines without IPA", () => {
  const track = articulationTrack([{ start: 0, end: 0.3, viseme: "ee", weight: 0.65 }]);
  expect(articulationAt(track, 0.1)).toEqual({ ee: 0.65 });
});

it("reanchors the browser estimate at word boundaries", () => {
  const speech = browserArticulation("please find", 1);
  speech.align(7, 2);
  expect(speech.sample(2.01)?.fv).toBeGreaterThan(0.9);
  expect(speech.sample(8)).toBeNull();
});

it("anticipates a question without changing the ending mouth shape", () => {
  const question = trackFor("d", "eɪ", "?");
  const statement = trackFor("d", "eɪ", ".");
  const pose = articulationAt(question, 0.155);
  expect(pose.question).toBeGreaterThan(0.8);
  expect(pose.ih).toBeCloseTo(articulationAt(statement, 0.155).ih);
  expect(articulationAt(statement, 0.155).question).toBeUndefined();
});
