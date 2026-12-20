import { expect, test } from "nsh/test";
import { modulePathFromUrl, resourceCandidates, settingsLaunch, workerLaunch } from "./runner";

test("starts the bridge from an app-owned cwd instead of the default app-data directory", () => {
  const entry = "D:\\portable\\Wendao\\resources\\engine\\run_worker.ps1";
  const input = "C:\\Users\\demo\\Downloads\\录 音.m4a";
  const output = "C:\\Users\\demo\\Downloads\\录 音_转写.md";
  const launch = workerLaunch(entry, input, output, "D:\\portable\\Wendao\\nsh");

  expect(launch.command).toBe("powershell.exe");
  expect(launch.cwd).toBe("D:\\portable\\Wendao\\nsh");
  expect(launch.args).toContain("-File");
  expect(launch.args).toContain(entry);
  expect(launch.args).toContain(input);
  expect(launch.args).toContain(output);
  expect(launch.args).toContain("auto");
  expect(launch.cwd.toLowerCase()).not.toContain("appdata");
});

test("finds resources from both source and packaged virtual module directories", () => {
  const source = resourceCandidates("D:\\project\\wendao\\src");
  expect(source[0]).toBe("D:\\project\\wendao\\src\\resources");
  expect(source).toContain("D:\\project\\wendao\\resources");

  const packaged = resourceCandidates("D:\\portable\\Wendao-win64\\nsh\\src");
  expect(packaged).toContain("D:\\portable\\Wendao-win64\\nsh\\resources");
  expect(packaged).toContain("D:\\portable\\Wendao-win64\\resources");
});

test("launches a Xiaoyuzhou URL job with --url and no local output argument", () => {
  const entry = "D:\\portable\\Wendao\\resources\\engine\\run_worker.ps1";
  const url = "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c";
  const launch = workerLaunch(entry, "", "", "D:\\portable\\Wendao\\nsh", url);
  expect(launch.args).toContain("-Url");
  expect(launch.args).toContain(url);
  expect(launch.args).not.toContain("-InputFile");
  expect(launch.args).not.toContain("-OutputFile");
});

test("accepts both file URLs and raw Windows paths for the module location", () => {
  expect(modulePathFromUrl("d:/project/src/runner.ts")).toBe("d:/project/src/runner.ts");
  expect(modulePathFromUrl("file:///D:/project/src/runner.ts")).toContain("project");
});

test("settings actions use the same bridge without starting a transcription", () => {
  const entry = "D:\\portable\\Wendao\\resources\\engine\\run_worker.ps1";
  const launch = settingsLaunch(entry, "settings-read", "D:\\portable\\Wendao\\nsh");
  expect(launch.command).toBe("powershell.exe");
  expect(launch.args).toContain("-Action");
  expect(launch.args).toContain("settings-read");
  expect(launch.args).not.toContain("-InputFile");
  expect(launch.args).not.toContain("-Url");
});
