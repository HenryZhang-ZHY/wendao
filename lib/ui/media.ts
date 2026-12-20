/**
 * The ground a photo or a video sits on, and the ink drawn over it. Both are fixed across themes
 * and appearances: an image viewer or a caption needs the same near-black ground and white ink in
 * every theme, so they are constants rather than theme tokens. Neither is written into `theme.json`
 * or exposes a Tailwind class; `Plot`'s labels over a dark cell use the page's own `background` in
 * light and `foreground` in dark instead.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
export const MEDIA_GROUND = "oklch(0.1869 0.0151 266.766)";
export const MEDIA_INK = "oklch(1 0 0)";
