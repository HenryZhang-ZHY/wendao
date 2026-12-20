import { signal } from "nsh";
import { Application, Window } from "nsh/desktop";
import { queueOpenPaths } from "./intake";

/** Bound to <Window open={…}> so a later launch can recreate a closed window. */
export const mainWindowOpen = signal(true);

function revealMainWindow(): void {
  mainWindowOpen.set(true);
  // If the window still exists (hidden or minimized), surface it explicitly.
  setTimeout(() => Window.get("main")?.focus(), 0);
}

/**
 * NSH keeps a single-instance app alive without a visible window to receive
 * later launches. The app has to surface its own window when that happens.
 */
export function registerDesktopLifecycle(): void {
  Application.on("openFiles", ({ paths }) => {
    queueOpenPaths(paths);
    revealMainWindow();
  });
  Application.on("reopen", revealMainWindow);
  Application.on("secondInstance", revealMainWindow);
}
