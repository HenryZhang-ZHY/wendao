import { expect, test } from "nsh/test";
import {
  candidateOutputPath,
  formatBytes,
  formatDuration,
  formatElapsed,
  inspectDroppedUri,
  nextOutputPath,
} from "./core";

test("accepts audio and video file URLs, including escaped Unicode names", () => {
  const audio = inspectDroppedUri(
    "file:///C:/Users/demo/Downloads/%E4%BC%9A%E8%AE%AE%20%E5%BD%95%E9%9F%B3.M4A",
  );
  expect(audio.ok).toBe(true);
  if (audio.ok) {
    expect(audio.name).toBe("会议 录音.M4A");
    expect(audio.extension).toBe("m4a");
    expect(audio.path.endsWith("会议 录音.M4A")).toBe(true);
  }

  const video = inspectDroppedUri("file:///D:/clips/demo.MOV");
  expect(video.ok).toBe(true);
  if (video.ok) expect(video.extension).toBe("mov");
});

test("rejects unsupported extensions, folders and remote links with useful messages", () => {
  const image = inspectDroppedUri("file:///C:/Users/demo/Downloads/screenshot.png");
  expect(image.ok).toBe(false);
  if (!image.ok) expect(image.message).toContain("不支持");

  const folder = inspectDroppedUri("file:///C:/Users/demo/Music/");
  expect(folder.ok).toBe(false);
  if (!folder.ok) expect(folder.message).toContain("文件夹");

  const remote = inspectDroppedUri("https://example.com/audio.mp3");
  expect(remote.ok).toBe(false);
  if (!remote.ok) expect(remote.message).toContain("本机");

  const extensionless = inspectDroppedUri("file:///C:/Users/demo/voice-note");
  expect(extensionless.ok).toBe(false);
});

test("derives non-destructive Markdown output paths next to the source", () => {
  expect(candidateOutputPath("C:\\Users\\demo\\Downloads\\talk.m4a")).toBe(
    "C:\\Users\\demo\\Downloads\\talk_转写.md",
  );
  expect(candidateOutputPath("C:\\Users\\demo\\Downloads\\talk.m4a", 1)).toBe(
    "C:\\Users\\demo\\Downloads\\talk_转写 (2).md",
  );
  expect(candidateOutputPath("D:/notes/q2.review.mp3", 2)).toBe(
    "D:/notes/q2.review_转写 (3).md",
  );
});

test("chooses the first unused output name without touching existing files", async () => {
  const occupied = new Set([
    "C:\\notes\\talk_转写.md",
    "C:\\notes\\talk_转写 (2).md",
  ]);
  const path = await nextOutputPath("C:\\notes\\talk.m4a", async (p) => occupied.has(p));
  expect(path).toBe("C:\\notes\\talk_转写 (3).md");
  expect(occupied.has(path)).toBe(false);
});

test("formats file sizes and durations for the status rows", () => {
  expect(formatBytes(80372230)).toBe("76.6 MB");
  expect(formatBytes(512)).toBe("512 B");
  expect(formatBytes(1536)).toBe("1.5 KB");
  expect(formatDuration(4969)).toBe("01:22:49");
  expect(formatDuration(30)).toBe("00:30");
  expect(formatElapsed(83.4)).toBe("01:23");
  expect(formatElapsed(8.2)).toBe("00:08");
});
