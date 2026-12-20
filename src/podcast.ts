/** Find and canonicalize a Xiaoyuzhou episode link in pasted/shared text. */
export function normalizeXiaoyuzhouUrl(text: string): string | null {
  const match = (text || "").match(
    /https?:\/\/(?:www\.)?xiaoyuzhoufm\.com\/episode\/([0-9A-Za-z]+)/i,
  );
  return match ? `https://www.xiaoyuzhoufm.com/episode/${match[1]}` : null;
}
