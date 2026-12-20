import { expect, test } from "nsh/test";
import {
  formatHistoryDate,
  normalizeHistoryRecord,
  sortHistoryEntries,
} from "./history";

test("normalizes a valid history record including podcast episode details", () => {
  const normalized = normalizeHistoryRecord({
    schemaVersion: 1,
    id: "20261220T120000-abcd1234",
    createdAt: 1797739200000,
    title: "在拼多多工作：身体在地狱，灵魂在天堂",
    sourceType: "url",
    source: "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c",
    sourceName: "episode.m4a",
    outputPath: "D:\\app\\resources\\engine\\outputs\\episode_转写.md",
    text: "转写正文。",
    durationSec: 5760,
    elapsedSec: 180,
    characters: 5,
    chunks: 59,
    backend: "cuda",
    language: "zh",
    episode: {
      title: "在拼多多工作：身体在地狱，灵魂在天堂",
      description: "节目简介",
      audioUrl: "https://media.xyzcdn.net/test.m4a",
      sourceUrl: "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c",
      podcast: "小马宋商业观察",
      datePublished: "2024-03-30T12:20:47.363Z",
      timeRequired: "PT96M",
    },
    enrichment: {
      status: "applied",
      vocabulary: ["于冬琪", "拼多多"],
      prompt: "本期讨论拼多多。",
      model: "deepseek-flash",
    },
  });
  expect(normalized).not.toBeNull();
  expect(normalized?.title).toBe("在拼多多工作：身体在地狱，灵魂在天堂");
  expect(normalized?.text).toBe("转写正文。");
  expect(normalized?.episode?.podcast).toBe("小马宋商业观察");
  expect(normalized?.episode?.audioUrl).toBe("https://media.xyzcdn.net/test.m4a");
  expect(normalized?.enrichment?.vocabulary).toEqual(["于冬琪", "拼多多"]);
  expect(normalized?.enrichment?.prompt).toBe("本期讨论拼多多。");
});

test("skips malformed records and sorts newest first", () => {
  expect(normalizeHistoryRecord(null)).toBeNull();
  expect(normalizeHistoryRecord({ id: "x", title: "missing text" })).toBeNull();
  const old = normalizeHistoryRecord({ id: "old", title: "旧", text: "a", createdAt: 10 });
  const recent = normalizeHistoryRecord({ id: "new", title: "新", text: "b", createdAt: 20 });
  expect(old).not.toBeNull();
  expect(recent).not.toBeNull();
  if (old && recent) {
    expect(sortHistoryEntries([old, recent]).map((entry) => entry.id)).toEqual(["new", "old"]);
  }
});

test("formats a history timestamp for the list", () => {
  const timestamp = new Date(2026, 11, 20, 19, 46).getTime();
  expect(formatHistoryDate(timestamp)).toBe("2026-12-20 19:46");
});
