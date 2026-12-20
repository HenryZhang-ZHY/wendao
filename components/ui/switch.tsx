// A switch: the look (`switchLook`) and the `Switch` that wears it.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, ViewStyle } from "nsh";
import { reduceMotion, split, View } from "nsh";
import { Switch as BaseSwitch, type SwitchProps as BaseSwitchProps } from "nsh/base";

import {
  alpha,
  colors,
  control,
  feedback,
  hitTarget,
  motion,
  stroke,
  surfaceShadow,
  terminal,
  TERMINAL_COLUMN,
  TERMINAL_ROW,
  controlFace,
  controlFaceShadow,
} from "../../lib/ui/theme";
import { choiceInvalidFocus } from "../../lib/ui/choice";
import { disabledFadeClass } from "../../lib/ui/feedback";
import { joinFieldState, useFieldControl } from "../../lib/ui/field-state";
import { selectionHaptic } from "../../lib/ui/haptics";
import { inkClass, joinClass, lookClasses } from "../../lib/ui/look";
import { cssMotion } from "../../lib/ui/motion";
import {
  baseChange,
  createControllable,
  inputSource,
  type ChangeDetails,
  type ChangeReport,
} from "../../lib/ui/state";
import { AsText, read, type Live } from "../../lib/ui/utils";

/**
 * A switch's size: `sm` draws the compact thumb and track (`smallWidth`, `smallHeight`,
 * `thumbSmallWidth`, `thumbSmallHeight`), `md` the theme's standard ones, and `lg` one step
 * above (the md-to-sm difference continued symmetrically; themes state no large switch).
 * Desktop vs touch scales come from the active input `tier`.
 */
export type SwitchSize = "sm" | "md" | "lg";

/** Why a switch changed: a press on its label. */
export type SwitchChangeReason = "itemPress";

/**
 * `nsh/base`'s Switch in the look of `switchLook`. Every base prop passes through; `trackClass` and
 * `trackStyle` go over the track's, and `thumbClass` and `thumbStyle` over the thumb's face inside
 * its travel. A string child is the label.
 */
export type SwitchProps = Omit<BaseSwitchProps, "children" | "checked" | "onChange"> & {
  /** The id a `Label htmlFor` or a `FieldLabel` uses to activate this switch. */
  id?: string;
  /** Compact (`sm`), standard (`md`), or large (`lg`) geometry across both pointer and touch
   * tiers. `lg` continues the md-to-sm step symmetrically (no theme states a large switch).
   * @default "md"
   */
  size?: SwitchSize;
  /** A string is the label; anything else is drawn as given. */
  children?: string | JSX.Element;
  /** Content inside the thumb, drawn in its ink and carried with it as the switch changes. A
   * string is drawn as text; anything else is drawn as given, with the switch's `group-*` state
   * available for styling. */
  thumbContent?: string | JSX.Element;
  /** On (controlled). Leave it out and the switch keeps its own state, from `defaultChecked`. */
  checked?: boolean;
  /** On at first, while `checked` is not set.
   * @default false
   */
  defaultChecked?: boolean;
  /**
   * Runs when the switch wants to change: a press, a label press, a form reset or a controller.
   * The switch reports before it commits its own value, so `details.cancel()` keeps the old one
   * while `checked` is not set.
   * `details.reason` is `"itemPress"` when its label is pressed, and `"none"` when only
   * `nsh/base` reported the change (the switch's own press, a key, a controller).
   */
  onCheckedChange?: (checked: boolean, details: ChangeDetails<SwitchChangeReason>) => void;
  /** Rejected by the app, or by a wrapping `Field`: the track's edge and focus ring take the danger tone.
   * @default false
   */
  invalid?: boolean;
};

/**
 * A switch. Alone (no children) it takes `switchHitSlop`, so a finger gets 44 points; with
 * children it is a row with its label, and the row is the target. The children are read where the
 * switch is drawn, so a label that arrives or leaves after mount moves the switch between the two.
 */
