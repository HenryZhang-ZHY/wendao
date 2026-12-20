import fs from "fs/promises";
import { dirname, join } from "path";
import process, { type ChildProcess, type ExitResult } from "process";
import { fileURLToPath } from "url";
import {
  DeepSeekSettings,
  DeepSeekSettingsService,
  DeepSeekSettingsUpdate,
  ErrorEvent,
  ResultEvent,
  TranscriptionEvent,
  TranscriptionResult,
  TranscriptionRun,
  TranscriptionService,
  TranscriptionServiceError,
} from "./service";

const EVENT_PREFIX = "QASR_EVENT ";

/**
 * App modules report import.meta.url relative to NSH's plugin directory:
 * <app>/src in development, and <app>/nsh/src in a packaged app. Walk up from
 * that virtual source directory until the real adjacent resources/ is found.
 */
export function resourceCandidates(startDirectory: string): string[] {
  const candidates: string[] = [];
  let directory = startDirectory;
  for (let level = 0; level < 8; level++) {
    candidates.push(join(directory, "resources"));
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return candidates;
}

export function modulePathFromUrl(moduleUrl: string): string {
  return /^[A-Za-z]:[\\/]/.test(moduleUrl) || moduleUrl.startsWith("\\\\")
    ? moduleUrl
    : fileURLToPath(moduleUrl);
}

export async function findAppResources(): Promise<{
  root: string;
  entrypoint: string;
  workingDirectory: string;
}> {
  const moduleDirectory = dirname(modulePathFromUrl(String(import.meta.url)));
  for (const root of resourceCandidates(moduleDirectory)) {
    try {
      if (
        (await fs.exists(join(root, "engine", "run_worker.ps1"))) &&
        (await fs.exists(join(root, "python", "python.exe")))
      ) {
        return {
          root,
          entrypoint: join(root, "engine", "run_worker.ps1"),
          // The parent of the virtual src directory is NSH's pluginDir:
          // <app> in development and <app>/nsh in a package. It exists and is
          // inside capabilities.fs.write (${pluginDir}). The PS bridge moves
          // into resources/engine itself before starting Python.
          workingDirectory: dirname(moduleDirectory),
        };
      }
    } catch {
      // Keep walking toward the app directory if a candidate is not granted.
    }
  }
  throw new TranscriptionServiceError(
    "ENGINE_MISSING",
    "找不到随包的本地转写引擎，请完整解压发行包并保留 resources 文件夹。",
  );
}

/**
 * Arguments and spawn options for the PowerShell bridge (also used by tests).
 * cwd is always an existing app-owned directory, never NSH's default data dir.
 */
export function workerLaunch(
  entrypoint: string,
  inputPath: string,
  outputPath: string,
  workingDirectory: string = dirname(entrypoint),
  sourceUrl: string | null = null,
): {
  command: string;
  args: string[];
  cwd: string;
} {
  return {
    command: "powershell.exe",
    args: [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      entrypoint,
      ...(sourceUrl
        ? ["-Url", sourceUrl]
        : ["-InputFile", inputPath, "-OutputFile", outputPath]),
      "-Backend",
      "auto",
    ],
    cwd: workingDirectory,
  };
}

function asServiceError(error: unknown): TranscriptionServiceError {
  if (error instanceof TranscriptionServiceError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new TranscriptionServiceError("ENGINE_START_FAILED", `无法启动本地转写引擎：${message}`);
}

type WorkerRequest =
  | { kind: "file"; inputPath: string; outputPath: string }
  | { kind: "url"; url: string };

function startWorker(request: WorkerRequest, onEvent: (event: TranscriptionEvent) => void): TranscriptionRun {
    let child: ChildProcess | null = null;
    let cancelled = false;
    let settled = false;
    let cancelCurrent: ((reason: TranscriptionServiceError) => void) | null = null;
    const requestedOutput = request.kind === "file" ? request.outputPath : "";

    const promise = new Promise<TranscriptionResult>((resolve, reject) => {
      const rejectOnce = (error: TranscriptionServiceError) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      cancelCurrent = rejectOnce;

      void (async () => {
        try {
          const { entrypoint, workingDirectory } = await findAppResources();
          if (cancelled) return;
          let active: ChildProcess;
          try {
            // NSH creates the default child cwd under the app-data directory.
            // On machines where that directory is blocked (OS error 5), pass
            // an existing app-owned cwd explicitly so spawning never depends
            // on creating anything under %APPDATA%.
            const launch = workerLaunch(
              entrypoint,
              request.kind === "file" ? request.inputPath : "",
              requestedOutput,
              workingDirectory,
              request.kind === "url" ? request.url : null,
            );
            active = process.spawn(launch.command, launch.args, { lines: true, cwd: launch.cwd });
          } catch (error) {
            throw asServiceError(error);
          }
          child = active;
          if (cancelled) {
            try {
              active.kill();
            } catch {
              // The child may already be gone.
            }
            return;
          }

          let resultEvent: ResultEvent | null = null;
          let errorEvent: ErrorEvent | null = null;
          const diagnostics: string[] = [];

          active.on("stdout", (line) => {
            if (!line.startsWith(EVENT_PREFIX)) {
              if (line.trim()) console.log("[worker]", line);
              return;
            }
            let event: TranscriptionEvent;
            try {
              event = JSON.parse(line.slice(EVENT_PREFIX.length)) as TranscriptionEvent;
            } catch (error) {
              console.error("无法解析转写进度：" + String(error));
              return;
            }
            if (event.type === "result") resultEvent = event;
            if (event.type === "error") errorEvent = event;
            if (!settled) onEvent(event);
          });

          active.on("stderr", (line) => {
            if (!line.trim()) return;
            diagnostics.push(line);
            if (diagnostics.length > 24) diagnostics.shift();
            console.error("[qwen3-asr]", line);
          });

          active.on("exit", (exit: ExitResult) => {
            if (settled) return;
            const failure = errorEvent as ErrorEvent | null;
            const success = resultEvent as ResultEvent | null;
            if (cancelled) {
              rejectOnce(new TranscriptionServiceError("CANCELLED", "已取消转写"));
              return;
            }
            if (failure) {
              rejectOnce(new TranscriptionServiceError(failure.code, failure.message));
              return;
            }
            if (exit.code === 0 && success) {
              settled = true;
              child = null;
              fs.readFile(success.output || requestedOutput, "utf8").then(
                (text) => {
                  resolve({
                    text,
                    outputPath: success!.output || requestedOutput,
                    characters: success!.characters,
                    chunks: success!.chunks,
                    durationSec: success!.duration_sec,
                    elapsedSec: success!.elapsed_sec,
                    backend: success!.backend,
                    language: success!.language,
                    historyId: success!.historyId,
                    title: success!.title,
                    sourceType: success!.sourceType,
                    enrichment: success!.enrichment,
                  });
                },
                (error) => {
                  reject(
                    new TranscriptionServiceError(
                      "OUTPUT_READ_FAILED",
                      "转写已经完成，但读取生成的 Markdown 失败：" + String(error),
                    ),
                  );
                },
              );
              return;
            }
            console.error("[qwen3-asr] diagnostics:\n" + diagnostics.join("\n"));
            const reason = exit.error || `转写引擎意外退出（代码 ${exit.code ?? "未知"}）。`;
            rejectOnce(new TranscriptionServiceError("ENGINE_EXIT", reason));
          });
        } catch (error) {
          if (!cancelled) rejectOnce(asServiceError(error));
        }
      })();
    });

    return {
      promise,
      cancel() {
        if (settled || cancelled) return;
        cancelled = true;
        try {
          child?.kill();
        } catch {
          // The process may have exited between the check and the kill.
        }
        cancelCurrent?.(new TranscriptionServiceError("CANCELLED", "已取消转写"));
      },
    };
}

/**
 * The production service. The embedded GUI worker talks to Python over
 * newline-delimited JSON on stdout and reads only the finished file; progress
 * lines and engine diagnostics never enter the transcript.
 */
export const realService: TranscriptionService = {
  start(inputPath, outputPath, onEvent): TranscriptionRun {
    return startWorker({ kind: "file", inputPath, outputPath }, onEvent);
  },
  startUrl(url, onEvent): TranscriptionRun {
    return startWorker({ kind: "url", url }, onEvent);
  },
};

export type SettingsAction = "settings-read" | "settings-save" | "settings-clear";

export function settingsLaunch(
  entrypoint: string,
  action: SettingsAction,
  workingDirectory: string = dirname(entrypoint),
): { command: string; args: string[]; cwd: string } {
  return {
    command: "powershell.exe",
    args: [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      entrypoint,
      "-Action",
      action,
    ],
    cwd: workingDirectory,
  };
}

function runSettingsCommand(
  action: SettingsAction,
  update?: DeepSeekSettingsUpdate,
): Promise<DeepSeekSettings> {
  return new Promise<DeepSeekSettings>((resolve, reject) => {
    void (async () => {
      let child: ChildProcess | null = null;
      try {
        const { entrypoint, workingDirectory } = await findAppResources();
        const launch = settingsLaunch(entrypoint, action, workingDirectory);
        child = process.spawn(launch.command, launch.args, {
          lines: true,
          cwd: launch.cwd,
          ...(update ? { stdin: "pipe" as const } : {}),
        });
        let settings: DeepSeekSettings | null = null;
        let error: ErrorEvent | null = null;
        child.on("stdout", (line) => {
          if (!line.startsWith(EVENT_PREFIX)) return;
          try {
            const event = JSON.parse(line.slice(EVENT_PREFIX.length)) as
              | ({ type: "settings" } & DeepSeekSettings)
              | ErrorEvent;
            if (event.type === "settings") {
              const { type: _type, ...value } = event;
              settings = value;
            } else if (event.type === "error") {
              error = event;
            }
          } catch (parseError) {
            console.error("无法解析设置响应：" + String(parseError));
          }
        });
        child.on("exit", (exit) => {
          if (exit.code === 0 && settings) {
            resolve(settings);
          } else {
            const failure = error as ErrorEvent | null;
            reject(
              new TranscriptionServiceError(
                failure?.code || "SETTINGS_FAILED",
                failure?.message || exit.error || "无法读取或保存 DeepSeek 设置。",
              ),
            );
          }
        });
        if (update) {
          child.write(JSON.stringify(update));
          child.end();
        }
      } catch (error) {
        reject(
          new TranscriptionServiceError(
            "SETTINGS_FAILED",
            "无法读取或保存 DeepSeek 设置：" + (error instanceof Error ? error.message : String(error)),
          ),
        );
      }
    })();
  });
}

export const realSettingsService: DeepSeekSettingsService = {
  read: () => runSettingsCommand("settings-read"),
  save: (update) => runSettingsCommand("settings-save", update),
  clear: () => runSettingsCommand("settings-clear"),
};
