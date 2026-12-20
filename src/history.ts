import fs from "fs/promises";
import { join } from "path";
import { EnrichmentInfo, EpisodeInfo } from "./service";
import { findAppResources } from "./runner";

export interface HistoryEntry {
  schemaVersion: number;
  id: string;
  createdAt: number;
  title: string;
  sourceType: "file" | "url";
  source: string;
  sourceName: string;
  outputPath: string;
  text: string;
  durationSec: number;
  elapsedSec: number;
  characters: number;
  chunks: number;
  backend: string;
  language: string;
  episode?: EpisodeInfo;
  enrichment?: EnrichmentInfo;
}

function asText(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readEpisode(value: unknown): EpisodeInfo | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const title = asText(raw.title);
  const audioUrl = asText(raw.audioUrl);
  if (!title || !audioUrl) return undefined;
  return {
    title,
    description: asText(raw.description),
    audioUrl,
    sourceUrl: asText(raw.sourceUrl),
    podcast: asText(raw.podcast),
    datePublished: asText(raw.datePublished),
    timeRequired: asText(raw.timeRequired),
  };
}

function readEnrichment(value: unknown): EnrichmentInfo | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  if (raw.status !== "applied" && raw.status !== "failed") return undefined;
  const vocabulary = Array.isArray(raw.vocabulary)
    ? raw.vocabulary.filter((term): term is string => typeof term === "string")
    : undefined;
  return {
    status: raw.status,
    vocabulary,
    prompt: asText(raw.prompt) || undefined,
    model: asText(raw.model) || undefined,
    message: asText(raw.message) || undefined,
  };
}

/** Accept only well-formed local history records; unknown/corrupt files are skipped. */
export function normalizeHistoryRecord(value: unknown): HistoryEntry | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const id = asText(raw.id);
  const title = asText(raw.title);
  const text = asText(raw.text);
  if (!id || !title || typeof raw.text !== "string") return null;
  return {
    schemaVersion: asNumber(raw.schemaVersion, 1),
    id,
    createdAt: asNumber(raw.createdAt),
    title,
    sourceType: raw.sourceType === "url" ? "url" : "file",
    source: asText(raw.source),
    sourceName: asText(raw.sourceName),
    outputPath: asText(raw.outputPath),
    text,
    durationSec: asNumber(raw.durationSec),
    elapsedSec: asNumber(raw.elapsedSec),
    characters: asNumber(raw.characters, text.length),
    chunks: asNumber(raw.chunks),
    backend: asText(raw.backend),
    language: asText(raw.language),
    episode: readEpisode(raw.episode),
    enrichment: readEnrichment(raw.enrichment),
  };
}

export function sortHistoryEntries(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) => b.createdAt - a.createdAt);
}

function pathKey(path: string): string {
  return path.replace(/\\/g, "/").toLowerCase();
}

export function formatHistoryDate(timestamp: number): string {
  const date = new Date(timestamp);
  const two = (n: number) => n.toString().padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/**
 * History is self-contained JSON written by the worker, with transcripts
 * beside it. Markdown files in the app outputs folder from older versions are
 * adopted as read-only legacy entries on first sight.
 */
export async function loadHistory(): Promise<HistoryEntry[]> {
  let root: string;
  try {
    root = (await findAppResources()).root;
  } catch {
    return [];
  }
  const engine = join(root, "engine");
  const historyDirectory = join(engine, "history");
  const outputsDirectory = join(engine, "outputs");
  const entries: HistoryEntry[] = [];

  try {
    const names = await fs.readdir(historyDirectory);
    for (const name of names) {
      if (!name.toLowerCase().endsWith(".json")) continue;
      try {
        const raw = await fs.readFile(join(historyDirectory, name), "utf8");
        const entry = normalizeHistoryRecord(JSON.parse(raw));
        if (entry) entries.push(entry);
      } catch (error) {
        console.error("Skipping invalid history record " + name + ": " + String(error));
      }
    }
  } catch {
    // No history yet; the folder is created by the first successful run.
  }

  const knownOutputs = new Set(entries.map((entry) => pathKey(entry.outputPath)));
  try {
    const names = await fs.readdir(outputsDirectory);
    for (const name of names) {
      if (!name.toLowerCase().endsWith(".md")) continue;
      const path = join(outputsDirectory, name);
      if (knownOutputs.has(pathKey(path))) continue;
      try {
        const info = await fs.stat(path);
        const text = await fs.readFile(path, "utf8");
        const title = name.replace(/\.md$/i, "").replace(/_转写(?: \(\d+\))?$/i, "");
        entries.push({
          schemaVersion: 0,
          id: "legacy:" + name,
          createdAt: info.mtimeMs,
          title,
          sourceType: "file",
          source: path,
          sourceName: name,
          outputPath: path,
          text,
          durationSec: 0,
          elapsedSec: 0,
          characters: text.trim().length,
          chunks: 0,
          backend: "",
          language: "",
        });
      } catch (error) {
        console.error("Skipping unreadable legacy output " + name + ": " + String(error));
      }
    }
  } catch {
    // No legacy outputs.
  }
  return sortHistoryEntries(entries);
}
