import { fileURLToPath } from "url";

/** Extensions FFmpeg can normally decode into the 16 kHz mono PCM we feed the model. */
export const SUPPORTED_EXTENSIONS = [
  "m4a",
  "mp3",
  "wav",
  "flac",
  "ogg",
  "oga",
  "opus",
  "aac",
  "wma",
  "amr",
  "aiff",
  "aif",
  "m4b",
  "mp4",
  "m4v",
  "mov",
  "mkv",
  "webm",
  "avi",
  "wmv",
  "flv",
  "mpg",
  "mpeg",
  "ts",
  "mts",
  "m2ts",
  "3gp",
] as const;

const SUPPORTED = new Set<string>(SUPPORTED_EXTENSIONS);

export type InputInspection =
  | { ok: true; path: string; name: string; extension: string }
  | { ok: false; message: string };

function splitPath(filePath: string): { directory: string; fileName: string } {
  const slash = Math.max(filePath.lastIndexOf("\\"), filePath.lastIndexOf("/"));
  return {
    directory: slash >= 0 ? filePath.slice(0, slash + 1) : "",
    fileName: filePath.slice(slash + 1),
  };
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 && dot < fileName.length - 1
    ? fileName.slice(dot + 1).toLowerCase()
    : "";
}

/** Turn an onFileDrop URI into an input path only when it is a local audio/video file. */
export function inspectDroppedUri(uri: string): InputInspection {
  let path: string;
  try {
    path = fileURLToPath(uri);
  } catch {
    return { ok: false, message: "只支持本机文件，请直接从文件资源管理器拖入。" };
  }

  const { fileName } = splitPath(path);
  if (!fileName || /[\\/]$/.test(path)) {
    return { ok: false, message: "请拖入一个音频或视频文件，而不是文件夹。" };
  }

  const extension = extensionOf(fileName);
  if (!SUPPORTED.has(extension)) {
    return {
      ok: false,
      message: "不支持这种文件格式。请拖入常见的音频或视频文件。",
    };
  }
  return { ok: true, path, name: fileName, extension };
}

/** A readable, collision-free Markdown name beside the original recording. */
export function candidateOutputPath(inputPath: string, attempt = 0): string {
  const { directory, fileName } = splitPath(inputPath);
  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const suffix = attempt === 0 ? "" : ` (${attempt + 1})`;
  return `${directory}${stem}_转写${suffix}.md`;
}

/** Pick the first name that does not exist, so an earlier transcript is never replaced. */
export async function nextOutputPath(
  inputPath: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string> {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const candidate = candidateOutputPath(inputPath, attempt);
    if (!(await exists(candidate))) return candidate;
  }
  throw new Error("无法生成输出文件名");
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const rounded = value >= 100 ? Math.round(value).toString() : value.toFixed(1).replace(/\.0$/, "");
  return `${rounded} ${units[unit]}`;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${two(h)}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${two(h)}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}
