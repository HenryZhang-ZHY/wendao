// A card dialog: the parts that wear the look (`dialogCard`, `dialogTitle`, `dialogText`), then the
// look below. `nsh/base`'s `Dialog` is the box; what this file adds is its card.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, ScrollingHostProps, StyleProp, TextProps, ViewProps, ViewStyle } from "nsh";
import {
  cleanup,
  context,
  effect,
  keyboardFrame,
  platform,
  reduceMotion,
  safeArea,
  Scroll,
  signal,
  split,
  View,
  windowSize,
} from "nsh";
import type { Signal } from "nsh";
import { Dialog as BaseDialog, type DialogProps as BaseDialogProps } from "nsh/base";

import {
  colors,
  layerSurface,
  motion,
  rounded,
  surfaceBorderWidth,
  terminal,
  shape,
  stroke,
  type ResolvedSurface,
} from "../../lib/ui/theme";
import { type ButtonProps, type ButtonSize, triggerAction } from "./button";
import { isTopModalRoot, Layers, setModalRootOpen } from "../../lib/ui/layer";
import { joinClass, lookClasses } from "../../lib/ui/look";
import { cssMotion, presetFrameStyles } from "../../lib/ui/motion";
import { backdrop, dialogText, dialogTitle } from "../../lib/ui/popup";
import { createOpenState, inputSource, type OpenState, type ChangeDetails } from "../../lib/ui/state";
import { BODY_BLEED, dialogPage, SurfaceFrame, titleBarInset } from "../../lib/ui/surface";
import { AsText, partTestID, pointer } from "../../lib/ui/utils";

/** Why a dialog's open state changed (`onOpenChange`'s `details.reason`): `nsh/base`'s reasons,
 * under this part's name, and the presses the parts make. */
export type DialogOpenChangeReason =
  | Parameters<NonNullable<BaseDialogProps["onOpenChange"]>>[0]["reason"]
  | "triggerPress"
  | "closePress";

/** The root: it owns whether the dialog is open, and nothing of how it looks. */
export type DialogProps = {
  /** Controlled; leave it out and the root keeps the state (`defaultOpen`). */
  open?: boolean | null;
  defaultOpen?: boolean;
  children?: JSX.Element;
  onOpenChange?: (open: boolean, details: ChangeDetails<DialogOpenChangeReason>) => void;
  onOpen?: () => void;
  onClose?: () => void;
  onCancel?: () => void;
};

/**
 * The card, over the theme's scrim: its header (`DialogHeader`) and its footer (`DialogFooter`)
 * stay at its ends, and its body scrolls between them inside the card's height cap (`dialogCard`).
 * `systemPresentation` (iOS and Android) hands the dialog to the system as a page of its own
 * (`fullScreen`): no card is drawn there, and the shell wears the page's look (`dialogPage`, in
 * `lib/surface`) by itself — the app passes its `class`, `style` and `boxStyle` only to change it.
 * Every prop of `nsh/base`'s
 * Dialog passes through but the ones the root owns, and the ones a card has no use for: the heights
 * a sheet rests at (`detents`, `detent`, `defaultDetent`, `onDetentChange`,
 * `largestUndimmedDetent`), its `grabber` and its `closeOnSwipe` are `Sheet`'s — a card in the
 * middle of the window rests nowhere and never follows a drag. `backdropStyle` goes over the look's.
 * The card and its backdrop enter and leave on the theme's `dialogEnter` preset; `animation="none"`
 * shows and hides them at once. The system's page (`systemPresentation` on a phone or tablet) comes
 * in as `animation` says, `fade` unless set.
 *
 * The card is the theme's modal surface (its material included) inside the dialog's box: `boxStyle`
 * places and sizes the box, `style` and `class` go on the card, and a `backgroundColor` in `style`
 * replaces its material. It comes in with the theme's `dialogEnter` preset.
 */
export type DialogContentProps = Omit<
  BaseDialogProps,
  | "open"
  | "onOpenChange"
  | "onOpen"
  | "onClose"
  | "onCancel"
  | "presentation"
  | "detents"
  | "detent"
  | "defaultDetent"
  | "grabber"
  | "largestUndimmedDetent"
  | "onDetentChange"
  | "closeOnSwipe"
