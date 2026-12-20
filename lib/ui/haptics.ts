// Shared haptics for controls that change a selection, gesture outcomes and task results: the
// platform's own feedback, guarded where the module is absent, so drawn controls feel like the
// system controls next to them. The platform honors the user's haptic setting.

import { Haptics, isAvailable, type HapticImpact, type HapticNotification } from "nsh/mobile";

/** Plays the platform's selection-change feedback. Silent where haptics are unavailable. */
export function selectionHaptic(): void {
  if (!isAvailable) return;
  Haptics.selection();
}

/** Plays the platform's impact feedback: a swipe threshold, a thumb at an end, a drop. Silent
 * where haptics are unavailable. */
export function impactHaptic(style: HapticImpact = "medium"): void {
  if (!isAvailable) return;
  Haptics.impact(style);
}

/** Plays the platform's outcome feedback for a finished task (`success` or `error`).
 * Silent where haptics are unavailable. */
export function notificationHaptic(kind: HapticNotification = "success"): void {
  if (!isAvailable) return;
  Haptics.notification(kind);
}
