/**
 * Elevation, the semantic surface layers, the edge shadows they draw, and resolved faces.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { BackdropMaterial, MacOsBackdrop, ViewStyle, WindowsProps } from "nsh";
import { platform } from "nsh";

import { parseCssColorToRgba } from "../effects";
import { resolveMaterialPreset, rgbCss } from "../material-resolve";
import { fallbackOf } from "../materials";
import type {
  AnyColorKey,
  ControlFaceRole,
  ControlsSpec,
  ElevationScale,
  FaceExpr,
  MaterialSpec,
  ModeOrFlat,
  ShadowExpr,
  ShadowPart,
  SheenSpec,
  SurfaceLayer,
  SurfaceRole,
  SurfaceSpec,
  WindowBackdrop,
  WindowContentSpec,
} from "../schema";
import { colors, resolveColor, resolveTokenAliases } from "./colors";
import { LAYERS, type Layer, layerMaterialMode, macosMaterial } from "./layers";
import { resolveCorner, snapStroke, stroke } from "./metrics";
import {
  activeSpec,
  activeTheme,
  cache,
  declaredWindowBackdrop,
  isDark,
  readMode,
  terminal,
  tier,
  windowBackdrop,
} from "./state";

export { macosMaterial, materialMode } from "./layers";

/** Default edge width in points for the track/thumb edge shadow helpers: one point, on whole device pixels. */
export const EDGE_WIDTH = 1;

/** Where a material surface is drawn: in a view or a popup. */
export type MaterialHost = "view" | "popup";

/** How a material surface draws: the window material, system glass, native material, CSS blur, or its opaque fill. */
export type MaterialMode = "window" | "glass" | "native" | "css" | "opaque";

/**
 * Extra context of `materialMode`: the terminal draws none, `touch` overrides the run's input tier,
 * and the declared/theme window materials enable the `window` rung on the window frame.
 */
export interface MaterialModeOptions {
  readonly terminal?: boolean;
  readonly touch?: boolean;
  readonly declaredWindowBackdrop?: WindowBackdrop;
  readonly themeWindowBackdrop?: WindowBackdrop;
}

/** Active appearance shadow scale. */
function elevationScale(): ElevationScale {
  const m = cache();
  if (m.scale === undefined) {
    const scale = activeSpec().elevation;
    m.scale = isDark() ? scale.dark : scale.light;
  }
  return m.scale;
}

export function resolveShadow(shadow: ShadowExpr | undefined): string | undefined {
  if (shadow === undefined) return undefined;
  if (shadow === null) return "none";
  if (typeof shadow === "string") {
    if (shadow in elevationScale()) {
      return resolveTokenAliases(elevationScale()[shadow as ShadowPart] ?? "none");
    }
    return resolveTokenAliases(shadow);
  }
  const scale = elevationScale();
  const parts = shadow
    .map((part) => scale[part])
    .filter((s): s is string => typeof s === "string" && s.length > 0)
    .map((s) => resolveTokenAliases(s));
  return parts.length > 0 ? parts.join(", ") : "none";
}

export interface PlatformMaterialProps {
  ios?: { backdropMaterial: BackdropMaterial };
  macos?: { backdrop: MacOsBackdrop };
  windows?: WindowsProps;
  android?: { elevation?: number };
}

export interface ResolvedSurface {
  /**
   * The standalone style of the surface: a single-channel view stays visible without platform
   * material props (native/glass fall back to the layer's opaque background). Read
   * `materialStyle` when the view also carries the platform material props (`SurfaceFrame`,
   * `hostMaterial`, `layerMaterial`).
   */
  readonly style: ViewStyle;
  /**
   * The style of the material itself: under native/glass it is the bare material (tint when the
   * theme gives one, nothing otherwise), while `style` paints the standalone opaque fallback.
   */
  readonly materialStyle: ViewStyle;
  readonly ink: string;
  readonly platformProps: PlatformMaterialProps;
  /**
   * The semantic role the surface was resolved for (`surface(role)`, `layerSurface(layer)`); absent
   * for a layer resolved from a spec alone (`control("tabs").indicator`).
   */
  readonly role?: SurfaceRole;
  /** The control face the surface was resolved for (`controlFace(face)`); absent otherwise. */
  readonly face?: ControlFaceRole;
  /**
   * The stacking layer the surface was resolved for (`layerSurface(layer)`,
   * `layerSurfaceBody(layer)`); absent for a role in a view (`surface(role)`).
   */
  readonly layer?: SurfaceLayerName;
  /** The material this layer declares, resolved for the active appearance; `null` when it declares none. */
  readonly material: MaterialSpec | null;
  /** How the material draws in this host, or `"opaque"` when there is no material to draw. */
  readonly materialMode: MaterialMode;
}

