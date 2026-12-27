/** Thin wrapper around the View Transitions API. Without it, updates simply apply at once. */

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let active = null;

export const canTransition = () => 'startViewTransition' in document && !reduced.matches && !document.hidden;

/**
 * Animate from the current screen to whatever `update` produces.
 * `from` is the element that morphs into the one `update` returns; both are optional.
 */
export function transition(kind, update, { name = 'cover', from = null } = {}) {
  if (!canTransition()) { update(); return; }
  active?.skipTransition(); // a newer change wins; the skipped one still applies its update
  root.dataset.vt = kind;
  if (from) from.style.viewTransitionName = name;
  let to = null;
  const current = document.startViewTransition(() => {
    if (from) from.style.viewTransitionName = '';
    to = update() ?? null;
    if (to && active === current) to.style.viewTransitionName = name;
  });
  active = current;
  current.updateCallbackDone.catch(console.error);
  current.ready.catch(() => { /* skipped */ });
  current.finished.catch(() => {}).finally(() => {
    if (to) to.style.viewTransitionName = '';
    if (active !== current) return;
    active = null;
    delete root.dataset.vt;
  });
}

/**
 * Browsers do not hit-test the page while a transition is animating, so a quick tap would be
 * lost. Any press therefore ends the animation, and a click that still landed on the bare
 * document is handed to whatever is really under the pointer.
 */
let pressedDuringTransition = false;

addEventListener('pointerdown', () => {
  pressedDuringTransition = Boolean(active);
  active?.skipTransition();
}, true);

addEventListener('click', (event) => {
  if (!pressedDuringTransition || !event.isTrusted) return;
  pressedDuringTransition = false;
  if (event.target !== root && event.target !== document.body) return;
  const target = document.elementFromPoint(event.clientX, event.clientY);
  if (!target || target === root || target === document.body) return;
  event.stopPropagation();
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY }));
}, true);
