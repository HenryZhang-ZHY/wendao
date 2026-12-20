// A password input: a group's frame around a masked field, and the eye in its trailing addon that
// shows the text, after vercel-labs/ui's password-input.

import type { JSX } from "nsh";
import { context, split } from "nsh";
import { t } from "nsh/i18n";

import type { InputChangeReason } from "./input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  type InputGroupButtonProps,
  InputGroupInput,
  type InputGroupInputProps,
} from "./input-group";
import type { FieldSize } from "../../lib/ui/field-look";
import { Eye, EyeOff } from "../../lib/ui/icons";
import { createControllable, inputSource, type ChangeDetails } from "../../lib/ui/state";

/** Why a password input's text came to be shown or hidden: a press on its `PasswordInputToggle`. */
export type PasswordInputVisibleChangeReason = "togglePress";

/**
 * A password input: `InputGroup`'s frame around a control that hides its text, with the toggle that
 * shows it. Every prop of a group's control passes through but `masked`, which the password input
 * sets from `visible`; `class`, `classList`, `style` and the frame's other style props go over the
 * group's look, as a group's do.
 */
export type PasswordInputProps = Omit<InputGroupInputProps, "masked" | "onValueChange"> & {
  /** The text, when the app keeps it: its own `visible` stays this control's. */
  value?: string;
  /** The text it holds before the user touches it: empty by default.
   * @default ""
   */
  defaultValue?: string;
  /**
   * The text changed: the text now, and why — `reason: "inputChange"` for an edit, with the
   * input modality as `source`.
   * The app's `value` makes the text controlled; without one the control keeps it itself.
   */
  onValueChange?: (value: string, details: ChangeDetails<InputChangeReason>) => void;
  /**
   * Shown (controlled): the text reads as it was typed, not as dots. Leave it out and the password
   * input keeps the state itself, from `defaultVisible`, the toggle flipping it.
   * @default false
   */
  visible?: boolean;
  /** Shown at first, while `visible` is not set.
   * @default false
   */
  defaultVisible?: boolean;
  /**
   * The text is about to be shown or hidden: `visible` now, and why — `"togglePress"` for a press on
   * `PasswordInputToggle`. Reported before the password input commits its own value, so
   * `details.cancel()` keeps the old one while `visible` is not set.
   */
  onVisibleChange?: (
    visible: boolean,
    details: ChangeDetails<PasswordInputVisibleChangeReason>,
  ) => void;
  /** Rejected by the app, or by a wrapping `Field`: the frame's edge and focus ring take the danger tone.
   * @default false
   */
  invalid?: boolean;
  /** Disabled: the frame dims and takes no focus, the control takes no keys, and the eye takes no
   * press. A wrapping `Field` disables it too.
   * @default false
   */
  disabled?: boolean;
  /** The field's step: `sm`, `md` or `lg`, matching a `Button` of the same size.
   * @default "md"
   */
  size?: FieldSize;
  /**
   * What sits after the control, in the frame's trailing addon: a `PasswordInputToggle` unless the
   * app writes its own (an `InputClear` beside the toggle, a `PasswordInputToggle` of its own).
   */
  children?: JSX.Element;
};

/**
 * A password input. The text is masked while `visible` is off, and the toggle in its trailing addon
 * brings it back: the value is the control's while the app gives none, as `InputGroupInput`'s is.
 */
export function PasswordInput(props: PasswordInputProps) {
  const state = createControllable<boolean, PasswordInputVisibleChangeReason>({
    get value() {
      return props.visible;
    },
    defaultValue: props.defaultVisible ?? false,
    onValueChange: (visible, details) => props.onVisibleChange?.(visible, details),
  });
  const shown = () => state.value();
  const disabled = () => !!props.disabled;
  const toggle = () => {
    if (disabled()) return;
    state.setValue(!shown(), { reason: "togglePress", source: inputSource() });
  };
  const [, rest] = split(props, [
    "value",
    "defaultValue",
    "onValueChange",
    "visible",
    "defaultVisible",
    "onVisibleChange",
    "invalid",
    "disabled",
    "size",
    "autoComplete",
    "children",
    "class",
    "classList",
    "style",
    "hoverStyle",
    "focusWithinStyle",
    "disabledStyle",
  ]);
  return (
    <PasswordInputContext.Provider value={{ shown, toggle, disabled }}>
      <InputGroup
        invalid={props.invalid}
        disabled={props.disabled}
        size={props.size}
        class={props.class}
        classList={props.classList}
        style={props.style}
        hoverStyle={props.hoverStyle}
        focusWithinStyle={props.focusWithinStyle}
        disabledStyle={props.disabledStyle}
      >
        <InputGroupInput
          {...rest}
          disabled={props.disabled}
          value={props.value}
          defaultValue={props.defaultValue}
          onValueChange={props.onValueChange}
          masked={!shown()}
          // What the platform's autofill is told it holds: a password the user has, unless the app
          // says it is one they are choosing (`new-password`).
          autoComplete={props.autoComplete ?? "current-password"}
        />
        <InputGroupAddon align="inline-end">
          {props.children ?? <PasswordInputToggle />}
        </InputGroupAddon>
      </InputGroup>
    </PasswordInputContext.Provider>
  );
}

/** A password input's toggle: a group button, whose label says what the press does. */
export type PasswordInputToggleProps = Omit<
  InputGroupButtonProps,
  "size" | "variant" | "children" | "icon" | "accessibilityLabel"
> & {
  /**
   * What screen readers say. Default the library's, saying what the press does: "Show password"
   * (`ui.passwordInput.show`) while the text is masked, "Hide password" (`ui.passwordInput.hide`)
   * while it is shown.
   */
  accessibilityLabel?: string;
};

/**
 * The button that shows a password input's text, and hides it again: an eye while the text is
 * masked, an eye with its slash while it is shown, in the trailing addon of the frame. The press
 * stays off the keyboard, so the keys go back to the field.
 */
export function PasswordInputToggle(props: PasswordInputToggleProps) {
  const input = PasswordInputContext() ?? unattached;
  const shown = () => input.shown();
  const [, rest] = split(props, [
    "accessibilityLabel",
    "accessibilityState",
    "disabled",
    "onPress",
    "class",
    "classList",
    "style",
  ]);
  return (
    <InputGroupButton
      {...rest}
      variant="ghost"
      icon={shown() ? EyeOff : Eye}
      accessibilityLabel={
        props.accessibilityLabel ??
        (shown() ? t("ui.passwordInput.hide") : t("ui.passwordInput.show"))
      }
      accessibilityState={{ ...props.accessibilityState, pressed: shown() }}
      disabled={props.disabled ?? input.disabled()}
      onPress={() => {
        input.toggle();
        void props.onPress?.();
      }}
      class={props.class}
      classList={props.classList}
      style={props.style}
    />
  );
}

// Private helpers & looks

/** What the parts of a password input are told: whether the text is shown, and how to show it. Read
 * where used, so a part follows its root. */
interface PasswordInputAxes {
  shown: () => boolean;
  toggle: () => void;
  disabled: () => boolean;
}

/** What a part of a password input is told, or `null` when it is drawn on its own. */
const PasswordInputContext = context<PasswordInputAxes | null>(null);

/** What a part wears when it is not under a `PasswordInput`: nothing to show, and no press. */
const unattached: PasswordInputAxes = {
  shown: () => false,
  toggle: () => {},
  disabled: () => true,
};
