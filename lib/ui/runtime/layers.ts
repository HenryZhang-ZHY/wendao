/**
 * Stacking layers: the structure the library owns, ahead of the theme's surface roles. A theme
 * fills only the seven `SurfaceRole` values; the runtime derives the role, host and platform
 * channel from the layer (`docs/theme.md`). The table and the material ladder stay free of the
 * NSH runtime imports so build scripts can render the generated docs page from the same source.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { MacOsBackdrop } from "nsh";

import type { MaterialSpec, ShadowPart, SurfaceRole } from "../schema";
import type { MaterialHost, MaterialMode, MaterialModeOptions } from "./surfaces";

/** The eight stacking layers, in stacking order. */
export type Layer =
  | "base"
  | "sticky"
  | "chrome"
  | "dock"
  | "modal"
  | "popover"
  | "toast"
  | "tooltip";

export interface LayerSpec {
  /** Stacking order 0..7, in the order the layers are listed. */
  readonly order: number;
  /** Role on desktop (pointer): `base`/`sticky` have none. */
  readonly role: SurfaceRole | null;
  /** Role on touch: `popover` becomes a `modal` sheet; the rest match `role`. */
  readonly touchRole: SurfaceRole | null;
  readonly host: { readonly desktop: MaterialHost; readonly touch: MaterialHost };
  /** True only for `chrome`: the window frame itself, with no app content beneath it. */
  readonly windowLevel: boolean;
  /** True only for `modal`: the page waits behind a scrim. */
  readonly scrim: boolean;
  /**
   * The elevation part a floating layer's shadow expresses (documents/assertions only; a role's
   * theme spec states its own shadow): dock `md`, modal `xl`, popover `lg`, toast `lg`,
   * tooltip `sm`; `base` follows its role, the rest are `null`.
   */
  readonly shadow: ShadowPart | null;
}

/** The authoritative layer table (`docs/theme.md`, 层级与材质). */
export const LAYERS: Readonly<Record<Layer, LayerSpec>> = {
  base: {
    order: 0,
    role: null,
    touchRole: null,
    host: { desktop: "view", touch: "view" },
    windowLevel: false,
    scrim: false,
    shadow: null,
  },
  sticky: {
    order: 1,
    role: null,
    touchRole: null,
    host: { desktop: "view", touch: "view" },
    windowLevel: false,
    scrim: false,
    shadow: null,
  },
  chrome: {
    order: 2,
    role: "chrome",
    touchRole: "chrome",
    host: { desktop: "view", touch: "view" },
    windowLevel: true,
    scrim: false,
    shadow: null,
  },
  dock: {
    order: 3,
    role: "glass",
    touchRole: "glass",
    host: { desktop: "view", touch: "view" },
    windowLevel: false,
    scrim: false,
    shadow: "md",
  },
  modal: {
    order: 4,
    role: "modal",
    touchRole: "modal",
    host: { desktop: "view", touch: "view" },
    windowLevel: false,
    scrim: true,
    shadow: "xl",
  },
  popover: {
    order: 5,
    role: "overlay",
    touchRole: "modal",
    host: { desktop: "popup", touch: "view" },
    windowLevel: false,
    scrim: false,
    shadow: "lg",
  },
  toast: {
    order: 6,
    role: "overlay",
    touchRole: "overlay",
    host: { desktop: "view", touch: "view" },
    windowLevel: false,
    scrim: false,
    shadow: "lg",
  },
  tooltip: {
    order: 7,
    role: "hint",
    touchRole: "hint",
    host: { desktop: "popup", touch: "view" },
    windowLevel: false,
    scrim: false,
    shadow: "sm",
  },
};

/** Whether the OS version draws NSH `glassEffect`: iOS/macOS 26+, Android 13+ (API 33). An absent version counts as current. */
function supportsGlassEffect(platformOs: string, version: string): boolean {
  if (platformOs !== "ios" && platformOs !== "macos" && platformOs !== "android") return false;
  const major = Number.parseInt(version, 10);
  if (!Number.isFinite(major) || major <= 0) return true;
  return platformOs === "android" ? major >= 33 : major >= 26;
}