const px = (n: number): string => (n === 0 ? "0" : `${n}px`);

/** A sheen entry as an inset `boxShadow` part: `inset 0 1px 0 <color>`. */
function sheenShadow(sheen: SheenSpec, color: string): string {
  const spread = sheen.spread ? ` ${px(sheen.spread)}` : "";
  return `inset ${px(sheen.x ?? 0)} ${px(sheen.y)} ${px(sheen.blur)}${spread} ${color}`;
}

/** The layer's role on this run's input tier (`pointer` → `role`, `touch` → `touchRole`). */
export function layerRole(layer: Layer): SurfaceRole | null {
  const spec = LAYERS[layer];
  return tier === "touch" ? spec.touchRole : spec.role;
}

/** The layer's material host on this run's input tier. */
export function layerHost(layer: Layer): MaterialHost {
  const spec = LAYERS[layer];
  return tier === "touch" ? spec.host.touch : spec.host.desktop;
}

/** The stacking layer each role paints in on a normal view (`surface(role)`). */
const HOME_LAYER: Readonly<Record<SurfaceRole, Layer>> = {
  card: "base",
  inset: "base",
  chrome: "chrome",
  glass: "dock",
  modal: "modal",
  overlay: "toast",
  hint: "tooltip",
};

/** The host a normal view runs in. */
const VIEW_HOST: MaterialHost = "view";

/** Where a surface's material draws: its stacking layer and the host that layer runs in. */
interface SurfacePlace {
  readonly layer: Layer;
  readonly host: MaterialHost;
}

export function compileSurfaceLayer(
  layer: SurfaceLayer,
  options: CompileOptions = {},
): ResolvedSurface {
  const place: SurfacePlace = {
    layer: options.role === undefined ? "base" : HOME_LAYER[options.role],
    host: VIEW_HOST,
  };
  const m = cache();
  const key = `${place.layer}|${place.host}|${options.nested ? "1" : "0"}`;
  let variants = m.layers.get(layer);
  if (variants === undefined) {
    variants = new Map();
    m.layers.set(layer, variants);
  }
  const cached = variants.get(key);
  if (cached !== undefined) return cached;
  const out = compileSurfaceLayerAt(layer, options, place);
  variants.set(key, out);
  return out;
}

/** The sides whose stroke differs from `border`, as the border colors that draw them. */
export type EdgeSides = {
  readonly borderTopColor?: string;
  readonly borderBottomColor?: string;
};

/**
 * The sides a layer states apart from `border`, as border colors. A side equal to `border` (or
 * transparent, which draws nothing) is left out.
 */
export function edgeSides(layer: SurfaceLayer): EdgeSides {
  const border = resolveColor(layer.border);
  const out: { borderTopColor?: string; borderBottomColor?: string } = {};
  const side = (expr: SurfaceLayer["borderTop"], key: "borderTopColor" | "borderBottomColor") => {
    const color = resolveColor(expr);
    if (color === null || color === "transparent" || color === border) return;
    out[key] = color;
  };
  side(layer.borderTop, "borderTopColor");
  side(layer.borderBottom, "borderBottomColor");
  return out;
}

interface CompileOptions {
  /** Draw the bevel: a top or bottom side in a color other than the border. Default `true`. */
  readonly sides?: boolean;
  /** Draw the elevation (shadow). Default `true`. */
  readonly elevation?: boolean;
  /** The role's own ink, read where the layer states none. Default `foreground`. */
  readonly ink?: AnyColorKey;
  /** The semantic role being compiled, when compiled for one. */
  readonly role?: SurfaceRole;
  /** Whether this layer sits inside another glass surface. Default `false`. */
  readonly nested?: boolean;
}

/**
 * The ink each role's content wears where the layer states no `foreground`: a card's text is the
 * card's ink, a floating face's text the popover's.
 */
