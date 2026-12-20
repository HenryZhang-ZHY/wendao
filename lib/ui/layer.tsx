// Stacking-layer materials and the root layer registry. A component declares the layer it draws
// in (`layerMaterial`, `layerSurface`); the root registry draws registered layers in stacking
// order so a toast sits above an open dialog.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, MacOSProps, ViewStyle, WindowsProps } from "nsh";
import { signal } from "nsh";

import {
  LAYERS,
  layerSurface,
  layerSurfaceBody,
  type ResolvedSurface,
  type SurfaceLayerName,
} from "./theme";

/** An `nsh/base` popup box: the host `layerMaterial` resolves for. */
const POPUP = { host: "popup" } as const;

/** What a base popup host takes for a stacking layer: its popup platform props and its style. */
export interface LayerMaterial {
  readonly popupMacos?: MacOSProps;
  readonly popupWindows?: WindowsProps;
  readonly style: ViewStyle;
}

/**
 * The material of a stacking layer (`popover`, `modal`, `tooltip`, ...) on an `nsh/base` popup box:
 * the style of `layerSurface(layer, { host: "popup" })` plus the platform popup props
 * (`popupMacos` / `popupWindows`) its host spreads on the box. The box takes no iOS or Android
 * material, so a touch sheet (a menu's, a select's) draws the theme's CSS fallback.
 * `{ elevation: false }` takes the body without its shadow.
 */
export function layerMaterial(
  layer: SurfaceLayerName,
  options?: { readonly elevation?: boolean },
): LayerMaterial {
  const look =
    options?.elevation === false ? layerSurfaceBody(layer, POPUP) : layerSurface(layer, POPUP);
  return {
    ...(look.platformProps.macos ? { popupMacos: look.platformProps.macos } : {}),
    ...(look.platformProps.windows ? { popupWindows: look.platformProps.windows } : {}),
    style: { ...look.materialStyle },
  };
}

/**
 * The resolved surface for a content frame inside a base popup (a popover's `PopIn`): the popup
 * host carries the native popup material (`layerMaterial`), so the inner frame keeps the style and
 * glass nesting without repeating the platform props.
 */
export function layerFrameLook(layer: SurfaceLayerName): ResolvedSurface {
  const look = layerSurface(layer, POPUP);
  return { ...look, style: look.materialStyle, platformProps: {} };
}

/** Something drawn in a root layer (such as a toaster). */
type LayerDraw = () => JSX.Element;

interface LayerEntry {
  readonly id: number;
  readonly layer: SurfaceLayerName;
  readonly draw: LayerDraw;
}

let nextLayerId = 0;

// A dialog's modal layer sits above the app root, so an overlay drawn there would fall behind it.
// The newest open dialog root therefore draws the registered layers itself, inside its own layer,
// and the app-root copy stands down while it does.
const openModalRoots = signal<readonly object[]>([]);
const registeredLayers = signal<readonly LayerEntry[]>([]);

/** Tells the open dialog hosts whether this dialog root is presented. */
export function setModalRootOpen(root: object, open: boolean): void {
  const roots = openModalRoots();
  const present = roots.includes(root);
  if (open === present) return;
  openModalRoots.set(open ? [...roots, root] : roots.filter((item) => item !== root));
}

/** Whether `root` is the newest open dialog root, the one that carries the root layers. */
export function isTopModalRoot(root: object): boolean {
  return openModalRoots().at(-1) === root;
}

/** Whether a dialog layer currently covers the app root. */
export function hasModalRoot(): boolean {
  return openModalRoots().length > 0;
}

/** Registers a draw in `layer` (drawn in stacking order at the root); returns the unregister. */
export function registerLayer(layer: SurfaceLayerName, draw: LayerDraw): () => void {
  const entry: LayerEntry = { id: nextLayerId++, layer, draw };
  registeredLayers.set([...registeredLayers(), entry]);
  return () => registeredLayers.set(registeredLayers().filter((item) => item !== entry));
}

/** The registered root layers, drawn in `LAYERS[layer].order` (a toast above an open modal). */
export function Layers() {
  // Read in the JSX expression, not into a local: the body runs once, and a toaster registered
  // after the dialog opened must still draw.
  const ordered = () =>
    [...registeredLayers()].sort((a, b) => LAYERS[a.layer].order - LAYERS[b.layer].order);
  return (
    <Each of={ordered()} key={(entry: LayerEntry) => entry.id}>
      {(entry) => entry().draw()}
    </Each>
  );
}