/**
 * The one ladder deciding how a surface material draws, top-down, stopping at the first hit:
 *
 * 1. `window`: the window frame (`chrome`) on macOS/Windows, when both the app declared a window
 *    material (`nsh.json`'s `window.backdrop`) and the active theme asks for one. The theme's
 *    material is not drawn: the system window material shows through with only the border.
 * 2. `glass`: `spec.glass` is set, the layer allows glass (`chrome` / `dock`) and the platform
 *    draws `glassEffect` (iOS/macOS 26+, Android 13+).
 * 3. `native`: iOS `backdropMaterial`; macOS view/popup backdrop; Windows popup Acrylic. (An
 *    iOS popup has no native popup props, so it falls to `css`.)
 * 4. `css`: web, Linux, and a Windows non-window-level view.
 * 5. `opaque`: nested in another material, terminal, Android <= 12, Windows window-level,
 *    and anything else.
 *
 * `windowLevel` is true for a surface on the window frame itself (`chrome`), with no app content
 * beneath it.
 */
function materialLadder(
  platformOs: string,
  version: string,
  host: MaterialHost,
  nested: boolean,
  windowLevel: boolean,
  glassAllowed: boolean,
  spec: MaterialSpec | null | undefined,
  options: MaterialModeOptions,
): MaterialMode {
  if (nested || options.terminal) return "opaque";
  if (
    windowLevel &&
    (platformOs === "macos" || platformOs === "windows") &&
    options.declaredWindowBackdrop !== undefined &&
    options.declaredWindowBackdrop !== "none" &&
    options.themeWindowBackdrop !== undefined &&
    options.themeWindowBackdrop !== "none"
  ) {
    return "window";
  }
  if (spec == null) return "opaque";
  if (spec.glass !== undefined && glassAllowed && supportsGlassEffect(platformOs, version)) {
    return "glass";
  }
  switch (platformOs) {
    case "ios":
      return host === "popup" ? "css" : "native";
    case "macos":
      return "native";
    case "android":
      return "opaque";
    case "windows":
      if (host === "popup") return "native";
      return host === "view" && !windowLevel ? "css" : "opaque";
    case "web":
    case "linux":
      return "css";
    default:
      return "opaque";
  }
}

/**
 * The ladder entry for one stacking layer and the host it draws in. Everything about the layer's
 * window level and glass permission comes from `LAYERS[layer]`. Internal to the theme runtime:
 * callers read `materialMode` (a layer on the run's input tier), `surface` (a role in a view) or
 * `layerSurface` (a layer with its own host).
 */
export function layerMaterialMode(
  platformOs: string,
  version: string,
  layer: Layer,
  host: MaterialHost,
  nested: boolean,
  spec: MaterialSpec | null | undefined,
  options: MaterialModeOptions,
): MaterialMode {
  const layerSpec = LAYERS[layer];
  const glassAllowed = layerSpec.role === "chrome" || layerSpec.role === "glass";
  return materialLadder(
    platformOs,
    version,
    host,
    nested,
    layerSpec.windowLevel,
    glassAllowed,
    spec,
    options,
  );
}

/**
 * Decide how a material on `place` draws. Everything about the layer's host, window level and
 * glass permission comes from `LAYERS[place]`; `options.touch` picks the touch host (default: the
 * desktop/pointer host). The runtime readers pass the run's tier.
 */
export function materialMode(
  platformOs: string,
  version: string,
  place: Layer,
  nested = false,
  spec: MaterialSpec | null | undefined = null,
  options: MaterialModeOptions = {},
): MaterialMode {
  const layer = LAYERS[place];
  const touch = options.touch ?? false;
  const host = touch ? layer.host.touch : layer.host.desktop;
  return layerMaterialMode(platformOs, version, place, host, nested, spec, options);
}

function macosMaterialName(
  layer: Layer,
  touch: boolean,
): NonNullable<MacOsBackdrop["material"]> | undefined {
  switch (layer) {
    case "chrome":
      return "sidebar";
    case "dock":
      return "hudWindow";
    case "modal":
      return "sheet";
    case "popover":
      // A touch popover is a modal sheet; on a pointer it is a menu, in a popup or in a view.
      return touch ? "sheet" : "menu";
    case "toast":
      return "popover";
    case "tooltip":
      return "toolTip";
    default:
      return undefined;
  }
}

/**
 * The macOS backdrop a layer draws when it goes native (`LAYERS`, 层级与材质), or `null` for a layer
 * without material. A popup window is not the key window, so its backdrop is asked to draw active;
 * a window-level chrome follows the window's own active state. `touch` reads the touch tier's
 * role (a touch `popover` is a modal sheet).
 */
export function macosMaterial(
  layer: Layer,
  host: MaterialHost,
  touch = false,
): MacOsBackdrop | null {
  const material = macosMaterialName(layer, touch);
  if (material === undefined) return null;
  const behindWindow = host === "popup" || layer === "chrome";
  return {
    material,
    blending: behindWindow ? "behindWindow" : "withinWindow",
    ...(host === "popup" ? { state: "active" as const } : {}),
  };
}