> & {
  /**
   * The system draws it itself, as a page of its own rather than a card in the middle of the
   * window: `fullScreen` (iOS and Android; ignored on the desktops and the web, where the card
   * stands). The page's look — it fills the window, no edge, no corners, the page's fill — is the
   * shell's: `class`, `style` and `boxStyle` go over it, to change it. A sheet — a panel at an
   * edge, with heights it rests at — is `Sheet`.
   */
  systemPresentation?: "fullScreen";
  /** The first control takes the keyboard focus once the card is shown, on the desktops and the
   * web (default: the base's, first focusable in the panel). Leave it unset on a phone. */
  autoFocus?: boolean;
  /** The card's width, never wider than 90% of the window. Default 360 with a pointer, 320 on a touch
   * screen. */
  width?: number;
  /**
   * The body scrolls inside the card's height cap (default), between the header and the footer.
   * `false` draws the children as given, with no scroll of the shell's — for a body that takes
   * gestures of its own (a lightbox's pinch and pan, an editor's canvas).
   */
  scroll?: boolean;
  /** The fade at the scrolling edges of the body when there is more content beyond them: one
   * length for both ends, or one per end. Default `0`, no fade.
   * @default 0
   */
  fadingEdgeLength?: ScrollingHostProps["fadingEdgeLength"];
  /** Classes for the card, over its look's. */
  class?: string;
  /** The card's own style, over its look's (`boxStyle` places the box it sits in). */
  style?: StyleProp<ViewStyle>;
  /** Where the card's box sits and how wide it is, over the shell's centering and its 90% cap.
   * Numeric `height` and `maxHeight` are clamped to the box's viewport cap (the window inside the
   * safe areas, 24 points clear of either edge, and above the software keyboard); non-numeric
   * values and the other keys pass through as given. */
  boxStyle?: StyleProp<ViewStyle>;
  children?: JSX.Element;
};

/**
 * What opens the dialog: a `Button` the trigger draws (a string child is its label, `icon` its
 * glyph, and an `icon` with no children a square icon button), or any other single element as the
 * trigger itself (its own press, no view in between). An element child keeps its own look and
 * press, so the button props (`variant`, `size`, `icon`, `pending`, `disabled`, `expanded`) do
 * not reach it; `class`, `classList`, `style`, `testID` and the accessibility props stay on it
 * as given.
 */
export type DialogTriggerProps = Omit<ButtonProps, "children" | "size"> & {
  /** The button's size, for its string child or its icon-only square (`sm` … `lg` match
   * `IconButton`'s heights). Default `md`.
   * @default "md"
   */
  size?: ButtonSize;
  /** A string is the button's label (or, for an icon with no children, `accessibilityLabel`
   * names it); any other single element is the trigger itself. */
  children?: string | JSX.Element;
};

/** What closes the dialog: as `DialogTrigger` (an `icon` with no children closes it with a
 * square button); `onPress` runs before it closes. */
export type DialogCloseProps = DialogTriggerProps & {
  /** Runs before the dialog closes. */
  onPress?: () => void;
};

/**
 * A text part of the card (`DialogTitle`, `DialogDescription`). An element child is drawn as given,
 * so the text props do not reach it.
 *
 * `DialogTitle` reads as a heading to assistive technologies (`role="header"` at
 * `accessibilityLevel` 2, the card being one region of the window); a `role` or an
 * `accessibilityLevel` the app gives wins.
 */
export type DialogTitleProps = Omit<TextProps, "children"> & {
  children?: string | JSX.Element;
};

/** The muted line under the title: `nsh/base`'s dialog has no description prop, so it is content,
 * and a string one also names the dialog's description for screen readers. */
export type DialogDescriptionProps = Omit<TextProps, "children"> & {
  children?: string | JSX.Element;
};

/** The heading block of the card, above the body: a title and its description, and an action. */
export type DialogHeaderProps = Omit<ViewProps, "children"> & {
  /** Drawn at the heading's trailing edge, level with the title: a `DialogClose` with an `icon`
   * and no children, a switch. */
  action?: JSX.Element;
  children?: JSX.Element;
};

/** The row of actions at the card's end. */
export type DialogFooterProps = Omit<ViewProps, "children"> & {
  children?: JSX.Element;
};

