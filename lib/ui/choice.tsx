// What a checkbox and a radio share: the choice recipe's well, edge, press, fill and tile.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { ViewStyle } from "nsh";
import { reduceMotion, View } from "nsh";

import {
  colors,
  control,
  feedback,
  metrics,
  motion,
  rounded,
  shape,
  stroke,
  terminal,
  TERMINAL_ROW,
  tints,
  controlFace,
  controlFaceShadow,
} from "./theme";
import type { ResolvedControlMap } from "./theme";
import { disabledClass } from "./feedback";
import { Check, Icon, Minus, type IconNode } from "./icons";
import { lookClasses } from "./look";
import { compactSinkClass, cssMotion, motionClass, pressSink, Swap } from "./motion";
import { type Live, read } from "./utils";

/** A choice control resolved recipe (`control("choice")`). */
type ChoiceLook = ResolvedControlMap["choice"];

/**
 * The choice resting recipe, read where the control is drawn so it follows `selectTheme`.
 * The `Checkbox` and `RadioGroupItem` shells read it; an app uses their props, not the recipe.
 */
export const choiceLook = (): ChoiceLook => control("choice");

/** A choice's variants: `default` a box or ring beside the label, `tile` the whole surface the control. */
export type ChoiceVariant = "default" | "tile";

/**
 * The fill of a box or ring that is off, as the theme's `choice.*` slots state it: a face where it
 * paints that layer, an edge in the colour the theme gives (a stronger one on a disabled box), and
 * the `boxShadow` of the finish its face hangs off. An empty box still stands out: light, the
 * field's well; dark, a step above the card (`color:input@0.3` in the base theme's slots).
 */
export const choiceWell = (o?: { disabled?: boolean; look?: ChoiceLook }): ViewStyle => {
  const look = o?.look ?? choiceLook();
  return {
    backgroundColor: look.face ?? "transparent",
    backgroundImage: "none",
    borderColor:
      (o?.disabled === true ? look.edge.disabledColor : look.edge.color) ?? "transparent",
    boxShadow: look.shadow,
  };
};

/**
 * The press feedback of a box or a ring: it sinks to the theme's `press.compactScale` while its
 * row is pressed (the row is the `group`: give it `class="group"`), and eases back over
 * `motion.presets.press.timing` (falling back to `motion.instant`); still with reduced motion, and
 * still at all on a theme that draws no press.
 */
export const choiceSink = (): string =>
  `${motionClass("transform", motion.pressTiming)} ${compactSinkClass("group-active")}`.trim();

/**
 * The keys of a checked face that colour the box itself: its fill, image and the edge it fills its
 * own border with (a face that states no edge is filled edge to edge, as a light over the box was).
 */
export function choiceFaceStyle(face: ViewStyle | null | undefined): ViewStyle | undefined {
  if (!face) return undefined;
  const edge = face.borderColor;
  return {
    backgroundColor: face.backgroundColor,
    backgroundImage: face.backgroundImage,
    borderColor:
      edge !== undefined && edge !== "transparent"
        ? edge
        : typeof face.backgroundColor === "string"
          ? face.backgroundColor
          : "transparent",
  };
}

/**
 * A choice control's size tier: `sm` one even step below the theme's `md` box or ring,
 * `md` at it, and `lg` one step above. The look takes the scale (`ChoiceOptions.scale`);
 * this is the shell's word for it.
 */
export type ChoiceSize = "sm" | "md" | "lg";

/** The scale values a `ChoiceSize` carries (0.8, 1, 1.25); `choiceStep` turns them into even geometry steps. */
export const choiceScales: Record<ChoiceSize, number> = { sm: 0.8, md: 1, lg: 1.25 };

/**
 * A choice's size step: `sm` -1, `md` 0, `lg` 1. Sizes step in even amounts from the
 * theme's `md` (4 on a box or ring, 2 on a check or dot), so every step keeps the `md`
 * geometry and stays on the pixel grid.
 */
export function choiceStep(scale = 1): number {
  return scale < 1 ? -1 : scale > 1 ? 1 : 0;
}

/** A choice's ring in the danger tone while it is rejected. */
export function choiceInvalidFocus(invalid: boolean, ring: ViewStyle): ViewStyle {
  if (!invalid) return ring;
  return {
    ...ring,
    borderColor: colors.destructive,
    outlineColor: colors.destructive,
  };
}

/** Options of `choiceTileLook`: the card's disabled state, rejection and extra style. */
interface ChoiceTileOptions {
  /** No hover and no press; dimmed to half. Pass the same value to the control's `disabled`. */
  disabled?: Live<boolean | undefined>;
  /** Rejected by the app: the card's edge and focus ring take the danger tone. */
  invalid?: Live<boolean>;
  /** More style (a width, a gap), over the card's. */
  style?: Live<ViewStyle | undefined>;
}

/** The props `choiceTileLook` gives a choice card: its fill, edge, corner, ink and disabled opacity
 * as classes (so an app's `class` restyles them), and the rest as style. */
interface ChoiceTileLook {
  readonly class: string;
  readonly style: ViewStyle | undefined;
  readonly hoverStyle: ViewStyle | undefined;
  readonly activeStyle: ViewStyle | undefined;
  readonly focusVisibleStyle: ViewStyle | undefined;
}

/** What a checkbox's box shows: a check, a dash (indeterminate) or nothing. */
export type CheckboxMarkKind = "check" | "dash" | null;

