import { expect, open, test } from "nsh/test";

const audio = "file:///C:/fake/%E4%BC%9A%E8%AE%AE%E5%BD%95%E9%9F%B3.m4a";

async function desktopApp() {
  return await open("./TestApp.tsx", {
    platform: "windows",
    width: 1040,
    height: 800,
  });
}

test("opens as a focused drag-and-drop transcription desk", async () => {
  const app = await desktopApp();
  expect(app.texts()).toContain("闻道");
  expect(app.texts()).toContain("把音频或视频拖到这里");
  expect(app.texts()).toContain("配置 DeepSeek");
  expect(app.texts()).toContain("转写链接");
  expect(app.shows("id:link-input")).toBe(true);
  expect(app.shows("id:dropzone")).toBe(true);
});

test("a repeated launch brings the existing main window back to the front", async () => {
  const app = await desktopApp();
  await app.window("main").pressClose();
  await app.wait(20);
  expect(app.window("main").state()).toBeNull();
  await app.reopen();
  await app.waitFor("text:把音频或视频拖到这里", { timeout: 2000 });
  const state = app.window("main").state();
  expect(state).not.toBeNull();
  expect(state?.visible).toBe(true);
  expect(state?.focused).toBe(true);
});

test("dropping a recording shows progress, then only the converted text", async () => {
  const app = await desktopApp();
  await app.dropFiles("id:dropzone", [audio]);
  await app.waitFor("text:转写完成", { timeout: 6000 });

  expect(app.texts().some((text) => text.includes("会议录音.m4a"))).toBe(true);
  expect(app.texts().some((text) => text.includes("这是测试转写的第一段。"))).toBe(true);
  expect(app.texts().some((text) => text.includes("这是测试转写的第二段。"))).toBe(true);
  expect(app.texts().some((text) => text.includes("会议录音_转写.md"))).toBe(true);
  expect(app.texts().includes("正在转写")).toBe(false);

  await app.press("text:复制全文");
  await app.waitFor("text:已复制");
  expect(app.clipboard()).toContain("这是测试转写的第一段。");
  expect(app.clipboard()).toContain("这是测试转写的第二段。");

  await app.press("text:转写另一个文件");
  await app.waitFor("text:把音频或视频拖到这里");
});

test("a long recording exposes progress and can be cancelled", async () => {
  const app = await desktopApp();
  const uri = "file:///C:/fake/%E5%8F%96%E6%B6%88%E6%88%91.wav";
  await app.dropFiles("id:dropzone", [uri]);
  await app.waitFor("text:取消", { timeout: 2000 });
  expect(app.texts()).toContain("取消我.wav");
  expect(app.texts().some((text) => text.includes("34%"))).toBe(true);

  await app.press("text:取消");
  await app.waitFor("text:把音频或视频拖到这里", { timeout: 2000 });
  expect(app.texts()).toContain("已取消，本次没有保存文件。");
});

test("shows each paragraph as soon as it is ready and can pause or resume following", async () => {
  const app = await desktopApp();
  await app.dropFiles("id:dropzone", [audio]);
  await app.waitFor("text:这是测试转写的第一段。", { timeout: 2000 });
  await app.waitFor("text:实时转写");
  let texts = app.texts();
  expect(texts).toContain("这是测试转写的第一段。");
  expect(texts.includes("这是测试转写的第二段。")).toBe(false);
  expect(texts.includes("转写完成")).toBe(false);
  expect(app.shows("id:follow-toggle")).toBe(true);

  await app.press("text:暂停跟随");
  await app.waitFor("text:继续跟随");
  await app.press("text:继续跟随");
  await app.waitFor("text:暂停跟随");

  await app.waitUntil(
    () => app.texts().some((text) => text.includes("这是测试转写的第二段。")),
    { timeout: 5000 },
  );
  await app.waitFor("text:转写完成", { timeout: 5000 });
  texts = app.texts();
  expect(texts.some((text) => text.includes("这是测试转写的第一段。"))).toBe(true);
  expect(texts.some((text) => text.includes("这是测试转写的第二段。"))).toBe(true);
  expect(texts.includes("实时转写")).toBe(false);
  expect(texts.includes("暂停跟随")).toBe(false);
});

test("an unsupported file is rejected without leaving the drop zone", async () => {
  const app = await desktopApp();
  await app.dropFiles("id:dropzone", ["file:///C:/fake/screenshot.png"]);
  await app.waitFor("text:不支持这种文件格式。请拖入常见的音频或视频文件。");
  expect(app.texts()).toContain("把音频或视频拖到这里");
});

test("a worker error is shown in plain language and can be dismissed", async () => {
  const app = await desktopApp();
  await app.dropFiles("id:dropzone", ["file:///C:/fake/%E7%A9%BA%E9%9F%B3%E9%A2%91.mp3"]);
  await app.waitFor("text:这次没有转写成功", { timeout: 3000 });
  expect(app.texts()).toContain("空音频.mp3");
  expect(app.texts()).toContain("没有检测到可转写的语音内容。");
  await app.press("text:再试一次");
  await app.waitFor("text:把音频或视频拖到这里");
});

