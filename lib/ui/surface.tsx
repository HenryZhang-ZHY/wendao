// What a section's surface looks like: the flat section finish, a themed surface and the
// renderer of its material, the backdrop blur band, and the inset track a toolbar sits in.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { AccessibilityRole, JSX, StyleProp, ViewProps, ViewStyle } from "nsh";
import { context, split, untracked, View } from "nsh";
import { titleBar } from "nsh/desktop";

import {
  CAPSULE_RADIUS,
  colors,
  control,
  controlFace,
  layerSurface,
  rounded,
  shape,
  stroke,
  surface,
  surfaceBody,
  surfaceBorderWidth,
  terminal,
  TERMINAL_COLUMN,
  TERMINAL_GAP,
  TERMINAL_ROW,
  type ControlFaceRole,
  type ResolvedSurface,
  type SurfaceLayerName,
  type SurfaceRole,
} from "./theme";
import { lookClasses } from "./look";
import { density } from "./sizes";

/**
 * How far a panel's scrolling body reaches past its content on every side: the scroll view's clip
 * edge sits this far outside the content, so a control at the edge keeps its shadow, its border and
 * its focus ring (a raised stepper button at a sheet's side). The content stays where it was: the
 * body's margin takes the room back and its content's padding gives it again. 0 in the terminal,
 * whose cells draw no shadows.
 */
export const BODY_BLEED = terminal ? 0 : 8;

/**
 * How many points content pinned to a window edge clears the hidden title bar's area: the bar's
 * height on `top` and `bottom` whenever it has one, and on `left` or `right` only when the
 * window's controls sit at that end. All 0 off the desktops, with a system title bar, in full
 * screen or in the terminal.
 */
export function titleBarInset(edge: "top" | "bottom" | "left" | "right"): number {
  const bar = titleBar();
  const height = bar.height > 0 ? bar.height : 0;
  if (height === 0) return 0;
  if (edge === "left") return bar.left > 0 ? height : 0;
  if (edge === "right") return bar.right > 0 ? height : 0;
  return height;
}

/** Options of `cardSurface`. */
interface CardSurfaceOptions {
  /** Padded as a `Card`'s content (`density.pad`: 14 with a pointer, 16 on
   * a touch screen): rows (`listRow`) need it, their hover fill reaching
   * into it. Space other content with a `gap` (`density.gap`). */
  padded?: boolean;
  /** The corner radius (default `shape.container`). */
  corner?: number;
  /** Draw the card's shadow (`surface("card")`); `false` keeps the body alone
   * where a host clips its content (`surfaceBody("card")`). */
  elevation?: boolean;
  /** In the terminal, draw the boxed section finish (its edge and the cell
   * padding around content); `false` keeps the card face alone. */
  terminalBox?: boolean;
}

/**
 * The flat surface a section's content sits on (a card's): the card finish
 * (`surface("card")`: its fill, edge and shadow), one hairline edge and the
 * container corners (`shape.container`). In the terminal a border whose row
 * and column on each side the padding fills out, so the content starts one
 * Cell inside it. Spread it into a view's `style`, then add the layout
 * (`overflow: "hidden"` for content that reaches its edges).
 */
export function cardSurface(o?: CardSurfaceOptions): ViewStyle {
  if (terminal && o?.terminalBox !== false) {
    return {
      borderWidth: stroke.hairline,
      borderColor: colors.border,
      paddingVertical: TERMINAL_ROW - 1,
      paddingHorizontal: 2 * TERMINAL_COLUMN - 1,
    };
  }
  const card = (o?.elevation === false ? surfaceBody("card") : surface("card")).style;
  return {
    ...card,
    ...rounded(o?.corner ?? shape.container),
    borderWidth: surfaceBorderWidth(card.borderColor as string | undefined),
    ...(o?.padded ? { padding: density.pad } : {}),
  };
}

/** The Tailwind radius steps a bare `rounded-*` names, in points. The theme's `md`, `lg` and
 * `xl` steps read its radius tokens instead, so they are not listed here. */
const RADIUS_STEP: Record<string, number> = {
  none: 0,
  xs: 2,
  sm: 4,
  "2xl": 16,
  "3xl": 24,
};

/** NSH's rem, in points: `rounded-[0.5rem]` is 8. */
const REM_POINTS = 16;

/** The corners a `rounded-*` side prefix names, in corner order (top-left first). */
const RADIUS_SIDES: Record<string, readonly number[]> = {
  t: [0, 1],
  r: [1, 2],
  b: [2, 3],
  l: [0, 3],
  tl: [0],
  tr: [1],
  br: [2],
  bl: [3],
  s: [0, 3],
  e: [1, 2],
  ss: [0],
  se: [1],
  ee: [2],
  es: [3],
};