/** The root of a dialog's parts. */
export function Dialog(props: DialogProps) {
  const state = createOpenState<DialogOpenChangeReason>({
    get open() {
      return props.open;
    },
    defaultOpen: props.defaultOpen,
    onOpenChange: props.onOpenChange,
  });
  const footer = signal<JSX.Element | null>(null);
  const header = signal<JSX.Element | null>(null);
  // The text the parts registered, so the dialog's box can be named and described for screen
  // readers by what it shows.
  const title = signal<string | null>(null);
  const description = signal<string | null>(null);
  return (
    <DialogContext.Provider
      value={{
        ...state,
        footer,
        setFooter: (node) => footer.set(node),
        header,
        setHeader: (node) => header.set(node),
        title: () => title(),
        setTitle: (next) => title.set(next),
        description: () => description(),
        setDescription: (next) => description.set(next),
        get onOpen() {
          return props.onOpen;
        },
        get onClose() {
          return props.onClose;
        },
        get onCancel() {
          return props.onCancel;
        },
      }}
    >
      {props.children}
    </DialogContext.Provider>
  );
}

/** Opens the dialog, after its own `onPress`. */
export function DialogTrigger(props: DialogTriggerProps) {
  const ctx = useDialog();
  const press = () => {
    void props.onPress?.();
    ctx.setOpen(true, { reason: "triggerPress", source: inputSource() });
  };
  return triggerAction(props, press, ctx.open);
}

/** Closes the dialog, after its own `onPress`. */
export function DialogClose(props: DialogCloseProps) {
  const ctx = useDialog();
  const press = () => {
    void props.onPress?.();
    ctx.setOpen(false, { reason: "closePress", source: inputSource() });
  };
  return triggerAction(props, press, ctx.open);
}

/** The card, over the theme's scrim: its header (`DialogHeader`) and its footer (`DialogFooter`)
 * stay at its ends and its body scrolls between them, under the card's height cap. A dialog the
 * system presents itself as a page instead (`systemPresentation`), wearing that page's look. */
