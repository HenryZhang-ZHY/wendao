import { expect, open, test } from "nsh/test";

test("a later launch restores a closed main window instead of staying hidden", async () => {
  const app = await open("../App.tsx", { platform: "windows", width: 1040, height: 800 });
  await app.window("main").pressClose();
  await app.wait(30);
  expect(app.window("main").state()).toBeNull();
  await app.reopen();
  await app.waitFor("text:把音频或视频拖到这里", { timeout: 2000 });
  const state = app.window("main").state();
  expect(state).not.toBeNull();
  expect(state?.visible).toBe(true);
  expect(state?.focused).toBe(true);
});
