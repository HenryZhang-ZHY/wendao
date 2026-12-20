// A label: the visible name of a field or a choice, drawn on `nsh`'s own View and Text.

import type { JSX, TextStyle, ViewProps, ViewStyle } from "nsh";
import { split, View } from "nsh";

import { colors, feedback, font } from "../../lib/ui/theme";
import { joinFieldState, pressLabelTarget, useLabelPublish } from "../../lib/ui/field-state";
import { joinClass, lookClasses } from "../../lib/ui/look";
import { controlSize } from "../../lib/ui/sizes";
import { AsText } from "../../lib/ui/utils";

/**
 * A label's props. Besides `disabled`, every `nsh` view prop passes through; `class` and
 * `classList` follow the look, and `style` goes over it.
 */
export type LabelProps = Omit<ViewProps, "children"> & {
  /** A string is the label's text, in the look's type; anything else (an icon, a note) is drawn as given. */
  children?: string | JSX.Element;
  /**
   * The control beside it is off: the label dims to half, as it does in shadcn where a disabled
   * peer dims it. A wrapping `Field` that is disabled dims it too. A disabled label does not
   * activate its control.
   * @default false
   */
  disabled?: boolean;
  /** The `id` of the control to activate when the label is pressed: its focus, or its toggle. */
  htmlFor?: string;
};

/**
 * The visible name of a field, a checkbox or a radio, after shadcn/ui's `Label`: its text in the
 * control labels' size, medium, in the text color, a row so a `Switch` or an `Icon` can sit before
 * it. Every `nsh` view prop passes through; `style` goes over the look's.
 *
 * A press on `htmlFor` activates the control with that `id`: a text field takes the focus, a
 * choice asks for its next value through its own change handler. A control inside a `Field` is
 * activated by a `FieldLabel` without `htmlFor` when it is the field's only control.
 *
 * The label also names its control for screen readers: its text is the control's
 * `accessibilityLabel` unless the app gives one. Only a string is a name (an icon or a note beside
 * the word says nothing); a control with other content keeps the label the app gives it.
 */
export function Label(props: LabelProps) {
  const [, rest] = split(props, [
    "children",
    "disabled",
    "htmlFor",
    "class",
    "classList",
    "style",
    "onPress",
  ]);
  const field = joinFieldState({ disabled: () => !!props.disabled });
  const look = labelLook({ disabled: field.disabled });
  // children-lint: a string label and its kind; the text is re-read when it changes.
  const readKids = () => props.children;
  useLabelPublish(
    () => props.htmlFor,
    () => {
      const next = readKids();
      return typeof next === "string" ? next : undefined;
    },
  );
  return (
    <View
      {...rest}
      onPress={(event) => {
        if (props.htmlFor && !field.disabled()) pressLabelTarget(props.htmlFor);
        props.onPress?.(event);
      }}
      class={joinClass(look.root.class, props.class)}
      classList={props.classList}
      style={[look.root.rest, props.style ?? null]}
    >
      <AsText class={look.text.class} style={look.text.rest}>
        {readKids()}
      </AsText>
    </View>
  );
}

// Private helpers

/** A label's look: the row it is (a control can sit before its text) and the type of its text,
 * each as the class it wears and the style a class cannot say. */
interface LabelLook {
  /** A row, its content a gap apart, dimmed to half while the control beside it is off. */
  readonly root: { class: string; rest: ViewStyle | undefined };
  /** The label's own type: the control labels' size and weight (its ink is the row's, inherited). */
  readonly text: { class: string; rest: TextStyle | undefined };
}

/** Options of `labelLook`. */
interface LabelLookOptions {
  /** The control beside it is off: the label dims with it, as shadcn's `peer-disabled` does. */
  disabled?: () => boolean;
}

/**
 * A label's look, after shadcn/ui's `Label`: a row, its content a small gap apart, the text in
 * the control labels' size (14 points with a pointer, 15 on a touch screen) and weight, and the
 * theme's text color. `disabled` dims the whole label to half, which is how a label says that the
 * control beside it cannot be used.
 */
function labelLook(o?: LabelLookOptions): LabelLook {
  return {
    get root() {
      // The dim is a class like any other (an app's `class` after it restyles the label), not a
      // `disabled:` variant: the label is not the control that is off, it only reads as off with it.
      return lookClasses({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        opacity: o?.disabled?.() ? feedback.disabled.contentOpacity : 1,
        // The ink is the row's, inherited by the text: an app's `class` after it restyles it.
        color: colors.foreground,
      });
    },
    get text() {
      return lookClasses({
        fontSize: controlSize.label,
        fontWeight: font.weight("label"),
      });
    },
  };
}