/** The radius a `rounded-*` value names, or `undefined` for one this library does not read. */
function classRadius(value: string): number | undefined {
  if (value === "full") return CAPSULE_RADIUS;
  if (value === "md" || value === "(--radius)" || value === "(--radius-md)") return shape.control;
  if (value === "lg" || value === "(--radius-lg)") return shape.container;
  if (value === "xl" || value === "(--radius-xl)") return shape.modal;
  if (value.startsWith("[") && value.endsWith("]")) {
    const raw = value.slice(1, -1);
    const rem = raw.endsWith("rem");
    const points = Number(raw.replace(/(?:px|rem)$/, "")) * (rem ? REM_POINTS : 1);
    return raw !== "" && Number.isFinite(points) ? points : undefined;
  }
  return RADIUS_STEP[value];
}

/**
 * The corner radii a frame's Tailwind `class` and `classList` draw. A later class wins and a
 * variant (`hover:rounded-*`) states no resting corner. `style` still wins over these: a frame
 * lays this before its own style.
 */
export function classCornerStyle(
  className?: string | null,
  classList?: Record<string, boolean | null | undefined>,
): ViewStyle | undefined {
  const corners: (number | undefined)[] = [undefined, undefined, undefined, undefined];
  let stated = false;
  const read = (name: string) => {
    if (name.includes(":")) return;
    if (name === "rounded") {
      for (let i = 0; i < corners.length; i++) corners[i] = shape.control;
      stated = true;
      return;
    }
    const match = /^rounded(?:-(tl|tr|br|bl|ss|se|ee|es|t|r|b|l|s|e))?-(.+)$/.exec(name);
    if (!match) return;
    const radius = classRadius(match[2]!);
    if (radius === undefined) return;
    const sides = match[1] ? RADIUS_SIDES[match[1]] : [0, 1, 2, 3];
    if (!sides) return;
    for (const side of sides) corners[side] = radius;
    stated = true;
  };
  for (const name of className?.split(/\s+/) ?? []) if (name) read(name);
  for (const [name, on] of Object.entries(classList ?? {})) if (on) read(name);
  if (!stated) return undefined;
  // physical: the corner classes name the screen's physical corners, not reading sides.
  const style: ViewStyle = {};
  if (corners[0] !== undefined) style.borderTopLeftRadius = corners[0];
  if (corners[1] !== undefined) style.borderTopRightRadius = corners[1];
  if (corners[2] !== undefined) style.borderBottomRightRadius = corners[2];
  if (corners[3] !== undefined) style.borderBottomLeftRadius = corners[3];
  return style;
}

/**
 * Whether the frame being made sits inside a glass frame (`SurfaceFrame`).
 * The value is a reader, so a frame that only learns it is nested reads it when it draws.
 */
const GlassContext = context<() => boolean>(() => false);

/** The look a frame actually draws. Glass is drawn once: a frame inside another glass frame keeps
 * its fill, gradient, edge, corner and shadow, and its glass drops to opaque (`materialMode` with
 * `nested`).
 */
function drawnSurface(look: ResolvedSurface, nested = false): ResolvedSurface {
  if (!nested || look.material === null) return look;
  if (look.layer !== undefined) return layerSurface(look.layer, { nested: true });
  if (look.role === undefined) return look;
  return surface(look.role, { nested: true });
}

/** What a host view of a surface takes: its style and its platform material props. */
interface HostMaterial {
  /** Fill, edge, shadow, corners and backdrop. */
  readonly style: ViewStyle;
  /** Platform props to spread on the host view (`ios`, `macos`, `windows`, `android`). */
  readonly props: ResolvedSurface["platformProps"];
}

/**
 * The material a host view carries: one read for the style a view paints and the platform props
 * its native renderer needs. The fill stays: under a platform material it is the low-alpha base the
 * theme chose, and where the platform draws nothing (a Windows backdrop in an opaque window) it is
 * the surface.
 */
export function hostMaterial(look: ResolvedSurface, nested = false): HostMaterial {
  const drawn = drawnSurface(look, nested);
  return { style: { ...drawn.materialStyle }, props: drawn.platformProps };
}

/** Props of `SurfaceFrame`: every view prop, plus the surface to paint. */
interface SurfaceFrameProps extends Omit<ViewProps, "children"> {
  /** The resolved surface to paint (`surface(role)`). */
  readonly look: ResolvedSurface;
  /** Content drawn in the surface. Read once. */
  readonly children?: JSX.Element;
}

/**
 * The one renderer of a resolved surface. The fill, edge, blur, platform material and outer shadow
 * sit on the frame. A frame inside another glass frame draws its opaque fill only (`materialMode`). The
 * outer node and the children's parent stay put when the theme changes.
 */