test("a Xiaoyuzhou link shows episode info and the converted transcript", async () => {
  const app = await desktopApp();
  await app.type(
    "id:link-input",
    "分享给你：https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c?utm_source=wechat",
  );
  await app.press("id:link-submit");
  await app.waitFor("text:转写完成", { timeout: 3000 });
  const texts = app.texts();
  expect(texts).toContain("在拼多多工作：身体在地狱，灵魂在天堂");
  expect(texts).toContain("小马宋商业观察");
  expect(texts.some((text) => text.includes("今天的主角是拼多多。"))).toBe(true);
  expect(texts.some((text) => text.includes("https://media.xyzcdn.net/lhKiDMQHaitBwQASSOq1mRWNUDNr.m4a"))).toBe(true);
  expect(texts).toContain("这是测试小宇宙节目的转写。");
  expect(texts.some((text) => text.includes("CUDA 加速"))).toBe(true);
  expect(texts).toContain("配置 DeepSeek");
  expect(texts.some((text) => text.includes("DeepSeek 已启用"))).toBe(false);
});

test("an invalid link stays on the idle screen with a useful hint", async () => {
  const app = await desktopApp();
  await app.type("id:link-input", "https://example.com/episode/not-xiaoyuzhou");
  await app.press("id:link-submit");
  await app.waitFor("text:只支持小宇宙单集链接，例如 https://www.xiaoyuzhoufm.com/episode/…");
  expect(app.texts()).toContain("把音频或视频拖到这里");
});

test("history persists in the app, opens saved text and episode notes, and can copy it", async () => {
  const app = await desktopApp();
  await app.waitFor("text:历史记录 · 2", { timeout: 2000 });
  await app.press("id:history-button");
  await app.waitFor("text:转写历史");
  let texts = app.texts();
  expect(texts).toContain("产品周会");
  expect(texts).toContain("这是保存的播客历史转写。");
  expect(texts.some((text) => text.includes("今天的主角是拼多多。"))).toBe(true);
  expect(texts.some((text) => text.includes("音频直链：https://media.xyzcdn.net/lhKiDMQHaitBwQASSOq1mRWNUDNr.m4a"))).toBe(true);

  await app.press("id:history-entry-fake-file-history");
  await app.waitFor("text:这是保存的历史会议记录。");
  texts = app.texts();
  expect(texts).toContain("C:\\Users\\demo\\Downloads\\产品周会_转写.md");
  await app.press("id:history-copy");
  await app.waitFor("text:已复制");
  expect(app.clipboard()).toBe("这是保存的历史会议记录。");

  await app.press("id:history-back");
  await app.waitFor("text:把音频或视频拖到这里");
});

test("BYOK settings save a masked DeepSeek key and enable vocabulary hints for the next link", async () => {
  const app = await desktopApp();
  await app.press("id:settings-button");
  await app.waitFor("text:DeepSeek 辅助");
  expect(app.texts()).toContain("未配置");
  await app.press("id:deepseek-save");
  await app.waitFor("text:请输入 DeepSeek API Key。");

  await app.type("id:deepseek-key-input", "sk-demo-byok-9876");
  await app.press("id:deepseek-save");
  await app.waitUntil(() => !app.shows("id:deepseek-dialog"), { timeout: 2000 });
  expect(app.texts()).toContain("DeepSeek 已开启");
  expect(app.texts().includes("DeepSeek 辅助")).toBe(false);

  await app.press("id:settings-button");
  await app.waitFor("text:DeepSeek 辅助");
  expect(app.texts().some((text) => text.includes("已保存 ••••9876"))).toBe(true);
  expect(app.texts().some((text) => text.includes("sk-demo-byok-9876"))).toBe(false);
  await app.press("text:取消");
  await app.waitUntil(() => !app.shows("id:deepseek-dialog"), { timeout: 2000 });

  await app.type("id:link-input", "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c");
  await app.press("id:link-submit");
  await app.waitFor("text:转写完成", { timeout: 3000 });
  const texts = app.texts();
  expect(texts).toContain("DeepSeek 已启用 · 8 个术语");
  expect(texts.some((text) => text.includes("于冬琪、小马宋、拼多多"))).toBe(true);
  expect(texts.some((text) => text.includes("本期讨论拼多多的组织管理"))).toBe(true);

  await app.press("id:settings-button");
  await app.waitFor("text:DeepSeek 辅助");
  await app.press("id:deepseek-clear");
  await app.waitFor("text:未配置", { timeout: 2000 });
  await app.press("text:取消");
  await app.waitUntil(() => !app.shows("id:deepseek-dialog"), { timeout: 2000 });
  await app.waitFor("text:配置 DeepSeek");
});
