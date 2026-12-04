export type HapticPatternKind = "tap" | "success" | "kdsReady" | "warning" | "error";

const PATTERNS: Record<HapticPatternKind, number[]> = {
  tap: [18],
  success: [35, 35, 55],
  kdsReady: [110, 60, 110, 60, 180],
  warning: [60, 40, 60],
  error: [160, 50, 160],
};

/**
 * EN: Triggers device tactile feedback on Android/mobile browsers during loud nightclub shifts;
 *     silently no-ops on unsupported desktop/iOS Safari environments.
 * ES: Dispara vibración háptica diferenciada para turnos nocturnos con música alta;
 *     no falla en navegadores de escritorio o Safari sin soporte de Vibration API.
 */
export function triggerHaptic(kind: HapticPatternKind = "tap"): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(PATTERNS[kind]);
    }
  } catch {
    /* optional hardware haptic */
  }
}