export function Switch(props: SwitchProps) {
  const [, rest] = split(props, [
    "id",
    "class",
    "size",
    "invalid",
    "checked",
    "defaultChecked",
    "onCheckedChange",
    "children",
    "thumbContent",
    "trackClass",
    "trackStyle",
    "thumbClass",
    "thumbStyle",
    "hitSlop",
    "focusVisibleStyle",
    "disabledStyle",
    "accessibilityLabel",
  ]);
  const size = () => props.size ?? "md";
  const field = joinFieldState({
    invalid: () => !!props.invalid,
    disabled: () => !!props.disabled,
  });
  // The shell owns the value as well, so an uncontrolled `<Switch />` flips like a controlled one.
  const state = createControllable<boolean, SwitchChangeReason>({
    get value() {
      return props.checked;
    },
    defaultValue: props.defaultChecked ?? false,
    get onValueChange() {
      return props.onCheckedChange;
    },
  });
  const checked = () => state.value();
  const report = (next: boolean, details: ChangeReport<SwitchChangeReason>) => {
    if (field.disabled()) return;
    if (checked() !== next) selectionHaptic();
    state.setValue(next, details);
  };
  const change: NonNullable<BaseSwitchProps["onChange"]> = (event) => {
    report(event.checked, baseChange());
  };
  const fieldControl = useFieldControl(props, {
    press: () => report(!checked(), { reason: "itemPress", source: inputSource() }),
  });
  const look = switchLook(checked, {
    size: () => props.size,
    disabled: field.disabled,
    disabledSurface: props.disabledStyle == null,
    invalid: field.invalid,
  });
  return (
    <>
      {(() => {
        // Read once, here where the switch and its label are drawn (`button.tsx` reads in the same
        // shape): the read is what the row below is built from, so a label added or dropped after
        // mount rebuilds it — the hit slop and the ring follow, instead of being fixed at mount.
        const kids = props.children;
        const alone = kids == null;
        const ring = () =>
          choiceInvalidFocus(
            field.invalid() && !field.disabled(),
            alone ? switchFocusStyle(size()) : feedback.focusRing(),
          );
        return (
          <BaseSwitch
            {...rest}
            // The switch is the thumb's `group`: the pointer over the label grows it as over the track.
            class={joinClass(
              [
                "group",
                inkClass(colors.foreground),
                lookClasses(ring(), "focus-visible").class,
                disabledFadeClass(),
              ]
                .filter(Boolean)
                .join(" "),
              props.class,
            )}
            thumb={
              <View class={look.thumbXClass} style={look.thumbXStyle}>
                <View
                  class={joinClass(look.thumbFaceClass, props.thumbClass)}
                  style={[look.thumbFaceStyle, props.thumbStyle ?? null]}
                >
                  {props.thumbContent == null ? null : <AsText>{props.thumbContent}</AsText>}
                </View>
              </View>
            }
            checked={checked()}
            onChange={change}
            disabled={field.disabled()}
            accessibilityLabel={fieldControl.label()}
            accessibilityDescribedBy={fieldControl.describedBy()}
            hitSlop={props.hitSlop ?? (alone ? switchHitSlop(size()) : undefined)}
            focusVisibleStyle={[lookClasses(ring()).rest, props.focusVisibleStyle ?? null]}
            disabledStyle={props.disabledStyle ?? null}
            trackClass={joinClass(look.trackClass, props.trackClass)}
            trackStyle={[look.trackStyle, props.trackStyle ?? null]}
            thumbClass={look.thumbClass}
            thumbStyle={look.thumbStyle}
          >
            {alone ? null : <AsText>{kids}</AsText>}
          </BaseSwitch>
        );
      })()}
    </>
  );
}

/** A switch's track and thumb, in points. */
interface SwitchGeometry {
  /** The track's outer width. */
  width: number;
  /** The track's outer height. */
  height: number;
  /** The track's border, on every side. */
  border: number;
  /** The track's padding, between its border and the thumb, on every side. */
  inset: number;
  /** The thumb's diameter (or width when oval). */
  thumb: number;
  /** The thumb's height when oval (defaults to `thumb` for a circular thumb). */
  thumbHeight?: number;
}