/** Options of `checkboxLook` and `CheckboxMark`; a radio's ring takes the same `scale` and `disabled`. */
export interface ChoiceOptions {
  /** The size scale (`ChoiceSize`'s `sm` 0.8, `md` 1, `lg` 1.25), read into even steps
   * from the theme's `md` box. A function is read where the look is applied. */
  scale?: Live<number>;
  /** A round box (a task's, as reminders draw it). A function is read where the look is applied. */
  round?: Live<boolean>;
  /** Disabled, as the control is (`checkboxLook`): its edge stays drawn under the row's half opacity in dark. A
   * function is read where the look is applied. */
  disabled?: Live<boolean>;
  /** True while checked or indeterminate, so the checked face's shadow joins the resting one. */
  lit?: Live<boolean>;
  /** Rejected by the app: the box takes the danger edge and focus ring. */
  invalid?: Live<boolean>;
}

/** A box's or ring's size: the theme's `md` box plus one even 4-point step per size; one row
 * high in the terminal, where it is a glyph three Cells wide. */
export const choiceDims = (scale = 1) => {
  const step = choiceStep(scale);
  const box = Math.max(0, control("choice").box + 4 * step);
  return {
    control: box,
    height: terminal ? TERMINAL_ROW : box,
    check: Math.max(0, (terminal ? 12 : metrics.icon.sm) + 2 * step),
  };
};

/**
 * The hit slop of a box or ring that stands alone (no label beside it), so a finger gets the
 * theme's hit target without the box looking bigger: none with a pointer or in the terminal. Leave
 * it off a row with its label or a tile: the row is the target, and a slop would reach into the
 * rows next to it, which take presses before it where they overlap.
 */
export const choiceHitSlop = (scale = 1): number | undefined =>
  feedback.touchSlop(choiceDims(scale).control);

/** The stroke of a checkbox's check and dash (about 2 points at the desktop
 * size): the bold pen of every check that marks something done. */
const MARK_WEIGHT = 3.84;

/**
 * What a checkbox's box shows (its `indicator`): citrus with a check or a
 * dash, drawn with the same bold pen. The glyphs cross over through `Swap`:
 * opacity with a slight scale, over `motion.fast`, at once with reduced motion.
 */
export function CheckboxMark(props: { mark: CheckboxMarkKind; testID?: string } & ChoiceOptions) {
  const look = () => choiceLook();
  const d = () => choiceDims(read(props.scale));
  const innerW = () => d().control - 2 * look().edge.width;
  const innerH = () => d().height - 2 * look().edge.width;
  const glyph = (icon: IconNode) => (
    <Icon icon={icon} size={d().check} tint={controlFace("primary").ink} weight={MARK_WEIGHT} />
  );
  return (
    <View testID={props.testID} style={{ width: innerW(), height: innerH() }}>
      <Swap
        testID={props.testID === undefined ? undefined : `${props.testID}-swap`}
        value={props.mark}
        items={{ check: glyph(Check), dash: glyph(Minus), null: null }}
        style={{ width: innerW(), height: innerH() }}
      />
    </View>
  );
}

/**
 * A choice card, whose whole surface is the checkbox or radio: the `Checkbox` and `RadioGroupItem` shells
 * use it when their `variant` is `tile`; `on` is read where the look is applied, so a card follows
 * it. Raised while off, its edge the muted text color under the pointer; edged in the
 * accent over its tint while on, the change faded. It sinks by `press.scale` while
 * pressed, natively (`pressSink`). Cards share a row (`flex: 1`).
 */
export function choiceTileLook(on: Live<boolean>, o?: ChoiceTileOptions): ChoiceTileLook {
  const sink = pressSink();
  const lit = () => !!read(on);
  /** The card's face: the chosen one while `on`, the rejected edge where `invalid`. The chosen face
   * is chosen in JS, so an app's `checked:` / `selected:` class comes after it and wins in that state. */
  const card = (): ViewStyle => {
    const on = lit();
    const glide = motion.indicatorGlide;
    const timed =
      glide.spring && !reduceMotion()
        ? cssMotion(glide.timing, glide.spring)
        : cssMotion(motion.instant);
    return {
      flex: 1,
      minWidth: 0,
      padding: 12,
      paddingTop: 14,
      ...rounded(shape.control),
      borderWidth: stroke.control,
      borderColor:
        !read(o?.disabled) && read(o?.invalid)
          ? colors.destructive
          : on
            ? colors.primaryInk
            : colors.border,
      backgroundColor: on ? tints.primary : colors.secondary,
      boxShadow: on ? "none" : controlFaceShadow("raised"),
      // motion: box-shadow is elevation, and the platform's indicator glide is a spring;
      // reduced motion falls back to an instant change.
      transitionProperty: reduceMotion()
        ? "none"
        : "transform, border-color, background-color, box-shadow",
      ...timed,
      ...(read(o?.style) ?? {}),
    };
  };
  const ring = (): ViewStyle =>
    choiceInvalidFocus(!read(o?.disabled) && !!read(o?.invalid), feedback.focusRing());
  const disabled = (): string => disabledClass();
  const hover = (): ViewStyle | undefined =>
    read(o?.disabled) || lit() ? undefined : { borderColor: colors.mutedForeground };
  return {
    get class(): string {
      return [
        lookClasses(card()).class,
        lookClasses(hover(), "hover").class,
        lookClasses(sink.activeStyle, "active").class,
        lookClasses(ring(), "focus-visible").class,
        disabled(),
      ]
        .filter(Boolean)
        .join(" ");
    },
    get style(): ViewStyle | undefined {
      return lookClasses(card()).rest;
    },
    get hoverStyle(): ViewStyle | undefined {
      return lookClasses(hover()).rest;
    },
    get activeStyle(): ViewStyle | undefined {
      return lookClasses(sink.activeStyle).rest;
    },
    get focusVisibleStyle(): ViewStyle | undefined {
      return lookClasses(ring()).rest;
    },
  };
}
