// A progress: the look and the `Progress` that wears it.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { AnimatedValue, JSX, TextProps, TextStyle, ViewProps, ViewStyle } from "nsh";
import {
  announce,
  cleanup,
  context,
  createAnimatedValue,
  effect,
  reduceMotion,
  signal,
  split,
  Text,
  View,
} from "nsh";
import { Progress as BaseProgress, type ProgressProps as BaseProgressProps } from "nsh/base";

import { animate, colors, control, follow, font, motion, stroke, type Tone } from "../../lib/ui/theme";
import { CheckboxMark } from "../../lib/ui/choice";
import { joinClass, lookClasses } from "../../lib/ui/look";
import { motionClass, motionScale, Roll, Swap } from "../../lib/ui/motion";
import { tabularNumerals } from "../../lib/ui/numerals";
import { barHeight, barLook } from "../../lib/ui/progress-look";
import { controlSize } from "../../lib/ui/sizes";
import { AsText, type Live, read } from "../../lib/ui/utils";

/** An indeterminate bar's sweep (`progressSweep()`), for the `Progress`'s `sweep`. */
export interface ProgressSweep {
  /** Spread on the `Progress` (its `onLayout`): its width is the track's,
   * so keep its padding on a view around it. */
  onLayout: (event: { bounds: { size: { width: number } } }) => void;
  /** Where the sweep is, 0 to 1, times `travel`. */
  readonly sweep: AnimatedValue;
  /** Two thirds of the track: how far the third that sweeps crosses. */
  readonly travel: AnimatedValue;
}

/**
 * `nsh/base`'s Progress in this library's look. Every base prop passes through; track / indicator
 * styles go over the look's.
 */
export type ProgressProps = BaseProgressProps & {
  /** Rail and fill height (default the `track` recipe's progress height: 6, 4 or 3). */
  height?: number;
  /** Fill tone; default citrus run. A function is read where the fill is drawn. */
  tone?: Live<Tone>;
  /** Shared sweep for several indeterminate bars moving in lockstep. A single indeterminate
   * bar runs its own sweep without one. */
  sweep?: ProgressSweep;
};

/** Where a step stands: `done` (a check), `current` (a ring with a dot), `upcoming` (empty). */
export type ProgressStepState = "done" | "current" | "upcoming";

/** A step's mark: which step it draws (`state`), and every `nsh` View prop the mark takes. */
export type ProgressStepMarkProps = ViewProps & {
  /** Where the step stands: `done` (a check), `current` (a ring with a dot), `upcoming` (empty). */
  state: Live<ProgressStepState>;
};

/** The steps of a `Progress`, drawn over its bar. */
export type ProgressStepsProps = ViewProps;

/** One step on a bar. */
export type ProgressStepProps = Omit<ViewProps, "children"> & {
  /** Where the step stands. Default `upcoming`.
   * @default "upcoming"
   */
  state?: ProgressStepState;
  /** The step's label, under its mark. Its name for screen readers too, with its state. */
  children?: string | JSX.Element;
};

/** The heading parts of a `Progress`: the label at the start and the value at the end, one row
 * above the rail. Other children, such as `ProgressSteps`, stay on the bar. */
export type ProgressLabelProps = Omit<TextProps, "children"> & {
  /** The bar's label; a string child also names the bar for screen readers when the `Progress`
   * has no `accessibilityLabel` of its own. An element child is drawn as given. */
  children?: string | JSX.Element;
};

/** The readout at the trailing end of a `Progress`'s heading row. */
export type ProgressValueProps = Omit<TextProps, "children"> & {
  /** How the value reads, over the default `${Math.round(value)}%`. */
  format?: (value: number) => string;
};

/** A progress bar on the shared `track`: the groove and a fill. Its `class` and `style` dress the
 * whole component, including a `ProgressLabel` / `ProgressValue` heading row above the rail. */