/** Distance from the track's inner border edge to the thumb's leading and top edges. */
const thumbOffset = (g: SwitchGeometry, border: number = g.border): number =>
  (g.height - (g.thumbHeight ?? g.thumb)) / 2 - border;

/**
 * How far the thumb travels from off to on. Off, it rests at the start of the
 * track's content box, `border + inset` from the leading edge; on, it must
 * end the same `border + inset` from the trailing edge. So it travels the
 * width less the thumb and that gap at both ends.
 */
const thumbTravel = (g: SwitchGeometry): number => g.width - 2 * (g.border + g.inset) - g.thumb;

/**
 * How far presses count past a switch whose track makes up its height, so a
 * finger gets `size.hit` points on each axis without the track looking
 * bigger.
 */
function switchSlop(
  g: SwitchGeometry,
  hit: number,
): {
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  const v = Math.max(0, (hit - g.height) / 2);
  const h = Math.max(0, (hit - g.width) / 2);
  return { top: v, bottom: v, left: h, right: h };
}

/** Options accepted by {@link switchLook}. */
interface SwitchLookOptions {
  /** Switch size (`sm`, `md` or `lg`, reactive or static). */
  size?: Live<SwitchSize | undefined>;
  /** Whether the switch is disabled (either a boolean or reactive getter). */
  disabled?: Live<boolean>;
  /**
   * Whether the theme's disabled surface (`feedback.disabled`) replaces the track and thumb when
   * disabled. Defaults to true; set false when an enclosing row (such as `listRow`) already dims the
   * whole row.
   */
  disabledSurface?: boolean;
  /** Rejected by the app: the track's edge takes the danger tone. */
  invalid?: Live<boolean>;
}

/** The props `switchLook` gives a `Switch`. */
interface SwitchLook {
  /** Mirrors the track right to left, so the thumb rests at the start there. */
  readonly trackClass: string;
  readonly trackStyle: ViewStyle;
  /** The thumb's outer box: where it sits and travels. Its layers read the switch's `group`. */
  readonly thumbClass: string;
  readonly thumbStyle: ViewStyle;
  /** The thumb's width feedback layer, inside the travel. */
  readonly thumbXClass: string;
  readonly thumbXStyle: ViewStyle;
  /** The thumb's height, press-opacity and paint layer, carrying its content. */
  readonly thumbFaceClass: string;
  readonly thumbFaceStyle: ViewStyle;
}

/** A switch's geometry with every number its states need, resolved for this tier. */
interface ResolvedSwitchGeometry extends SwitchGeometry {
  /** The thumb's height, where a theme states one apart from its width. */
  readonly thumbHeight: number;
  readonly onBorder: number;
  readonly onThumbWidth: number;
  readonly onThumbHeight: number;
  readonly thumbPressWidth: number;
  readonly thumbPressHeight: number;
  readonly thumbHoverWidth: number;
  readonly thumbHoverHeight: number;
  /** The thumb's opacity while held (1: it stays opaque). */
  readonly thumbPressOpacity: number;
}

/**
 * The track and thumb of a size: the theme's `switch` recipe at this tier, or the terminal's own —
 * a shell's switch is its grid's, whatever the theme says. A small switch scales the thumb's press
 * by the thumb's own shrink, so a theme whose small thumb is its thumb keeps its feedback. `lg`
 * continues the md-to-sm difference symmetrically for width, height and thumb, because the
 * recipe has no large step; the thumb feedback ratios then scale with its thumb.
 */