export function DialogContent(props: DialogContentProps) {
  const ctx = useDialog();
  const [, rest] = split(props, [
    "systemPresentation",
    "width",
    "boxStyle",
    "children",
    "style",
    "backdropStyle",
    "animation",
    "scroll",
    "fadingEdgeLength",
    "class",
  ]);
  // The system presents it itself as a page on a phone or a tablet, when `systemPresentation` says
  // which; anywhere else (a desktop, or with none set) the card stands.
  const presented = () => props.systemPresentation !== undefined && !platform.desktop;
  // The card enters and leaves over the theme's `dialogEnter` preset, held mounted through its CSS
  // exit so closing mid-entrance reverses it from the current opacity/transform.
  const phase = signal<"closed" | "starting" | "open" | "ending">("closed");
  const instant = () => props.animation === "none" || presented() || terminal || reduceMotion();
  const root = {};
  let openSeen = false;
  let enterFrame: number | undefined;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    cancelAnimationFrame(enterFrame);
    clearTimeout(exitTimer);
    setModalRootOpen(root, false);
  });
  effect(() => {
    setModalRootOpen(root, phase() !== "closed");
  });
  effect(() => {
    const open = ctx.open();
    if (open === openSeen) return;
    openSeen = open;
    cancelAnimationFrame(enterFrame);
    enterFrame = undefined;
    clearTimeout(exitTimer);
    exitTimer = undefined;
    if (open) {
      if (instant()) {
        phase.set("open");
        return;
      }
      phase.set("starting");
      enterFrame = requestAnimationFrame(() => {
        enterFrame = requestAnimationFrame(() => {
          enterFrame = undefined;
          if (phase() === "starting") phase.set("open");
        });
      });
      return;
    }
    if (instant() || (phase() !== "starting" && phase() !== "open")) {
      phase.set("closed");
      return;
    }
    phase.set("ending");
    const exit = motion.exitSpec("dialogEnter");
    exitTimer = setTimeout(() => {
      exitTimer = undefined;
      if (phase() === "ending") phase.set("closed");
    }, exit.duration);
  });
  const frames = () => presetFrameStyles("dialogEnter");
  // The scrim fades with the card: in on `fast`, out on `instant`, so it is gone by the time the
  // card's exit ends.
  const backdropPhase = (): ViewStyle | null => {
    const current = phase();
    if (current === "closed" || instant()) return null;
    return {
      ...cssMotion(current === "ending" ? motion.instant : motion.fast),
      transitionProperty: "opacity",
      opacity: current === "open" ? 1 : 0,
    };
  };
  const phaseStyle = (): ViewStyle | null => {
    const current = phase();
    if (current === "starting") return frames().starting ?? null;
    if (current === "ending") return frames().ending ?? null;
    return null;
  };
  // The header and the footer stay where they are while the body scrolls under them.
  // children-lint: the branches below place the same child, re-read when it changes.
  const readBody = () => props.children;
  const content = (
    <>
      {ctx.header()}
      {props.scroll === false ? (
        <View style={CARD_BODY_FILL}>{readBody()}</View>
      ) : (
        // A drag on the body puts the keyboard away (a form's fields come and go in a dialog; the
        // body is where a finger lands when the reader wants to see what is under it).
        <Scroll
          scrollsToTop={false}
          style={{ ...CARD_BODY_FILL, margin: -BODY_BLEED }}
          contentStyle={{ gap: 12, padding: BODY_BLEED }}
          keyboardDismissMode="on-drag"
          fadingEdgeLength={props.fadingEdgeLength ?? 0}
        >
          {readBody()}
        </Scroll>
      )}
      {ctx.footer()}
    </>
  );
  // The card's look as classes, read where the card is drawn (a theme switch re-reads it); the
  // theme's modal material stays in the frame (`cardSurface`).
  const card = () => lookClasses(dialogCard());
  const page = () => dialogPage();
  return (
    <BaseDialog
      {...rest}
      presentation={props.systemPresentation}
      accessibilityLabel={props.accessibilityLabel ?? ctx.title() ?? undefined}
      accessibilityDescription={props.accessibilityDescription ?? ctx.description() ?? undefined}
      open={phase() !== "closed"}
      animation={presented() ? (props.animation ?? "fade") : "none"}
      onOpenChange={({ open, reason }) => ctx.setOpen(open, { reason, source: inputSource() })}
      onOpen={ctx.onOpen}
      onClose={ctx.onClose}
      onCancel={ctx.onCancel}
      backdropClass={joinClass(lookClasses(backdrop()).class, props.backdropClass)}
      backdropStyle={[backdropPhase(), props.backdropStyle ?? null]}
      // A page is the system's surface: its look is worn inside, by the frame below, not by a
      // `class` or a `style` the system box would ignore.
      style={
        presented()
          ? undefined
          : [dialogBox(props.width ?? cardWidth), clampedBoxStyle(props.boxStyle ?? null)]
      }
    >
      <>
        <If
          when={presented()}
          else={
            <SurfaceFrame
              look={cardSurface(layerSurface("modal"), flattened(props.style ?? null))}
              class={joinClass(card().class, props.class)}
              style={[card().rest, props.style ?? null, frames().style, phaseStyle()]}
            >
              {content}
            </SurfaceFrame>
          }
        >
          <View
            testID={partTestID(props.testID, "page")}
            class={joinClass(page().class, props.class)}
            style={[page().style, props.style ?? null, clampedBoxStyle(props.boxStyle ?? null)]}
          >
            {content}
          </View>
        </If>
        {() => (isTopModalRoot(root) ? <Layers /> : null)}
      </>
    </BaseDialog>
  );
}

/**
 * The heading block above the card's body: the title and its description, 2 points apart, and an
 * `action` at its trailing edge (a `DialogClose` given an `icon` and no children, a switch). It
 * registers with `DialogContent`, which draws it above the scrolling body, so the heading stays
 * where it is.
 */
export function DialogHeader(props: DialogHeaderProps) {
  const ctx = useDialog();
  const [, rest] = split(props, ["children", "action", "class", "classList", "style"]);
  cleanup(() => ctx.setHeader(null));
  ctx.setHeader(
    <View
      {...rest}
      class={props.class}
      classList={props.classList}
      style={[{ flexDirection: "row", alignItems: "flex-start", gap: 8 }, props.style ?? null]}
    >
      <View style={{ ...CARD_BODY_FILL, gap: 2 }}>{props.children}</View>
      {props.action ?? null}
    </View>,
  );
  return null;
}

/**
 * A dialog's title, a heading at level 2 unless the app says otherwise; a string child takes
 * `dialogTitle`'s type, anything else is drawn as given. A string title also names the dialog for
 * screen readers, unless `DialogContent` has an `accessibilityLabel` of its own.
 */
