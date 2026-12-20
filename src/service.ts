export interface StageEvent {
  type: "stage";
  stage: string;
  label: string;
  percent?: number;
  duration_sec?: number;
  total?: number;
}

export interface ProgressEvent {
  type: "progress";
  stage: "transcribe";
  completed: number;
  total: number;
  percent: number;
  elapsed_sec?: number;
  eta_sec?: number;
  detected_language?: string;
}

export interface EpisodeInfo {
  title: string;
  description: string;
  audioUrl: string;
  sourceUrl: string;
  podcast: string;
  datePublished: string;
  timeRequired: string;
}

export interface MetadataEvent extends EpisodeInfo {
  type: "metadata";
}

export interface DownloadEvent {
  type: "download";
  received_bytes: number;
  total_bytes: number;
  percent: number;
}

export interface EnrichmentInfo {
  status: "applied" | "failed";
  vocabulary?: string[];
  prompt?: string;
  model?: string;
  message?: string;
}

export interface EnrichmentEvent extends EnrichmentInfo {
  type: "enrichment";
}

export interface PartialEvent {
  type: "partial";
  stage: "transcribe";
  text: string;
  completed: number;
  total: number;
}

export interface ResultEvent {
  type: "result";
  output: string;
  characters: number;
  chunks: number;
  duration_sec: number;
  elapsed_sec: number;
  backend: string;
  language: string;
  percent: number;
  historyId?: string;
  title?: string;
  sourceType?: "file" | "url";
  enrichment?: EnrichmentInfo | null;
}

export interface ErrorEvent {
  type: "error";
  code: string;
  message: string;
}

export type TranscriptionEvent =
  | StageEvent
  | ProgressEvent
  | MetadataEvent
  | DownloadEvent
  | EnrichmentEvent
  | PartialEvent
  | ResultEvent
  | ErrorEvent;

export interface TranscriptionResult {
  text: string;
  outputPath: string;
  characters: number;
  chunks: number;
  durationSec: number;
  elapsedSec: number;
  backend: string;
  language: string;
  historyId?: string;
  title?: string;
  sourceType?: "file" | "url";
  enrichment?: EnrichmentInfo | null;
}

export interface TranscriptionRun {
  promise: Promise<TranscriptionResult>;
  cancel(): void;
}

export interface TranscriptionService {
  start(
    inputPath: string,
    outputPath: string,
    onEvent: (event: TranscriptionEvent) => void,
  ): TranscriptionRun;
  startUrl(url: string, onEvent: (event: TranscriptionEvent) => void): TranscriptionRun;
}

export interface DeepSeekSettings {
  configured: boolean;
  enabled: boolean;
  model: string;
  keyHint: string;
  error?: string;
}

export interface DeepSeekSettingsUpdate {
  apiKey?: string;
  model?: string;
  enabled?: boolean;
}

/** Settings stay in the local Python worker; API keys never return to the UI. */
export interface DeepSeekSettingsService {
  read(): Promise<DeepSeekSettings>;
  save(update: DeepSeekSettingsUpdate): Promise<DeepSeekSettings>;
  clear(): Promise<DeepSeekSettings>;
}

export class TranscriptionServiceError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "TranscriptionServiceError";
    this.code = code;
  }
}