function geometry(size: SwitchSize): ResolvedSwitchGeometry {
  if (terminal) return terminalGeometry();
  const look = control("switch");
  const small = size === "sm";
  const large = size === "lg";
  const step = (base: number, compact: number) => base + (base - compact);
  const thumb = small
    ? look.thumbSmallWidth
    : large
      ? step(look.thumbWidth, look.thumbSmallWidth)
      : look.thumbWidth;
  const thumbHeight = small
    ? look.thumbSmallHeight
    : large
      ? step(look.thumbHeight, look.thumbSmallHeight)
      : look.thumbHeight;
  const ratioW = thumb / look.thumbWidth;
  const ratioH = thumbHeight / look.thumbHeight;
  const border = look.edge.off;
  const height = small
    ? look.smallHeight
    : large
      ? step(look.height, look.smallHeight)
      : look.height;
  return {
    width: small ? look.smallWidth : large ? step(look.width, look.smallWidth) : look.width,
    height,
    border,
    inset: Math.max(0, (height - thumbHeight) / 2 - border),
    thumb,
    thumbHeight,
    onBorder: look.edge.on,
    onThumbWidth: look.thumbOnWidth * ratioW,
    onThumbHeight: look.thumbOnHeight * ratioH,
    thumbPressWidth: look.thumbPressWidth * ratioW,
    thumbPressHeight: look.thumbPressHeight * ratioH,
    thumbHoverWidth: look.thumbHoverWidth * ratioW,
    thumbHoverHeight: look.thumbHoverHeight * ratioH,
    thumbPressOpacity: look.thumbPressOpacity,
  };
}

/**
 * A switch's thumb: the `switch` recipe's thumb style, the theme stating an open switch's background,
 * edge and gradient in its own words (a field it leaves out keeps the unchecked thumb's).
 */
function thumbLook(on: boolean): ViewStyle {
  const look = control("switch");
  const face = look.thumbFace(on);
  const style = look.thumbStyle(on);
  if (face?.kind !== "surface") return style;
  // A thumb that wears a surface takes the whole of it, and a recipe without a gradient of its own
  // keeps the surface's.
  const gradient = style.backgroundImage === "none" ? face.style.backgroundImage : undefined;
  return { ...face.style, ...style, ...(gradient ? { backgroundImage: gradient } : {}) };
}

/**
 * The thumb's feedback, as classes on two nested layers: the thumb's box never takes a new size, so
 * the open state, the pointer over the switch and a press scale it about its centre — built from the
 * geometry, so a family that brings a recipe and the library's circle take the same path. A size the
 * theme leaves at rest writes no class. A held thumb may also turn clear (`pressOpacity`), the lift
 * of a Liquid Glass thumb.
 *
 * Width and height scales live on separate layers because NSH only interpolates a transform whose
 * component kinds match on both ends: a checked `translate` jumps if a hover or press `scale` shares
 * its transition, and dropping a `scale-x` for a `scale-y` (or the reverse) jumps too. Each layer
 * changes only one kind, so every transition carries it smoothly.
 *
 * A press never moves the thumb off its place: on a desktop the press's `active:` ends a frame or
 * more before the new value arrives, so a thumb that reached toward the track's centre would spring
 * back before it travels — a stall. A grow about the centre leaves the travel one glide.
 */
function thumbFeedbackClasses(
  g: ResolvedSwitchGeometry,
  disabled: boolean,
): { x: string[]; y: string[]; opacity: string[] } {
  /** A size as a scale of its axis's rest size, to four places (whole points fit). */
  const of = (size: number, rest: number) => Number((size / rest).toFixed(4));
  const axis = (variant: string, name: "x" | "y", size: number, rest: number): string | null => {
    const scale = of(size, rest);
    return scale === 1 ? null : `${variant}:scale-${name}-[${scale}]`;
  };
  const x = [
    axis("group-checked", "x", g.onThumbWidth, g.thumb),
    ...(disabled
      ? []
      : [
          axis("group-hover", "x", g.thumbHoverWidth, g.thumb),
          axis("group-active", "x", g.thumbPressWidth, g.thumb),
        ]),
  ];
  const y = [
    axis("group-checked", "y", g.onThumbHeight, g.thumbHeight),
    ...(disabled
      ? []
      : [
          axis("group-hover", "y", g.thumbHoverHeight, g.thumbHeight),
          axis("group-active", "y", g.thumbPressHeight, g.thumbHeight),
        ]),
  ];
  return {
    x: x.filter((name): name is string => name !== null),
    y: y.filter((name): name is string => name !== null),
    opacity:
      disabled || g.thumbPressOpacity === 1
        ? []
        : [`group-active:opacity-[${g.thumbPressOpacity}]`],
  };
}