export function SurfaceFrame(props: SurfaceFrameProps) {
  const [, rest] = split(props, ["look", "children"]);
  // Whether the frame around this one is glass; read before this frame provides its own.
  const parent = GlassContext();
  const look = () => drawnSurface(props.look, parent());
  const ownsGlass = untracked(() => props.look.material !== null);
  const inside = () => ownsGlass || parent();
  // A nested glass frame draws the opaque fill instead of the outer tinted one, even when the
  // caller passed the surface's own style (which still carries the glass tint and blur). Read
  // when the frame draws, not in the body: the parent frame's provider is set only then.
  const frameStyle = () => {
    if (props.look.material === null || !parent()) return rest.style;
    const resolved = look();
    const baseStyle = Array.isArray(rest.style)
      ? [...rest.style]
      : rest.style != null
        ? [rest.style]
        : [];
    return [
      ...baseStyle,
      {
        backgroundColor: resolved.materialStyle.backgroundColor,
        backdropFilter: resolved.materialStyle.backdropFilter,
        glassEffect: resolved.materialStyle.glassEffect,
        glassTintColor: resolved.materialStyle.glassTintColor,
      },
    ];
  };
  return (
    <GlassContext.Provider value={inside}>
      <View
        ios={look().platformProps.ios}
        macos={look().platformProps.macos}
        windows={look().platformProps.windows}
        android={look().platformProps.android}
        {...rest}
        style={frameStyle()}
      >
        {props.children}
      </View>
    </GlassContext.Provider>
  );
}

/**
 * The material a quiet button or toggle wears: the theme's face of its `secondary` or `outline`
 * variant, or of its on state. `null` for the filled and destructive variants, a bare one at
 * rest, a disabled one, and a face with no surface of its own.
 */
export function buttonMaterial(
  variant: string,
  on: boolean,
  disabled: boolean,
): ResolvedSurface | null {
  if (disabled || variant === "default" || variant === "destructive") return null;
  const button = control("button");
  if (on) return button.pressed.face?.surface ?? null;
  if (variant === "outline") return button.outline.resolvedFace?.surface ?? null;
  if (variant === "secondary") return button.secondary.face?.surface ?? null;
  return null;
}

/** The in-flow surface roles (`card`, `inset`: on the page, not in a stacking layer). */
export type ViewSurfaceRole = Exclude<
  SurfaceRole,
  "chrome" | "glass" | "modal" | "overlay" | "hint"
>;

/**
 * Props of `ThemedSurface`: every view prop, naming either a role in the flow (`role`) or a
 * stacking layer (`layer`). The view's accessibility role is `accessibilityRole`, since `role` is
 * already the surface's own.
 */
export type ThemedSurfaceProps = Omit<ViewProps, "role" | "style" | "children"> &
  (
    | {
        /** Semantic surface the view paints (`surface(role)`), one of the in-flow roles. */
        readonly role: ViewSurfaceRole;
        readonly layer?: never;
        readonly face?: never;
      }
    | {
        /** Stacking layer the view paints (`layerSurface(layer)`). */
        readonly layer: SurfaceLayerName;
        readonly role?: never;
        readonly face?: never;
      }
    | {
        /** Control face the view paints (`controlFace(face)`). */
        readonly face: ControlFaceRole;
        readonly role?: never;
        readonly layer?: never;
      }
  ) & {
    /** What the view is for assistive technologies (a view's `role`). */
    readonly accessibilityRole?: AccessibilityRole | null;
    /** Style laid over the surface's own style. */
    readonly style?: StyleProp<ViewStyle>;
    /** Content drawn in the surface. Read once and passed to whichever view paints it. */
    readonly children?: JSX.Element;
  };

/** A view painted with one surface (`SurfaceFrame`), named by an in-flow `role` or a `layer`. */
export function ThemedSurface(props: ThemedSurfaceProps) {
  const [, rest] = split(props, [
    "role",
    "layer",
    "face",
    "accessibilityRole",
    "style",
    "children",
  ]);
  const look = () =>
    props.layer !== undefined
      ? layerSurface(props.layer, { host: "view" })
      : props.face !== undefined
        ? controlFace(props.face)
        : surface(props.role!);
  // The frame follows the role or layer across theme switches. Read it in the JSX expressions, not
  // into a local: a local snapshot keeps the first look after a theme or appearance change. Children
  // stay inline so a nested frame reads the glass provider around them, not the default.
  return (
    <SurfaceFrame
      {...rest}
      look={look()}
      role={props.accessibilityRole ?? undefined}
      style={[look().materialStyle, props.style ?? null]}
    >
      {props.children}
    </SurfaceFrame>
  );
}

