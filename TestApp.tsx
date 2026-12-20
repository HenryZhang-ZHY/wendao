import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { AppView } from "./src/AppView";
import { mainWindowOpen, registerDesktopLifecycle } from "./src/lifecycle";
import { fakeService, fakeSettingsService, loadFakeHistory } from "./src/test_support";

registerDesktopLifecycle();

mount(() => (
  <Window
    id="main"
    title="闻道 · 本地语音转文字"
    open={mainWindowOpen()}
    onOpenChange={({ open }) => mainWindowOpen.set(open)}
    defaultSize={{ width: 1040, height: 800 }}
  >
    <AppView service={fakeService} loadHistory={loadFakeHistory} settingsService={fakeSettingsService} />
  </Window>
));