/**
 * The switch's look: track and thumb geometry, border, and hover/press thumb feedback from the
 * theme's `switch` recipe (`geometry`). `on` is the value the switch shows: the thumb follows it,
 * from a press or from elsewhere.
 *
 * The thumb's box stays one size; its travel and its hover/press growth are CSS classes, so a
 * timing role in the theme paces them and no layout property moves. Travel, width scale and height
 * scale sit on nested layers so each transition carries matching transform kinds only.
 */
function switchLook(
  on: () => boolean,
  sizeOrOptions: SwitchSize | SwitchLookOptions = "md",
): SwitchLook {
  const options: SwitchLookOptions =
    typeof sizeOrOptions === "string" ? { size: sizeOrOptions } : sizeOrOptions;
  const resolveSize = (): SwitchSize => read(options.size) ?? "md";
  const isDisabled = () => !!read(options.disabled);
  const disabledSurface = options.disabledSurface ?? true;
  /** What this switch is now: its geometry, value, look and the states that carry no variant. */
  const face = () => {
    const g = geometry(resolveSize());
    const checked = on();
    const off = feedback.disabled;
    const offSurface = disabledSurface && isDisabled() && off.replaceFace;
    // A switch has no invalid variant: its edge turns while invalid, and an open one stays
    // destructive rather than taking its checked edge.
    const invalid = !!read(options.invalid) && !isDisabled();
    return { g, checked, off, offSurface, invalid };
  };

  return {
    // The thumb sits at the track's physical left (`left`, which keeps its
    // side) and travels right; right to left the whole track is mirrored, so
    // it rests at the start and springs toward the end in either direction.
    get trackClass(): string {
      const { g, off, offSurface, invalid } = face();
      const look = control("switch");
      const disabledEdge = off.style.borderColor;
      const classes = [
        "rtl:-scale-x-100",
        lookClasses({
          borderRadius: g.height / 2,
          backgroundColor: look.trackOffFace,
          borderWidth: g.border,
          borderColor: invalid ? colors.destructive : (look.edge.color ?? "transparent"),
        }).class,
      ];
      if (!offSurface && !invalid)
        classes.push(
          lookClasses(
            {
              backgroundColor: controlFace("primary").style.backgroundColor,
              borderWidth: g.onBorder,
              borderColor: controlFace("primary").style.borderColor,
            },
            "checked",
          ).class,
        );
      if (offSurface)
        classes.push(
          lookClasses(
            {
              backgroundColor: off.style.backgroundColor ?? colors.muted,
              borderWidth: g.border,
              // The theme states this opacity: `feedback.disabled.contentOpacity`.
              borderColor: alpha(
                (typeof disabledEdge === "string" ? disabledEdge : undefined) ??
                  look.edge.color ??
                  colors.input,
                off.contentOpacity,
              ),
            },
            "disabled",
          ).class,
        );
      return classes.filter(Boolean).join(" ");
    },
    get trackStyle(): ViewStyle {
      const { g, checked, offSurface } = face();
      return {
        ...lookClasses({ width: g.width, height: g.height, padding: g.inset }).rest,
        boxShadow: offSurface
          ? "none"
          : checked
            ? controlFaceShadow("primary")
            : surfaceShadow("inset"),
        // motion: box-shadow is elevation and eases with the track's fill and edge.
        transitionProperty: reduceMotion() ? "none" : "background-color, border-color, box-shadow",
        ...cssMotion(motion.fast),
      };
    },
    get thumbClass(): string {
      const { g } = face();
      return `checked:translate-x-[${thumbTravel(g)}px]`;
    },
    get thumbStyle(): ViewStyle {
      const { g, checked, offSurface } = face();
      const border = offSurface ? g.border : checked ? g.onBorder : g.border;
      const pad = thumbOffset(g, border);
      return {
        ...lookClasses({
          position: "absolute",
          left: pad,
          top: pad,
          width: g.thumb,
          height: g.thumbHeight,
        }).rest,
        transitionProperty: reduceMotion() ? "none" : "transform",
        // motion: the platform theme glides its indicator on a spring; reduced motion drops it.
        ...cssMotion(motion.indicatorGlide.timing, motion.indicatorGlide.spring),
      };
    },
    get thumbXClass(): string {
      const { g } = face();
      return thumbFeedbackClasses(g, isDisabled()).x.join(" ");
    },
    get thumbXStyle(): ViewStyle {
      return {
        width: "100%",
        height: "100%",
        transitionProperty: reduceMotion() ? "none" : "transform",
        ...cssMotion(motion.indicatorGlide.timing, motion.indicatorGlide.spring),
      };
    },
    get thumbFaceClass(): string {
      const { g, offSurface } = face();
      const states = thumbFeedbackClasses(g, isDisabled());
      const off = thumbLook(false);
      const classes = [
        ...states.y,
        ...states.opacity,
        lookClasses({
          borderRadius: Math.min(g.thumb, g.thumbHeight) / 2,
          backgroundColor: off.backgroundColor,
          borderColor: offSurface ? "transparent" : off.borderColor,
          borderWidth: offSurface
            ? g.border
            : off.borderColor !== undefined && off.borderColor !== "transparent"
              ? stroke.control
              : 0,
        }).class,
      ];
      if (!offSurface) {
        const on = thumbLook(true);
        classes.push(
          lookClasses(
            {
              backgroundColor: on.backgroundColor,
              borderColor: on.borderColor,
              borderWidth:
                on.borderColor !== undefined && on.borderColor !== "transparent"
                  ? stroke.control
                  : 0,
            },
            "group-checked",
          ).class,
        );
      }
      if (offSurface)
        classes.push(
          lookClasses(
            { backgroundColor: feedback.disabled.ink, borderColor: "transparent" },
            "group-disabled",
          ).class,
        );
      return classes.filter(Boolean).join(" ");
    },
    get thumbFaceStyle(): ViewStyle {
      const { checked, offSurface } = face();
      const thumb = offSurface
        ? ({ boxShadow: "none", backgroundImage: "none" } as ViewStyle)
        : thumbLook(checked);
      return {
        width: "100%",
        height: "100%",
        backgroundImage: thumb.backgroundImage,
        boxShadow: thumb.boxShadow,
        transitionProperty: reduceMotion() ? "none" : "transform, opacity",
        ...cssMotion(motion.indicatorGlide.timing, motion.indicatorGlide.spring),
      };
    },
  };
}