export function Progress(props: ProgressProps) {
  const [, rest] = split(props, [
    "height",
    "tone",
    "sweep",
    "value",
    "indeterminate",
    "accessibilityLabel",
    "class",
    "classList",
    "style",
    "trackClass",
    "trackStyle",
    "indicatorClass",
    "indicatorStyle",
    "onLayout",
    "children",
  ]);
  const labelNode = signal<JSX.Element | null>(null);
  const valueNode = signal<JSX.Element | null>(null);
  const labelString = signal<string | null>(null);
  // With a heading row the app's class and style dress the whole component; without one they
  // stay on the bar, as before. Never both, so a margin or padding is not applied twice.
  const heading = () => labelNode() != null || valueNode() != null;
  // An indeterminate bar with no shared sweep runs its own while it is indeterminate. The loop
  // stops when the bar turns determinate, when an external sweep arrives, and on cleanup.
  const ownSweep = sweepLoop(() => {
    const indeterminate = !!props.indeterminate;
    const shared = props.sweep !== undefined;
    return indeterminate && !shared;
  });
  const sweep = () => props.sweep ?? ownSweep;
  const look = barLook(() => props.value ?? 0, {
    height: props.height,
    tone: () => read(props.tone),
    indeterminate: () => props.indeterminate,
    sweep,
  });
  return (
    <ProgressContext.Provider
      value={{
        height: () => barHeight(props.height),
        value: () => props.value ?? 0,
        indeterminate: () => !!props.indeterminate,
        labelText: () => labelString(),
        setLabelText: (text) => labelString.set(text),
        setLabel: (node) => labelNode.set(node),
        setValue: (node) => valueNode.set(node),
      }}
    >
      <View
        class={heading() ? props.class : undefined}
        classList={heading() ? props.classList : undefined}
        style={[
          { flexDirection: "column", alignItems: "stretch", gap: controlSize.padding },
          heading() ? (props.style ?? null) : null,
        ]}
      >
        <If when={heading()}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: controlSize.padding,
            }}
          >
            <View style={{ flexGrow: 1, flexShrink: 1 }}>{labelNode()}</View>
            {valueNode()}
          </View>
        </If>
        <ProgressAnnouncement
          value={() => props.value}
          indeterminate={() => props.indeterminate}
          label={() => props.accessibilityLabel ?? labelString()}
        />
        <BaseProgress
          {...rest}
          class={heading() ? undefined : props.class}
          classList={heading() ? undefined : props.classList}
          style={heading() ? undefined : props.style}
          value={props.value}
          indeterminate={props.indeterminate}
          accessibilityLabel={props.accessibilityLabel ?? labelString() ?? undefined}
          onLayout={(event) => {
            props.onLayout?.(event);
            sweep().onLayout(event);
          }}
          trackClass={joinClass(look.trackClass, props.trackClass)}
          trackStyle={[look.trackStyle, props.trackStyle ?? null]}
          indicatorClass={joinClass(look.indicatorClass, props.indicatorClass)}
          indicatorStyle={[look.indicatorStyle, props.indicatorStyle ?? null]}
        >
          {props.children}
        </BaseProgress>
      </View>
    </ProgressContext.Provider>
  );
}

/**
 * Announces meaningful steps (each 10 points and the end), never every animation frame.
 */
function ProgressAnnouncement(props: {
  value: () => number | undefined;
  indeterminate: () => boolean | undefined;
  label: () => string | null | undefined;
}) {
  let announced = false;
  let announcedStep = -1;
  effect(() => {
    if (props.indeterminate()) {
      announced = false;
      announcedStep = -1;
      return;
    }
    const value = Math.max(0, Math.min(100, props.value() ?? 0));
    const step = Math.floor(value / 10);
    if (!announced) {
      announced = true;
      announcedStep = step;
      return;
    }
    if (step === announcedStep) return;
    announcedStep = step;
    const name = props.label();
    const percent = Math.round(value);
    announce(name ? `${name}: ${percent}%` : `${percent}%`);
  });
  return null;
}

/**
 * The label at the start of a `Progress`'s heading row, above the rail: foreground ink, the
 * control label's size in regular weight. A string also names the bar for screen readers when
 * `Progress` has no `accessibilityLabel`; an element child is drawn as given.
 */
export function ProgressLabel(props: ProgressLabelProps) {
  const ctx = useProgress();
  const [, rest] = split(props, ["children", "class", "classList", "style"]);
  // children-lint: a string label and its kind; the text is re-read when it changes.
  const readKids = () => props.children;
  const kids = readKids();
  const text = typeof kids === "string" ? kids : null;
  if (ctx.labelText() !== text) ctx.setLabelText(text);
  effect(() => {
    const next = readKids();
    ctx.setLabelText(typeof next === "string" ? next : null);
  });
  cleanup(() => {
    ctx.setLabel(null);
    ctx.setLabelText(null);
  });
  const look = () => progressLabelLook();
  ctx.setLabel(
    <AsText
      {...rest}
      class={joinClass(look().class, props.class)}
      classList={props.classList}
      style={[look().rest, progressLabelStyle(), props.style ?? null]}
    >
      {readKids()}
    </AsText>,
  );
  return null;
}

