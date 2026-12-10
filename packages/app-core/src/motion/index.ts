/**
 * The motion primitives of `@pdf-editor/app-core/motion` (09-primitives §31; language.md §7;
 * ADR-0026): what the reading slice needs to move, with no motion values of its own. Springs
 * and durations are the caller's: a function that moves takes them as parameters, with the old
 * app's tokens as defaults where it had one.
 *
 * - `spring.ts`: `spring()` from a perceptual duration and bounce, the analytic `solve()` and
 *   `energy()` (§7.1).
 * - `animate.ts`: `animate()` for script values on one requestAnimationFrame loop that stops at
 *   rest, and `animateStyle()` for elements on Web Animations; both retarget with velocity
 *   (Q-10) and leave no transform or `will-change` at rest (Q-2); `nextFrame()`, the one wait
 *   for the next frame.
 * - `velocity.ts`: `velocityTracker()`, `project()`, `rubberBand()` (research 18 §9), and the
 *   number helpers `clamp()` and `lerp()` (R22 X1).
 * - `reduced-motion.ts`: `reducedMotion()` from the OS query or `data-motion`, the only source
 *   script asks (§7.5–§7.6, A-9).
 * - `gesture/`: the gesture core (recognisers, the arena, the DOM wiring).
 */
// These modules measure and animate elements: they take the DOM's types, which the package's
// ES-only lib leaves out (the app's own lib has them).
/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
export {
  type AnimateOptions,
  animate,
  animateStyle,
  type Motion,
  type MotionValue,
  nextFrame,
  startOnThisFrame,
  type StyleOptions,
  type StyleProperty,
  type Styled,
  stopStyle,
  stopTransform,
} from './animate';
export * from './gesture';
export { reducedMotion, subscribeReducedMotion, systemReducedMotion } from './reduced-motion';
export { energy, type Spring, solve, spring } from './spring';
export {
  clamp,
  lerp,
  project,
  rubberBand,
  type VelocityTracker,
  velocityTracker,
} from './velocity';