/** Capsule focus ring matching the switch track (for a standalone switch). */
function switchFocusStyle(size: SwitchSize = "md"): ViewStyle {
  return { borderRadius: geometry(size).height / 2, ...feedback.focusRing() };
}

/**
 * The hit slop of a switch that stands alone (its track is all of it), so
 * a finger gets 44 points without the track looking bigger: none with a
 * pointer or in the terminal. Leave it off a switch that is a row with its
 * label: the row is the target, and a slop would reach into the rows next
 * to it, which take presses before it where they overlap.
 */
function switchHitSlop(
  size: SwitchSize = "md",
): { top: number; bottom: number; left: number; right: number } | undefined {
  const hit = hitTarget();
  return terminal || hit <= 0 ? undefined : switchSlop(geometry(size), hit);
}

// Terminal

/** A shell's switch is the character grid's: five columns by one row, whatever the theme says. */
function terminalGeometry(): ResolvedSwitchGeometry {
  return {
    width: 5 * TERMINAL_COLUMN,
    height: TERMINAL_ROW,
    border: 1,
    inset: 0,
    thumb: TERMINAL_ROW,
    thumbHeight: TERMINAL_ROW,
    onBorder: 1,
    onThumbWidth: TERMINAL_ROW,
    onThumbHeight: TERMINAL_ROW,
    thumbPressWidth: TERMINAL_ROW,
    thumbPressHeight: TERMINAL_ROW,
    thumbHoverWidth: TERMINAL_ROW,
    thumbHoverHeight: TERMINAL_ROW,
    thumbPressOpacity: 1,
  };
}