/**
 * The value at the end of a `Progress`'s heading row, above the rail: muted, tabular figures,
 * right-aligned. It follows the bar's `value` and `indeterminate` from the `Progress`, reading
 * `"—"` while the extent is unknown; `format` prints each determinate value.
 */
export function ProgressValue(props: ProgressValueProps) {
  const ctx = useProgress();
  const [, rest] = split(props, ["format", "class", "classList", "style"]);
  cleanup(() => ctx.setValue(null));
  const look = () => progressValueLook();
  const textClass = () => joinClass(joinClass(look().class, tabularNumerals), props.class);
  const textStyle = () => [look().rest, progressValueStyle(), props.style ?? null];
  const valueText = (value: number) =>
    props.format ? props.format(value) : `${Math.round(value)}%`;
  ctx.setValue(
    <Swap
      value={ctx.indeterminate() ? "indeterminate" : "value"}
      fromScale={1}
      timing={motion.fast}
      items={{
        indeterminate: (
          <Text {...rest} class={textClass()} classList={props.classList} style={textStyle()}>
            —
          </Text>
        ),
        value: (
          <Roll
            {...rest}
            value={ctx.value()}
            class={textClass()}
            classList={props.classList}
            style={textStyle()}
          >
            {valueText(ctx.value())}
          </Roll>
        ),
      }}
    />,
  );
  return null;
}

/**
 * A step's mark: a ring sunk like a field, citrus with a check once `done` (the check grows in over
 * its own timing, as a checkbox's does), an accent edge and dot while `current`. Becoming current or done
 * pops the ring a little past its size and back; with reduced motion nothing moves. Every `nsh`
 * View prop passes through.
 */
export function ProgressStepMark(props: ProgressStepMarkProps) {
  const [, rest] = split(props, ["children", "class", "classList", "state", "style"]);
  const state = () => read(props.state) ?? "upcoming";
  const current = follow(() => (state() === "current" ? 1 : 0));
  const pop = createAnimatedValue(1);
  let shown = state();
  let generation = 0;
  effect(() => {
    const next = state();
    if (next === shown) return;
    shown = next;
    generation++;
    if (reduceMotion()) {
      pop.set(1);
      return;
    }
    // Swell toward the peak from wherever the ring is, then settle; a newer change interrupts
    // the swell/settle from its current scale.
    const mine = generation;
    void (async () => {
      const up = await animate(pop, motionScale.swell, motion.fast);
      if (!up.finished || mine !== generation) return;
      await animate(pop, 1, motion.base);
    })();
  });
  // The ring's ground, edge and corners are classes (`current` picks the accent edge); the dot's
  // too. The scale the ring pops by stays a style.
  const look = progressStepsLook;
  const ring = () => lookClasses(look.mark(state()));
  const dot = () => lookClasses(look.dot);
  return (
    <View
      {...rest}
      class={joinClass(joinClass(motionClass("colors"), ring().class), props.class)}
      classList={props.classList}
      style={[ring().rest, { transform: [{ scale: pop }] }, props.style ?? null]}
    >
      <CheckboxMark mark={state() === "done" ? "check" : null} round />
      <View class={dot().class} style={[dot().rest, { opacity: current }]} />
    </View>
  );
}

/**
 * The step marks on a bar, a `ProgressStep` each, in the bar's frame (a child of `Progress`). The bar
 * runs from the first mark's middle to the last's, so the row hangs half a mark past each end
 * (`progressStepSize()`): give the `Progress` that room at its sides. The bar's `value` is the app's:
 * 0 at the first step, 100 at the last.
 */
export function ProgressSteps(props: ProgressStepsProps) {
  const [, rest] = split(props, ["children", "class", "classList", "style"]);
  const height = () => ProgressContext()?.height() ?? barHeight();
  // Each step takes its place in the row as it is made; the count tells which is last.
  const count = signal(0);
  const made = { count: 0 };
  const steps = {
    join: (): number => {
      const index = made.count++;
      count.set(made.count);
      return index;
    },
    count: (): number => count(),
  };
  return (
    <ProgressStepsContext.Provider value={steps}>
      <View
        role="list"
        {...rest}
        class={props.class}
        classList={props.classList}
        style={[progressStepsLook.steps(height()), props.style ?? null]}
      >
        {props.children}
      </View>
    </ProgressStepsContext.Provider>
  );
}

