import { signal } from "nsh";

/**
 * Files arriving through Windows "Open with" / launching the exe with a file
 * land here before or after the UI mounts. AppView drains the queue reactively.
 */
export const pendingOpenPaths = signal<string[]>([]);

export function queueOpenPaths(paths: string[]): void {
  if (paths.length > 0) pendingOpenPaths.update((current) => [...current, ...paths]);
}

export function takePendingOpenPath(): string | null {
  const current = pendingOpenPaths();
  if (current.length === 0) return null;
  const [first, ...rest] = current;
  pendingOpenPaths.set(rest);
  return first;
}

export function nameFromLocalPath(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1);
}
