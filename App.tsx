import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { AppView } from "./src/AppView";
import { mainWindowOpen, registerDesktopLifecycle } from "./src/lifecycle";
import { realService, realSettingsService } from "./src/runner";

registerDesktopLifecycle();

mount(() => (
  <Window
    id="main"
    title="闻道 · 本地语音转文字"
    open={mainWindowOpen()}
    onOpenChange={({ open }) => mainWindowOpen.set(open)}
    defaultSize={{ width: 1040, height: 800 }}
    minSize={{ width: 760, height: 620 }}
  >
    <AppView service={realService} settingsService={realSettingsService} />
  </Window>
));
