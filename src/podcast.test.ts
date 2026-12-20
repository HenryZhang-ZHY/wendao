import { expect, test } from "nsh/test";
import { normalizeXiaoyuzhouUrl } from "./podcast";

test("extracts a canonical Xiaoyuzhou episode link from shared text", () => {
  const shared =
    "听这期：https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c?utm_source=wechat，聊聊拼多多";
  expect(normalizeXiaoyuzhouUrl(shared)).toBe(
    "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c",
  );
});

test("rejects other podcasts, other sites and ordinary text", () => {
  expect(normalizeXiaoyuzhouUrl("https://www.xiaoyuzhoufm.com/podcast/abc")).toBeNull();
  expect(normalizeXiaoyuzhouUrl("https://example.com/episode/660803a01519139e4f8be08c")).toBeNull();
  expect(normalizeXiaoyuzhouUrl("随便一段文字")).toBeNull();
});