export function DialogTitle(props: DialogTitleProps) {
  const ctx = useDialog();
  const [own, rest] = split(props, [
    "role",
    "accessibilityLevel",
    "children",
    "class",
    "classList",
    "style",
  ]);
  // children-lint: a string title and its kind; the text is re-read when it changes.
  const readKids = () => props.children;
  const kids = readKids();
  const text = typeof kids === "string" ? kids : null;
  if (ctx.title() !== text) ctx.setTitle(text);
  effect(() => {
    const next = readKids();
    ctx.setTitle(typeof next === "string" ? next : null);
  });
  return (
    <AsText
      {...rest}
      role={own.role ?? "header"}
      accessibilityLevel={own.accessibilityLevel ?? 2}
      class={joinClass(dialogTitle().class, props.class)}
      classList={props.classList}
      style={[dialogTitle().rest, props.style ?? null]}
    >
      {readKids()}
    </AsText>
  );
}

/** A dialog's description, read after the dialog's name by screen readers; a string child takes
 * `dialogText`'s type, anything else as given. */
export function DialogDescription(props: DialogDescriptionProps) {
  const ctx = useDialog();
  const [, rest] = split(props, ["children", "class", "classList", "style"]);
  // children-lint: a string description and its kind; the text is re-read when it changes.
  const readKids = () => props.children;
  const kids = readKids();
  const text = typeof kids === "string" ? kids : null;
  if (ctx.description() !== text) ctx.setDescription(text);
  effect(() => {
    const next = readKids();
    ctx.setDescription(typeof next === "string" ? next : null);
  });
  return (
    <AsText
      {...rest}
      class={joinClass(dialogText().class, props.class)}
      classList={props.classList}
      style={[dialogText().rest, props.style ?? null]}
    >
      {readKids()}
    </AsText>
  );
}

/**
 * The row of the card's actions, laid out as upstream's dialog demo (`el-dialog`) lays them:
 * 8 points apart, at the trailing edge with a pointer. On a touch screen the demo's buttons
 * share the width: give each `style={{ flex: 1 }}`.
 *
 * It registers with `DialogContent`, which draws it under the scrolling body, so the actions
 * stay where they are while the body scrolls. One that goes away — a footer shown while a form is
 * being filled, an `If` around it — takes its slot with it: the card draws no footer after it.
 */
export function DialogFooter(props: DialogFooterProps) {
  const ctx = useDialog();
  const [, rest] = split(props, ["children", "class", "classList", "style"]);
  cleanup(() => ctx.setFooter(null));
  ctx.setFooter(
    <View
      {...rest}
      class={props.class}
      classList={props.classList}
      style={[
        {
          flexDirection: "row",
          gap: 8,
          paddingTop: 4,
          justifyContent: pointer ? "flex-end" : undefined,
        },
        props.style ?? null,
      ]}
    >
      {props.children}
    </View>,
  );
  return null;
}

// `image-viewer` wears `dialogPage` (`lib/surface`). `sheet` wears the title and the text.

// Private helpers

/** The card's body takes the room the card leaves between its header and footer, and can shrink
 * below its content's height so the body scrolls or clips instead of pushing the card open. */
const CARD_BODY_FILL = { flexGrow: 1, flexShrink: 1, minHeight: 0 } as const;

/** A card's width where the app gives none: 360 points with a pointer, 320 on a touch screen
 * (upstream's dialog demo, `el-dialog`; never wider than 90% of the window).
 * density: upstream's `el-dialog`, 360 with a pointer and 320 on touch; no theme step has either. */
const cardWidth = pointer ? 360 : 320;

/**
 * The box a card dialog sits in, which is `nsh/base`'s `Dialog`'s `style`: centered, `width`
 * across and never wider than 90% of the window. It paints nothing; the card inside does.
 *
 * It is never taller than the window holds inside the safe areas, 24 points
 * clear of either edge (`DialogContent` scrolls its body under that cap): a
 * card that outgrows the window scrolls instead of running off it. A hidden
 * title bar's area also stays clear at the top, so a tall card does not land
 * under the window controls. While the software keyboard is up the cap is what
 * it leaves, whichever of the home indicator and the keyboard is taller, so a
 * dialog with a field keeps its title and its footer in sight.
 */