const ROLE_INK: Partial<Record<SurfaceRole, AnyColorKey>> = {
  card: "card-foreground",
  overlay: "popover-foreground",
};

/** The luminosity opacity of WinUI's `AcrylicBackgroundFillColorDefaultBrush` per appearance. */
const ACRYLIC_OPACITY = { light: 0.85, dark: 0.96 } as const;

function compileSurfaceLayerAt(
  layer: SurfaceLayer,
  options: CompileOptions,
  place: SurfacePlace,
): ResolvedSurface {
  const { sides = true, elevation = true, role, nested = false } = options;
  const style: ViewStyle = {};
  const material = layer.material ?? null;
  const mode: MaterialMode = layerMaterialMode(
    platform.os,
    platform.version,
    place.layer,
    place.host,
    nested,
    material,
    {
      terminal,
      declaredWindowBackdrop: declaredWindowBackdrop(),
      themeWindowBackdrop: windowBackdrop(),
    },
  );

  const scheme = isDark() ? "dark" : "light";
  const presetName = material === null || mode !== "css" ? undefined : fallbackOf(material);
  const preset =
    presetName === undefined
      ? undefined
      : role !== undefined
        ? resolveMaterialPreset(activeTheme(), scheme, presetName, role)
        : resolveMaterialPreset(activeTheme(), scheme, presetName, undefined, layer);

  if (preset !== undefined) {
    if (preset.underlay !== undefined) {
      // The role background sits under the preset face: a gradient draws straight over it; a
      // solid fill becomes the top background layer so its alpha still composites over the underlay.
      style.backgroundColor = rgbCss(preset.underlay);
      if (preset.gradient !== undefined) {
        style.backgroundImage =
          preset.fill !== undefined
            ? `linear-gradient(${rgbCss(preset.fill)}, ${rgbCss(preset.fill)}), ${preset.gradient}`
            : preset.gradient;
      } else if (preset.fill !== undefined) {
        style.backgroundImage = `linear-gradient(${rgbCss(preset.fill)}, ${rgbCss(preset.fill)})`;
      }
    } else {
      if (preset.fill !== undefined) style.backgroundColor = rgbCss(preset.fill);
      if (preset.gradient !== undefined) style.backgroundImage = preset.gradient;
    }
    const filters: string[] = [];
    if (preset.recipe.blur > 0) filters.push(`blur(${preset.recipe.blur}px)`);
    if (preset.recipe.saturate !== undefined) {
      filters.push(`saturate(${Math.round(preset.recipe.saturate * 100)}%)`);
    }
    if (filters.length > 0) style.backdropFilter = filters.join(" ");
    if (preset.edge !== undefined) style.borderColor = rgbCss(preset.edge);
  } else if (material !== null && (mode === "glass" || mode === "native")) {
    if (material.tint !== undefined) {
      const tintColor = resolveColor(material.tint);
      if (tintColor !== null) {
        const [r, g, b, own] = parseCssColorToRgba(tintColor, 1);
        style.backgroundColor = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${own})`;
      }
    } else if (mode === "native" && platform.os === "windows") {
      // Windows' backdrop is a bare blur of what is behind the window, with no tint of its own.
      // Acrylic is that blur under the surface's own fill at the luminosity opacity of WinUI's
      // `AcrylicBackgroundFillColorDefaultBrush`, so a flyout reads near-solid as the system's.
      const fill = resolveColor(layer.background) ?? colors.background;
      const [r, g, b, own] = parseCssColorToRgba(fill, 1);
      const alpha = own * ACRYLIC_OPACITY[scheme];
      style.backgroundColor = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
    }
  } else if (mode !== "window") {
    const bg = resolveColor(layer.background);
    if (bg !== null) style.backgroundColor = bg;
  }
  if (mode !== "window" && preset === undefined && layer.gradient) {
    style.backgroundImage = resolveTokenAliases(layer.gradient);
  }
  const boxShadow = elevation && mode !== "window" ? resolveShadow(layer.shadow) : undefined;
  if (boxShadow !== undefined) style.boxShadow = boxShadow;
  if (preset === undefined || preset.edge === undefined) {
    const border = resolveColor(layer.border);
    if (border !== null) style.borderColor = border;
  }
  if (sides) Object.assign(style, edgeSides(layer));

  const platformProps: PlatformMaterialProps = {};
  if (mode !== "window" && elevation && typeof layer.elevation === "number") {
    platformProps.android = { elevation: layer.elevation };
  }
  if (material !== null && mode === "glass") {
    style.glassEffect = material.glass;
    if (material.tint !== undefined) {
      const tint = resolveColor(material.tint);
      if (tint !== null) style.glassTintColor = tint;
    }
  } else if (material !== null && mode === "native") {
    switch (platform.os) {
      case "ios": {
        platformProps.ios = { backdropMaterial: material.blur };
        // `backdropMaterial` only names the material a `backdropFilter` blur draws: without
        // one iOS draws nothing. The radius (how strongly it applies) is the fallback's.
        const fallback = resolveMaterialPreset(
          activeTheme(),
          scheme,
          fallbackOf(material),
          role,
          role === undefined ? layer : undefined,
        );
        style.backdropFilter = `blur(${Math.max(fallback.recipe.blur, 1)}px)`;
        break;
      }
      case "macos": {
        const backdrop = macosMaterial(place.layer, place.host, tier === "touch");
        if (backdrop !== null) platformProps.macos = { backdrop };
        break;
      }
      case "windows":
        platformProps.windows = { backdrop: { material: "blur" } };
        break;
    }
  }

  // Inner light.
  const sheens = mode === "window" ? [] : [...(layer.sheen ?? []), ...(preset?.sheen ?? [])];
  const lights = sheens.flatMap((s) => {
    const color = resolveColor(s.color);
    return color ? [{ s, color }] : [];
  });
  if (lights.length > 0) {
    const highlight = lights.map(({ s, color }) => sheenShadow(s, color)).join(", ");
    const existing = style.boxShadow;
    if (typeof existing === "string" && existing !== "none") {
      style.boxShadow = `${highlight}, ${resolveTokenAliases(existing)}`;
    } else {
      style.boxShadow = highlight;
    }
  }

  const presetInk = preset?.ownInk ? rgbCss(preset.ink) : undefined;
  const ink =
    presetInk ?? resolveColor(layer.foreground) ?? resolveColor(options.ink) ?? colors.foreground;
  const materialStyle: ViewStyle = style;
  const standaloneStyle: ViewStyle =
    material !== null && (mode === "glass" || mode === "native")
      ? { ...style, backgroundColor: resolveColor(layer.background) ?? colors.background }
      : style;
  return {
    style: standaloneStyle,
    materialStyle,
    ink,
    platformProps,
    material,
    materialMode: mode,
  };
}

export function mergeSurfaceSpec(spec: SurfaceSpec): SurfaceLayer {
  const m = cache();
  const cached = m.merged.get(spec);
  if (cached !== undefined) return cached;
  const mode = isDark() ? "dark" : "light";
  const merged = { ...spec, ...spec[mode] };
  m.merged.set(spec, merged);
  return merged;
}

/** Options of `surface(role, options)`. */
export interface SurfaceOptions {
  /** Whether the surface sits inside another glass surface. Default `false`. */
  readonly nested?: boolean;
}

function surfaceKey(role: SurfaceRole, options?: SurfaceOptions): string {
  return `${role}|${options?.nested ? "1" : "0"}`;
}

/** The pane layer a theme draws over the window material (`window.content`). */
export interface WindowContentSurfaceOptions {
  /** Whether the pane sits beside a sidebar and so owns the top-left corner and its edges. */
  readonly rounded?: boolean;
}

/**
 * The active theme's content-pane layer over a window material, or `null` when the theme does
 * not state one or the window material is not in effect. Only the pane's top and left edges and
 * its top-left corner are drawn, matching WinUI's NavigationView content grid.
 */
export function windowContentSurface(options: WindowContentSurfaceOptions = {}): ViewStyle | null {
  if (layerSurface("chrome").materialMode !== "window") return null;
  const content: WindowContentSpec | undefined = activeSpec().window?.content;
  if (content === undefined) return null;
  const face = resolveColor(readMode(content.face));
  if (face === null) return null;
  const rounded = options.rounded !== false;
  const corner = rounded && content.corner !== undefined ? resolveCorner(content.corner) : null;
  const edge =
    rounded && content.edge !== "none" && content.edge !== undefined
      ? resolveColor(readMode(content.edge))
      : null;
  return {
    backgroundColor: face,
    ...(corner === null ? {} : { borderTopLeftRadius: corner }),
    ...(edge === null || edge === "transparent"
      ? {}
      : {
          borderTopWidth: stroke.hairline,
          borderLeftWidth: stroke.hairline,
          borderTopColor: edge,
          borderLeftColor: edge,
        }),
  };
}

/** Options of `layerSurface(layer, options)`. */
export interface LayerSurfaceOptions extends SurfaceOptions {
  /**
   * The host the material draws in, over the layer's own host on this run's tier: `"view"` for a
   * panel an app lays in a view of its window (`ThemedSurface layer`), where a desktop `popover`
   * would otherwise take a popup window's material; `"popup"` for an `nsh/base` popup box
   * (`layerMaterial`), which takes a style and the desktop popup props but no iOS or Android
   * material, so a touch sheet of a menu or a select draws its CSS fallback, not a clear box.
   */
  readonly host?: MaterialHost;
}

function layerKey(layer: Layer, options?: LayerSurfaceOptions): string {
  return `layer:${layer}|${options?.nested ? "1" : "0"}|${options?.host ?? "own"}`;
}

/** Where a layer's material draws: on the host asked for, else on the layer's own host. */
function layerPlace(layer: Layer, options?: LayerSurfaceOptions): SurfacePlace {
  return { layer, host: options?.host ?? layerHost(layer) };
}

/** Resolve one named semantic surface (`card`, `inset`, `overlay`, `modal`, `hint`, `glass`, ...) as it draws in a normal view. */
export function surface(role: SurfaceRole, options?: SurfaceOptions): ResolvedSurface {
  const m = cache();
  const key = surfaceKey(role, options);
  const cached = m.surfaces.get(key);
  if (cached !== undefined) return cached;
  const out: ResolvedSurface = {
    ...compileSurfaceLayerAt(
      mergeSurfaceSpec(activeSpec().surfaces[role]),
      {
        ink: ROLE_INK[role],
        role,
        nested: options?.nested ?? false,
      },
      { layer: HOME_LAYER[role], host: VIEW_HOST },
    ),
    role,
  };
  m.surfaces.set(key, out);
  return out;
}

/** A stacking layer that has a role (`chrome`, `dock`, `modal`, `popover`, `toast`, `tooltip`). */
export type SurfaceLayerName = Exclude<Layer, "base" | "sticky">;

/**
 * The surface of a stacking layer (`chrome`, `dock`, `modal`, `popover`, `toast`, `tooltip`): its
 * role and host on this run's input tier, then the theme's role spec.
 */
export function layerSurface(
  layer: SurfaceLayerName,
  options?: LayerSurfaceOptions,
): ResolvedSurface {
  const role = layerRole(layer);
  if (role === null) throw new Error(`layer ${layer} has no surface role`);
  const m = cache();
  const key = layerKey(layer, options);
  const cached = m.surfaces.get(key);
  if (cached !== undefined) return cached;
  const out: ResolvedSurface = {
    ...compileSurfaceLayerAt(
      mergeSurfaceSpec(activeSpec().surfaces[role]),
      { ink: ROLE_INK[role], role, nested: options?.nested ?? false },
      layerPlace(layer, options),
    ),
    role,
    layer,
  };
  m.surfaces.set(key, out);
  return out;
}

/**
 * A stacking layer's body: its fill, edge, corner and glass without the elevation that lifts it
 * (its shadow; a glass sheen stays). What a palette laid inline on a page wears (`Command`).
 */
export function layerSurfaceBody(
  layer: SurfaceLayerName,
  options?: LayerSurfaceOptions,
): ResolvedSurface {
  const role = layerRole(layer);
  if (role === null) throw new Error(`layer ${layer} has no surface role`);
  const m = cache();
  const key = layerKey(layer, options);
  const cached = m.bodies.get(key);
  if (cached !== undefined) return cached;
  const out: ResolvedSurface = {
    ...compileSurfaceLayerAt(
      mergeSurfaceSpec(activeSpec().surfaces[role]),
      { elevation: false, ink: ROLE_INK[role], role, nested: options?.nested ?? false },
      layerPlace(layer, options),
    ),
    role,
    layer,
  };
  m.bodies.set(key, out);
  return out;
}

/**
 * A surface's body: its fill, edge, corner and glass without the elevation that lifts it (its
 * shadow; a glass sheen stays). What a palette laid inline on a page wears (`Command`), while the
 * dialog or popover that floats it wears `surface(role)` whole, so the shadow is drawn once.
 */
export function surfaceBody(role: SurfaceRole, options?: SurfaceOptions): ResolvedSurface {
  const m = cache();
  const key = surfaceKey(role, options);
  const cached = m.bodies.get(key);
  if (cached !== undefined) return cached;
  const out: ResolvedSurface = {
    ...compileSurfaceLayerAt(
      mergeSurfaceSpec(activeSpec().surfaces[role]),
      {
        elevation: false,
        ink: ROLE_INK[role],
        role,
        nested: options?.nested ?? false,
      },
      { layer: HOME_LAYER[role], host: VIEW_HOST },
    ),
    role,
  };
  m.bodies.set(key, out);
  return out;
}

function controlFaceKey(face: ControlFaceRole, options?: SurfaceOptions): string {
  return `face:${face}|${options?.nested ? "1" : "0"}`;
}

/** A control face resolved for a normal view: the same shape as `surface(role)`, plus its face name. */
export interface ResolvedControlFace extends Omit<ResolvedSurface, "role" | "face"> {
  readonly face: ControlFaceRole;
}

/**
 * Resolve one of the controls' own faces (`primary`, `raised`) as it draws in a normal view: a
 * filled primary control's face or a raised resting control's face.
 */
export function controlFace(face: ControlFaceRole, options?: SurfaceOptions): ResolvedControlFace {
  const m = cache();
  const key = controlFaceKey(face, options);
  const cached = m.surfaces.get(key);
  if (cached !== undefined) return cached as ResolvedControlFace;
  const out: ResolvedControlFace = {
    ...compileSurfaceLayerAt(
      mergeSurfaceSpec(activeSpec().controls.face[face]),
      { nested: options?.nested ?? false },
      { layer: "base", host: VIEW_HOST },
    ),
    face,
  };
  m.surfaces.set(key, out);
  return out;
}

/** A control face's shadow alone, without the sides its `borderTop` / `borderBottom` draw. */
export function controlFaceShadow(face: ControlFaceRole): ViewStyle["boxShadow"] {
  const m = cache();
  const key = `face:${face}`;
  if (m.shadows.has(key)) return m.shadows.get(key);
  const out = compileSurfaceLayerAt(
    mergeSurfaceSpec(activeSpec().controls.face[face]),
    { sides: false },
    { layer: "base", host: VIEW_HOST },
  ).style.boxShadow;
  m.shadows.set(key, out);
  return out;
}

/** Whether a control face draws a bevel: a top or bottom side in a color other than its `border`. */
export function controlFaceHasEdgeLine(face: ControlFaceRole): boolean {
  const m = cache();
  const key = `face:${face}`;
  const cached = m.edgeFlags.get(key);
  if (cached !== undefined) return cached;
  const out = Object.keys(edgeSides(mergeSurfaceSpec(activeSpec().controls.face[face]))).length > 0;
  m.edgeFlags.set(key, out);
  return out;
}

/**
 * A surface's shadow alone: its own shadow and highlight, without the sides its `borderTop` /
 * `borderBottom` draw. What a control rests in as its shade (`field.shade`, `button.shade`, ...).
 */
export function surfaceShadow(role: SurfaceRole): ViewStyle["boxShadow"] {
  const m = cache();
  if (m.shadows.has(role)) return m.shadows.get(role);
  const out = compileSurfaceLayerAt(
    mergeSurfaceSpec(activeSpec().surfaces[role]),
    { sides: false },
    { layer: HOME_LAYER[role], host: VIEW_HOST },
  ).style.boxShadow;
  m.shadows.set(role, out);
  return out;
}

/** The bottom edge a surface role states, as its resolved stroke color; `null` when it draws none. */
export function surfaceBorderBottom(role: SurfaceRole): string | null {
  const color = resolveColor(mergeSurfaceSpec(activeSpec().surfaces[role]).borderBottom);
  return color === null || color === "transparent" ? null : color;
}

/** Whether a surface draws a bevel: a top or bottom side in a color other than its `border`. */
export function surfaceHasEdgeLine(role: SurfaceRole): boolean {
  const m = cache();
  const cached = m.edgeFlags.get(role);
  if (cached !== undefined) return cached;
  const out = Object.keys(edgeSides(mergeSurfaceSpec(activeSpec().surfaces[role]))).length > 0;
  m.edgeFlags.set(role, out);
  return out;
}

/**
 * Whether a surface draws a translucent glass: its decided mode is not `opaque`. The terminal draws
 * no glass, so no surface is translucent there.
 */
export function surfaceIsTranslucent(role: SurfaceRole, options?: SurfaceOptions): boolean {
  const m = cache();
  const key = surfaceKey(role, options);
  const cached = m.translucentFlags.get(key);
  if (cached !== undefined) return cached;
  const layerSpec = mergeSurfaceSpec(activeSpec().surfaces[role]);
  const material = layerSpec.material ?? null;
  const out =
    !terminal &&
    material !== null &&
    layerMaterialMode(
      platform.os,
      platform.version,
      HOME_LAYER[role],
      "view",
      options?.nested ?? false,
      material,
      {
        declaredWindowBackdrop: declaredWindowBackdrop(),
        themeWindowBackdrop: windowBackdrop(),
      },
    ) !== "opaque";
  m.translucentFlags.set(key, out);
  return out;
}

/** Whether a stacking layer's surface draws a translucent glass: its decided mode is not `opaque`. */
export function layerIsTranslucent(
  layer: SurfaceLayerName,
  options?: { readonly nested?: boolean },
): boolean {
  const m = cache();
  const key = layerKey(layer, options);
  const cached = m.translucentFlags.get(key);
  if (cached !== undefined) return cached;
  const role = layerRole(layer);
  if (role === null) throw new Error(`layer ${layer} has no surface role`);
  const layerSpec = mergeSurfaceSpec(activeSpec().surfaces[role]);
  const material = layerSpec.material ?? null;
  const out =
    !terminal &&
    material !== null &&
    layerMaterialMode(
      platform.os,
      platform.version,
      layer,
      layerHost(layer),
      options?.nested ?? false,
      material,
      {
        declaredWindowBackdrop: declaredWindowBackdrop(),
        themeWindowBackdrop: windowBackdrop(),
      },
    ) !== "opaque";
  m.translucentFlags.set(key, out);
  return out;
}

/** Width in points for a surface border (`0` when `"transparent"` or absent, else `stroke.hairline`). */
export function surfaceBorderWidth(borderColor: string | undefined): number {
  return !borderColor || borderColor === "transparent" ? 0 : stroke.hairline;
}

/** A resolved slider/progress fill: its gradient, edge and inner highlight, and the style that paints them. */
export interface ResolvedFill {
  /** The resolved background gradient; `null` when the surface states no fill. */
  readonly gradient: string | null;
  /** The resolved edge colour; `null` when the theme draws no edge. */
  readonly edge: string | null;
  /** The resolved inner highlight shadow; `null` when the theme draws none. */
  readonly highlight: string | null;
  /** The fill's style: its gradient (and background), edge width/colour and inner highlight. */
  readonly style: ViewStyle;
}

/** Resolve the `fill` recipe: `gradient: null` keeps the primary control face's own fill. */
export function resolveFill(f: ControlsSpec["fill"]): ResolvedFill {
  const primary = controlFace("primary").style;
  const fallback =
    primary.backgroundImage ??
    (typeof primary.backgroundColor === "string"
      ? `linear-gradient(180deg, ${primary.backgroundColor} 0%, ${primary.backgroundColor} 100%)`
      : null);
  const written = readMode(f.gradient);
  const gradient = written === null ? fallback : resolveTokenAliases(written);
  // Keep the primary face's background colour under a surface gradient, as `controlFace().style` had it.
  const background =
    written === null && primary.backgroundImage && typeof primary.backgroundColor === "string"
      ? primary.backgroundColor
      : undefined;
  const edge = resolveColor(readMode(f.edge));
  const highlightSpec = readMode(f.highlight);
  const highlight = highlightSpec === "none" ? null : (resolveShadow(highlightSpec) ?? null);
  return {
    gradient,
    edge,
    highlight,
    style: {
      ...(background === undefined ? {} : { backgroundColor: background }),
      ...(gradient === null ? {} : { backgroundImage: gradient }),
      ...(edge === null ? { borderWidth: 0 } : { borderWidth: stroke.control, borderColor: edge }),
      ...(highlight === null ? {} : { boxShadow: highlight }),
    },
  };
}

/** Resolved progress/slider run fill, from the active theme's `fill` recipe. */
export function fillStyle(): ViewStyle {
  return resolveFill(activeSpec().controls.fill).style;
}

function edgeShadow(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width: number,
  inset: boolean,
): string {
  const line =
    borderColor && borderColor !== "transparent"
      ? `${inset ? "inset " : ""}0 0 0 ${snapStroke(width)}px ${borderColor}`
      : undefined;
  const shade = boxShadow && boxShadow !== "none" ? boxShadow : undefined;
  const parts = [line, shade].filter((p): p is string => p !== undefined);
  return parts.length === 0 ? "none" : parts.join(", ");
}

export function optionalEdgeShadow(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width: number,
): string | undefined {
  const resolved = edgeShadow(borderColor, boxShadow, width, true);
  return resolved === "none" ? undefined : resolved;
}

/** Hairline inset shadow line inside a track's own `boxShadow`. */
export function insetEdge(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width = EDGE_WIDTH,
): string {
  return edgeShadow(borderColor, boxShadow, width, true);
}

/** Hairline outer shadow line around a handle's `boxShadow`. */
export function outerEdge(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width = EDGE_WIDTH,
): string {
  return edgeShadow(borderColor, boxShadow, width, false);
}

/** Resolved face for a control slot (`style` when surface or color, plus resolved `backgroundColor` & `borderColor` & `ink`). */
export interface ResolvedFace {
  readonly kind: "surface" | "color";
  readonly style: ViewStyle;
  readonly color: string;
  readonly borderColor?: string;
  readonly ink?: string;
  /** Native material props, `{}` for a plain color. */
  readonly platformProps: PlatformMaterialProps;
  /** The resolved surface a `{ surface }` face names, else `null`. */
  readonly surface: ResolvedSurface | null;
}

export function resolveFaceExpr(expr: FaceExpr | "none" | null | undefined): ResolvedFace | null {
  if (expr === undefined || expr === null || expr === "none") return null;
  if (typeof expr === "object" && ("surface" in expr || "face" in expr)) {
    const s = "surface" in expr ? surface(expr.surface) : controlFace(expr.face);
    return {
      kind: "surface",
      style: s.style,
      color: (s.style.backgroundColor as string | undefined) ?? "transparent",
      borderColor: s.style.borderColor as string | undefined,
      ink: s.ink,
      platformProps: s.platformProps,
      surface: s,
    };
  }
  const color = resolveColor(expr);
  if (color === null) return null;
  return {
    kind: "color",
    style: { backgroundColor: color },
    color,
    platformProps: {},
    surface: null,
  };
}

/** A face's fill alone (`{ surface }` takes that surface's background). */
function resolveFaceFill(expr: FaceExpr | "none" | null | undefined): string | null {
  return resolveFaceExpr(expr)?.color ?? null;
}

/**
 * A face expression's fill as a CSS color, at the active appearance: `{ surface }` takes the
 * surface's background, `"none"` and `null` are `null`.
 */
export function faceColor(expr: ModeOrFlat<FaceExpr | "none">): string | null {
  return resolveFaceFill(readMode(expr));
}

/** An edge's stroke: its `borderColor` and the sides a surface states apart from it. */
export function resolveEdge(expr: FaceExpr): ({ borderColor: string } & EdgeSides) | null {
  if (typeof expr === "object" && ("surface" in expr || "face" in expr)) {
    const layer = mergeSurfaceSpec(
      "surface" in expr
        ? activeSpec().surfaces[expr.surface]
        : activeSpec().controls.face[expr.face],
    );
    return { borderColor: resolveColor(layer.border) ?? "transparent", ...edgeSides(layer) };
  }
  const color = resolveColor(expr);
  return color === null ? null : { borderColor: color };
}
