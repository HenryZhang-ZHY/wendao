import {
  TranscriptionResult,
  TranscriptionRun,
  TranscriptionService,
  TranscriptionServiceError,
  ProgressEvent,
  MetadataEvent,
  EpisodeInfo,
} from "./service";
import { HistoryEntry } from "./history";

const fakeEpisode: EpisodeInfo = {
  title: "在拼多多工作：身体在地狱，灵魂在天堂",
  description: "【本期播客内容简介】：\n今天的主角是拼多多。\n【本期嘉宾】：于冬琪。",
  audioUrl: "https://media.xyzcdn.net/lhKiDMQHaitBwQASSOq1mRWNUDNr.m4a",
  sourceUrl: "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c",
  podcast: "小马宋商业观察",
  datePublished: "2024-03-30T12:20:47.363Z",
  timeRequired: "PT96M",
};

const fakePodcastHistory: HistoryEntry = {
  schemaVersion: 1,
  id: "fake-podcast-history",
  createdAt: new Date(2026, 11, 20, 19, 46).getTime(),
  title: fakeEpisode.title,
  sourceType: "url",
  source: fakeEpisode.sourceUrl,
  sourceName: "episode.m4a",
  outputPath: "D:\\Wendao\\resources\\engine\\outputs\\播客_转写.md",
  text: "这是保存的播客历史转写。",
  durationSec: 5760,
  elapsedSec: 187.5,
  characters: 13,
  chunks: 59,
  backend: "cuda",
  language: "zh",
  episode: fakeEpisode,
};

const fakeFileHistory: HistoryEntry = {
  schemaVersion: 1,
  id: "fake-file-history",
  createdAt: new Date(2026, 11, 19, 9, 5).getTime(),
  title: "产品周会",
  sourceType: "file",
  source: "C:\\Users\\demo\\Downloads\\产品周会.m4a",
  sourceName: "产品周会.m4a",
  outputPath: "C:\\Users\\demo\\Downloads\\产品周会_转写.md",
  text: "这是保存的历史会议记录。",
  durationSec: 1805,
  elapsedSec: 44.1,
  characters: 12,
  chunks: 18,
  backend: "vulkan",
  language: "zh",
};

/** Deterministic history for UI tests; real persistence is tested separately. */
export async function loadFakeHistory(): Promise<HistoryEntry[]> {
  return [fakePodcastHistory, fakeFileHistory];
}

/** Scripted worker used by the headless UI tests; it never starts a process. */
export const fakeService: TranscriptionService = {
  start(inputPath, outputPath, onEvent): TranscriptionRun {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let rejectRun: ((reason: unknown) => void) | null = null;

    const promise = new Promise<TranscriptionResult>((resolve, reject) => {
      rejectRun = reject;
      const name = inputPath.slice(Math.max(inputPath.lastIndexOf("\\"), inputPath.lastIndexOf("/")) + 1);

      if (name.includes("会议录音")) {
        onEvent({ type: "stage", stage: "decode", label: "正在从文件中提取声音…", percent: 1 });
        timer = setTimeout(() => {
          const progress: ProgressEvent = {
            type: "progress",
            stage: "transcribe",
            completed: 1,
            total: 2,
            percent: 52,
            elapsed_sec: 12.4,
            eta_sec: 11,
          };
          onEvent(progress);
        }, 5);
        timer = setTimeout(() => {
          if (cancelled) return;
          resolve({
            text: "这是测试转写的第一段。\n\n这是测试转写的第二段。",
            outputPath,
            characters: 25,
            chunks: 2,
            durationSec: 125,
            elapsedSec: 23.5,
            backend: "cuda",
            language: "zh",
          });
        }, 20);
      } else if (name.includes("取消我")) {
        onEvent({
          type: "progress",
          stage: "transcribe",
          completed: 3,
          total: 10,
          percent: 34,
          elapsed_sec: 8.1,
          eta_sec: 18.9,
        });
      } else if (name.includes("空音频")) {
        onEvent({ type: "stage", stage: "model", label: "正在加载本地 Qwen3-ASR 模型…", percent: 5 });
        timer = setTimeout(() => {
          if (cancelled) return;
          reject(new TranscriptionServiceError("EMPTY_RESULT", "没有检测到可转写的语音内容。"));
        }, 10);
      } else {
        timer = setTimeout(() => {
          if (cancelled) return;
          reject(new TranscriptionServiceError("INPUT_UNREADABLE", "无法读取这个音频或视频文件。"));
        }, 5);
      }
    });

    return {
      promise,
      cancel() {
        if (cancelled) return;
        cancelled = true;
        if (timer !== null) clearTimeout(timer);
        rejectRun?.(new TranscriptionServiceError("CANCELLED", "已取消转写"));
      },
    };
  },
  startUrl(url, onEvent): TranscriptionRun {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let rejectRun: ((reason: unknown) => void) | null = null;
    const promise = new Promise<TranscriptionResult>((resolve, reject) => {
      rejectRun = reject;
      onEvent({ type: "stage", stage: "resolve", label: "正在解析小宇宙节目页面…", percent: 1 });
      const episode: MetadataEvent = { type: "metadata", ...fakeEpisode, sourceUrl: url };
      timer = setTimeout(() => {
        if (cancelled) return;
        onEvent(episode);
        onEvent({ type: "download", received_bytes: 50, total_bytes: 100, percent: 6 });
        onEvent({
          type: "progress",
          stage: "transcribe",
          completed: 1,
          total: 2,
          percent: 57,
          elapsed_sec: 5.2,
          eta_sec: 5.1,
        });
      }, 5);
      timer = setTimeout(() => {
        if (cancelled) return;
        const outputPath =
          "D:\\Wendao\\resources\\engine\\outputs\\在拼多多工作：身体在地狱，灵魂在天堂_转写.md";
        resolve({
          text: "这是测试小宇宙节目的转写。",
          outputPath,
          characters: 13,
          chunks: 2,
          durationSec: 5760,
          elapsedSec: 10.3,
          backend: "cuda",
          language: "zh",
          historyId: "fake-podcast-history",
          title: episode.title,
          sourceType: "url",
        });
      }, 20);
    });
    return {
      promise,
      cancel() {
        if (cancelled) return;
        cancelled = true;
        if (timer !== null) clearTimeout(timer);
        rejectRun?.(new TranscriptionServiceError("CANCELLED", "已取消转写"));
      },
    };
  },
};