/**
 * A step: its mark, and a label under it when the child is a string. The label names it for screen
 * readers, followed by where it stands.
 */
export function ProgressStep(props: ProgressStepProps) {
  const [, rest] = split(props, [
    "state",
    "children",
    "class",
    "classList",
    "style",
    "accessibilityLabel",
  ]);
  const state = (): ProgressStepState => props.state ?? "upcoming";
  const look = progressStepsLook;
  // The label's ink is the step's class (the app's `class` after it); its box stays a style.
  const ink = () => lookClasses({ color: look.labelInk(state()) });
  const row = ProgressStepsContext();
  const index = row?.join() ?? 0;
  const place = (): ProgressStepPlace => {
    const n = row?.count() ?? 1;
    return index === 0 ? "first" : index === n - 1 ? "last" : "middle";
  };
  // children-lint: a string label and its kind; the text is re-read when it changes.
  const readKids = () => props.children;
  return (
    <View
      role="group"
      accessibilityLabel={
        props.accessibilityLabel ??
        (typeof readKids() === "string" ? `${readKids() as string}, ${state()}` : undefined)
      }
      {...rest}
      class={joinClass(ink().class, props.class)}
      classList={props.classList}
      style={[look.step, props.style ?? null]}
    >
      <ProgressStepMark state={state} />
      <If when={typeof readKids() === "string"} else={readKids()}>
        <View style={look.labelBox(place())}>
          <Text style={look.label(state())}>{readKids() as string}</Text>
        </View>
      </If>
    </View>
  );
}

// Shared progress primitives

/**
 * The sweep of indeterminate bars: a third of the track crossing it and
 * back over `motion.sweep`'s cycle, eased in and out, looped natively, so no JS
 * runs per crossing; it rests in the middle with reduced motion. A single indeterminate
 * `Progress` runs one on its own; make one in a component (it stops with it) to move
 * several bars in lockstep, and pass it to the `Progress` of each such bar.
 */
export function progressSweep(): ProgressSweep {
  return sweepLoop(() => true);
}

/** A sweep that loops while `active` holds; it rests in the middle with reduced motion. */
function sweepLoop(active: () => boolean): ProgressSweep {
  const sweep = createAnimatedValue(0);
  const travel = createAnimatedValue(0);
  effect(() => {
    if (!active()) {
      void sweep.stop();
      return;
    }
    if (reduceMotion()) sweep.set(0.5);
    else {
      const timing = motion.sweep;
      void sweep.keyframes([0, 1], {
        duration: timing.duration,
        easing: timing.timingFunction,
        iterations: "infinite",
        direction: "alternate",
      });
    }
  });
  cleanup(() => void sweep.stop());
  return {
    onLayout: ({ bounds }) => travel.set((bounds.size.width * 2) / 3),
    sweep,
    travel,
  };
}

/** A step's mark size: the page's control size (16 points with a pointer, 20 on a touch screen); the dot it centres is the shared `dot`'s dot at `choice.size`. */
export const progressStepSize = (): number => controlSize.control;

// Private helpers & looks

/** What the steps under a `Progress` read: the bar's height, to centre the marks on it. */
const ProgressStepsContext = context<{ join: () => number; count: () => number } | null>(null);

/** What a `Progress` and its parts read and leave: the bar's height and value, and the heading
 * row's label and value slots. */
type ProgressContextValue = {
  height: () => number;
  value: () => number;
  indeterminate: () => boolean;
  labelText: () => string | null;
  setLabelText: (text: string | null) => void;
  setLabel: (node: JSX.Element | null) => void;
  setValue: (node: JSX.Element | null) => void;
};

const ProgressContext = context<ProgressContextValue | null>(null);

function useProgress() {
  const ctx = ProgressContext();
  if (!ctx) throw new Error("Progress parts must be used within <Progress>");
  return ctx;
}

/** The heading label's ink and weight as classes; a caller's `class` follows them. */
function progressLabelLook() {
  return lookClasses({ color: colors.foreground, fontWeight: font.weight("body") });
}

/** The heading label's type, as a style over the caller's. */
function progressLabelStyle(): TextStyle {
  return { fontSize: controlSize.label };
}

