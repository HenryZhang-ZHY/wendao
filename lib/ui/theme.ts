/**
 * Theme v7 runtime entry: the public reader for colors, shape, metrics, surfaces, feedback, motion
 * and control recipes (`docs/theme.md`). The sections live in `runtime/`.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */

export type {
  AccentSource,
  AnyColorKey,
  AppTheme,
  ColorExpr,
  ControlFaceRole,
  CoreColorKey,
  EdgeSpec,
  ElevationScale,
  FaceExpr,
  GlassEffectName,
  GlassRole,
  BlurMaterial,
  MaterialPreset,
  MaterialRecipe,
  MaterialSpec,
  RoleSurfaceSpec,
  SheenSpec,
  GradientSpec,
  GradientStop,
  Mode,
  ModeOrFlat,
  MotionSpringSpec,
  SpringRole,
  SlotCorner,
  SlotSize,
  SurfaceRole,
  SurfaceSpec,
  ThemeSpec,
  ThemeSwitchKind,
  Tiered,
  TimingSpec,
  ToneColorKey,
  TypeRole,
  WindowBackdrop,
  WindowContentSpec,
  WindowSpec,
} from "./schema";

export { TRANSITION_SHADERS, parseCssColorToRgba, resolveTransitionShader } from "./effects";
export { CAPSULE_RADIUS } from "./corners";

/** L1 axes. `defineTheme` expands them and does not store them on `ThemeSpec`. */
export type {
  ParadigmBorder,
  ParadigmBorderContrast,
  ParadigmBounce,
  ParadigmCorner,
  ParadigmInteraction,
  ParadigmPatch,
  ParadigmShadow,
  ParadigmSize,
  ParadigmSpeed,
  ThemeParadigm,
} from "./paradigm";
export { expandParadigm } from "./paradigm";
export { MEDIA_GROUND, MEDIA_INK } from "./media";
export { MATERIAL_FALLBACK, MATERIAL_PRESETS, fallbackOf } from "./materials";
export { resolveMaterialPreset, rgbCss, type ResolvedMaterialPreset } from "./material-resolve";

export { LAYERS, type Layer, type LayerSpec } from "./runtime/layers";

export {
  activeSpec,
  activeTheme,
  currentTheme,
  declareWindowBackdrop,
  isDark,
  selectTheme,
  terminal,
  TERMINAL_COLUMN,
  TERMINAL_GAP,
  TERMINAL_ROW,
  tier,
  windowBackdrop,
} from "./runtime/state";

export {
  alpha,
  chart,
  colors,
  identityColor,
  pairedInk,
  resolveColor,
  tints,
  type Tone,
  toneColor,
  toneTint,
} from "./runtime/colors";

export {
  buttonCorner,
  controlHeight,
  cornerCurve,
  font,
  header,
  hitTarget,
  iconSize,
  metrics,
  rounded,
  shape,
  stroke,
} from "./runtime/metrics";

export {
  EDGE_WIDTH,
  compileSurfaceLayer,
  controlFace,
  controlFaceHasEdgeLine,
  controlFaceShadow,
  faceColor,
  fillStyle,
  insetEdge,
  layerHost,
  layerIsTranslucent,
  layerRole,
  layerSurface,
  layerSurfaceBody,
  materialMode,
  type MaterialHost,
  type MaterialMode,
  outerEdge,
  type PlatformMaterialProps,
  type ResolvedControlFace,
  type ResolvedFace,
  type ResolvedSurface,
  resolveFaceExpr,
  surface,
  surfaceBody,
  type LayerSurfaceOptions,
  type SurfaceLayerName,
  type SurfaceOptions,
  surfaceBorderBottom,
  surfaceBorderWidth,
  surfaceHasEdgeLine,
  surfaceIsTranslucent,
  surfaceShadow,
  windowContentSurface,
  type WindowContentSurfaceOptions,
} from "./runtime/surfaces";

export { animate, follow, motion, type Timing } from "./runtime/motion";

export { windowChrome } from "./runtime/platform-chrome";

export {
  feedback,
  HALO_ALPHA,
  press,
  RING_SEPARATOR,
  type FocusRingOptions,
  type FocusRingValues,
} from "./runtime/feedback";

export {
  control,
  type ResolvedChoiceEdge,
  type ResolvedControlMap,
  type ResolvedEdge,
  type ResolvedSwitchEdge,
} from "./runtime/controls";