/** Options of `ProgressiveBlur`. */
export interface ProgressiveBlurOptions {
  /** Which edge stays sharp. Default `top`. */
  readonly edge?: "top" | "bottom";
  /** Backdrop blur radius in points. Default 20. */
  readonly blur?: number;
  /** Where the mask reaches transparent, as a fraction of the bar. Default 0.68. */
  readonly fadeStop?: number;
}

/**
 * A backdrop blur that fades off one edge: NSH `backdropFilter: blur()` masked by a linear
 * gradient. The mask is opaque at the edge and clear by `fadeStop`, so content under the far
 * side stays sharp. Colors in the gradient are mask coverage, not paint.
 */
function progressiveBlurStyle(options?: ProgressiveBlurOptions): ViewStyle {
  const edge = options?.edge ?? "top";
  const blur = options?.blur ?? 20;
  const fadeStop = Math.round((options?.fadeStop ?? 0.68) * 100);
  // color: mask coverage (opaque at the edge), not a paint
  const mask = `linear-gradient(${edge === "bottom" ? "to top" : "to bottom"}, black 0%, transparent ${fadeStop}%)`;
  return {
    backdropFilter: `blur(${blur}px)`,
    maskImage: mask,
  };
}

/** Props of `ProgressiveBlur`. */
export interface ProgressiveBlurProps extends ProgressiveBlurOptions {
  readonly class?: string;
  readonly style?: StyleProp<ViewStyle>;
  /** The band's test id. */
  readonly testID?: string;
}

/**
 * A non-interactive band of `progressiveBlurStyle` along the top (or bottom) of the nearest
 * positioned ancestor. The terminal draws nothing: a blur there has no backdrop to sample.
 * `style` covers the default band (64 points, pinned to `start` and `end`).
 */
export function ProgressiveBlur(props: ProgressiveBlurProps) {
  if (terminal) return null;
  return (
    <View
      class={props.class}
      testID={props.testID}
      style={[
        {
          pointerEvents: "none",
          position: "absolute",
          start: 0,
          end: 0,
          height: 64,
          ...(props.edge === "bottom" ? { bottom: 0 } : { top: 0 }),
          ...progressiveBlurStyle({ edge: props.edge, blur: props.blur, fadeStop: props.fadeStop }),
        },
        props.style ?? null,
      ]}
    />
  );
}

/** Options of `toolbarTrack`. */
interface ToolbarTrackOptions {
  /** A column of tools (a `Toolbar`'s `axis="vertical"`). */
  vertical?: boolean;
}

/**
 * The inset track a toolbar or a `ToggleGroup` sits in: its tools in a row
 * (a column when `vertical`) 2 points apart, 3 points inside its edge, on
 * the inset with a hairline edge. A terminal sets each tool as its label
 * two columns apart and wraps a row too narrow for them.
 */
export function toolbarTrack(o?: ToolbarTrackOptions): ViewStyle {
  return {
    flexDirection: o?.vertical ? "column" : "row",
    alignItems: o?.vertical && terminal ? "flex-start" : "center",
    gap: terminal ? TERMINAL_GAP : 2,
    flexWrap: terminal && !o?.vertical ? "wrap" : undefined,
    padding: 3,
    ...rounded(control("toolbar").track.corner),
    ...control("toolbar").track.style,
  };
}

/**
 * A dialog that is a page rather than a card in the middle of the window: it fills what the
 * `nsh/base` dialog gives it, over the page's fill, and takes the card's edge, radius, shadow,
 * padding, width and height cap off (it fills the window) — the content is laid out as a page.
 *
 * `DialogContent` wears it by itself for `systemPresentation`, which draws no card at all; the app
 * does not pass it. A dialog of the library's own that owns its whole surface on every platform — a
 * lightbox, a full-screen editor — wears the two halves itself, `boxStyle` and `class`. `fill` is
 * the page's own ground: the window's fill unless the page paints one (`"transparent"` over an
 * image viewer's ground).
 */
export function dialogPage(fill: ViewStyle["backgroundColor"] = colors.background): {
  /** The page's fill, no edge, no corners: the card's classes, over its look's. */
  class: string;
  /** Where the page fills the window: the box's style (`boxStyle`). */
  style: ViewStyle;
} {
  const page = lookClasses({
    borderWidth: 0,
    borderColor: "transparent",
    borderRadius: 0,
    boxShadow: "none",
    ...(terminal ? {} : { backgroundColor: fill }),
  });
  return {
    class: page.class,
    style: {
      flex: 1,
      margin: 0,
      // Over a card's width and height cap.
      width: "100%",
      maxWidth: "100%",
      maxHeight: "100%",
      padding: 0,
      gap: 0,
      ...page.rest,
    },
  };
}