/** The heading value's ink and weight as classes; a caller's `class` follows them. */
function progressValueLook() {
  return lookClasses({ color: colors.mutedForeground, fontWeight: font.weight("body") });
}

/** The heading value's type and alignment, as a style over the caller's. */
function progressValueStyle(): TextStyle {
  return {
    fontSize: controlSize.label,
    textAlign: "right",
  };
}

/** The room a step's label takes under its mark: one line of the label's size and the gap above. */
const stepLabelRoom = 22;

/** The widest a step's label gets. A middle label is centred under its mark; the first starts at its mark's outer edge, the last ends at its. */
const stepLabelWidth = 64;

/** Where a step sits in its row: the ends keep their labels inside the bar's ends. */
type ProgressStepPlace = "first" | "middle" | "last";

/** A `ProgressSteps`' and `ProgressStep`'s parts as the styles they wear (spread each one onto the part
 * that matches its name). `height` is the bar's. */
interface ProgressStepsLook {
  /** The row of marks (`ProgressSteps`): over the bar's length, the first mark's middle at the bar's start and
   * the last's at its end, so it hangs half a mark past each end; centred on the bar; room under it for the
   * labels. Laid out left to right whatever the reading direction, as the bar fills. */
  steps(height: number): ViewStyle;
  /** One step (`ProgressStep`): a mark wide, its label hanging under it. */
  readonly step: ViewStyle;
  /** A step's mark (`ProgressStepMark`): a ring, sunk like a field; the current one's edge is the accent. */
  mark(state: ProgressStepState): ViewStyle;
  /** The dot inside the current step's ring. */
  readonly dot: ViewStyle;
  /** A step's label (`ProgressStep`'s text): a box centred under the mark, its `place` telling the
   * ends (the first starts at its mark's outer edge, the last ends at its) from a step between. */
  labelBox(place: ProgressStepPlace): ViewStyle;
  /** The label's ink: the current step's and the done ones' the page's, the ones to come muted. */
  labelInk(state: ProgressStepState): string;
  /** The label's type: the current step's in medium weight. */
  label(state: ProgressStepState): TextStyle;
}

/** The look of the steps on a bar. */
const progressStepsLook: ProgressStepsLook = {
  steps: (height: number): ViewStyle => ({
    alignSelf: "stretch",
    direction: "ltr",
    flexDirection: "row",
    justifyContent: "space-between",
    marginHorizontal: -progressStepSize() / 2,
    marginTop: -(progressStepSize() + height) / 2,
    paddingBottom: stepLabelRoom,
  }),
  get step(): ViewStyle {
    return { width: progressStepSize(), height: progressStepSize() };
  },
  mark: (state: ProgressStepState): ViewStyle => {
    const choiceW = control("choice");
    return {
      width: progressStepSize(),
      height: progressStepSize(),
      borderRadius: progressStepSize() / 2,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: stroke.control,
      // Sunk like a choice's well: the `choice` recipe's face, an edge in the colour the theme
      // gives it, and the shade its face hangs off.
      backgroundColor: choiceW.face ?? "transparent",
      backgroundImage: "none",
      borderColor: choiceW.edge.color ?? "transparent",
      boxShadow: choiceW.shadow,
      // The step's state is the app's (`done` / `current` / `upcoming`), not a press or hover `nsh`
      // draws, so it is read here rather than said in a state style.
      ...(state === "current" ? { borderColor: colors.primaryInk } : {}),
    };
  },
  get dot(): ViewStyle {
    // The dot the shared `dot` leaves inside a step as wide as the radio's ring.
    const size = control("dot").dot(control("choice").size).size;
    return {
      position: "absolute",
      width: size,
      height: size,
      borderRadius: size / 2,
      backgroundColor: colors.primary,
    };
  },
  labelBox: (place: ProgressStepPlace): ViewStyle => ({
    position: "absolute",
    top: progressStepSize() + 6,
    start:
      place === "first"
        ? 0
        : place === "last"
          ? progressStepSize() - stepLabelWidth
          : (progressStepSize() - stepLabelWidth) / 2,
    width: stepLabelWidth,
    alignItems: place === "first" ? "flex-start" : place === "last" ? "flex-end" : "center",
  }),
  labelInk: (state: ProgressStepState): string =>
    state === "upcoming" ? colors.mutedForeground : colors.foreground,
  label: (state: ProgressStepState): TextStyle => ({
    fontSize: controlSize.detail,
    fontWeight: state === "current" ? "600" : "400",
  }),
};