function dialogCap(): number {
  // Above the software keyboard, which the fields in a dialog's body raise: the cap is what the
  // keyboard leaves, read as a frame so it follows the height as it animates (a `calc()` of it
  // could not be combined with the safe areas in one value). Floored at 0 so a keyboard on a short
  // window cannot make it negative.
  return Math.max(
    0,
    windowSize().height -
      safeArea().top -
      titleBarInset("top") -
      Math.max(safeArea().bottom, keyboardFrame().height) -
      48,
  );
}

function dialogBox(width: number): ViewStyle {
  return {
    margin: "auto",
    width,
    maxWidth: "90%",
    alignSelf: "center",
    maxHeight: dialogCap(),
  };
}

/** An app's `boxStyle` with numeric heights clamped to the box's viewport cap; every other key and
 * non-numeric value passes through as given. Read where the style is applied so it follows the
 * window, the safe areas and the keyboard. */
function clampedBoxStyle(style: StyleProp<ViewStyle>): ViewStyle {
  const flat = flattened(style);
  const cap = dialogCap();
  const clamp = <T extends ViewStyle["height"]>(value: T): T =>
    (typeof value === "number" ? Math.min(value, cap) : value) as T;
  return {
    ...flat,
    ...(flat.maxHeight !== undefined ? { maxHeight: clamp(flat.maxHeight) } : null),
    ...(flat.height !== undefined ? { height: clamp(flat.height) } : null),
  };
}

/**
 * A dialog's card, filling its box over the backdrop's scrim: the modal face (`finish.modal`: the
 * card's colour, the border's edge and the floating shadow of a menu), the theme's card radius, 20
 * points of padding, its rows 12 apart. A terminal draws its edge alone. `DialogContent` draws its
 * fill, edge and radius as classes (so an app's `class` restyles them); the shadow, the material and
 * the blur stay in the style.
 */
function dialogCard(): ViewStyle {
  // The card is a view that carries the modal's platform material (`SurfaceFrame`), not a popup box.
  const modal = terminal ? null : layerSurface("modal").materialStyle;
  const edge = modal?.borderColor;
  return {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 0,
    ...rounded(shape.modal),
    borderWidth: terminal
      ? stroke.hairline
      : surfaceBorderWidth(typeof edge === "string" ? edge : undefined),
    padding: 20,
    gap: 12,
    ...(modal ?? {}),
    ...(terminal ? { borderColor: colors.border } : null),
  };
}

/** The modal surface a card paints: a caller's own fill replaces its material. */
function cardSurface(modal: ResolvedSurface, own: ViewStyle): ResolvedSurface {
  return own.backgroundColor === undefined ? modal : { ...modal, platformProps: {} };
}

/** A caller's `style` as one object, for the look it decides: an app's own fill replaces the
 * card's material. The layers themselves go on the card as given. */
function flattened(style: StyleProp<ViewStyle>): ViewStyle {
  const one: Record<string, unknown> = {};
  const add = (layer: unknown) => {
    if (Array.isArray(layer)) {
      for (const inner of layer) add(inner);
    } else if (layer && typeof layer === "object") {
      Object.assign(one, layer);
    }
  };
  add(style);
  return one as ViewStyle;
}

type DialogContextValue = OpenState<DialogOpenChangeReason> &
  Pick<DialogProps, "onOpen" | "onClose" | "onCancel"> & {
    /** Where `DialogFooter` leaves its row: `DialogContent` draws it under the scrolling body. */
    footer: Signal<JSX.Element | null>;
    setFooter: (node: JSX.Element | null) => void;
    /** Where `DialogHeader` leaves its block: `DialogContent` draws it above the scrolling body. */
    header: Signal<JSX.Element | null>;
    setHeader: (node: JSX.Element | null) => void;
    /** The title a `DialogTitle` registered, for the dialog's accessible name. */
    title: () => string | null;
    setTitle: (title: string | null) => void;
    /** The description a `DialogDescription` registered, read after the name. */
    description: () => string | null;
    setDescription: (description: string | null) => void;
  };

const DialogContext = context<DialogContextValue | null>(null);

function useDialog() {
  const ctx = DialogContext();
  if (!ctx) throw new Error("Dialog parts must be used within <Dialog>");
  return ctx;
}
