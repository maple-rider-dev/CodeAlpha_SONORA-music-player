/** Reports the pointer position inside covers and cards as --px/--py; motion.css does the rest. */

const TARGETS = '.card, .explore__card, .np__art';

export function setupPointerLight() {
  if (!matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
  let lit = null;
  let frame = 0;
  let point = null;

  const paint = () => {
    frame = 0;
    if (!lit?.isConnected) return;
    const surface = lit.querySelector('.card__art') ?? lit;
    const box = surface.getBoundingClientRect();
    const share = (value, start, size) => Math.min(1, Math.max(0, (value - start) / size)).toFixed(3);
    lit.style.setProperty('--px', share(point.x, box.left, box.width));
    lit.style.setProperty('--py', share(point.y, box.top, box.height));
  };

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const target = event.target.closest?.(TARGETS) ?? null;
    if (target !== lit) {
      lit?.classList.remove('is-lit');
      lit?.style.removeProperty('--px');
      lit?.style.removeProperty('--py');
      lit = target;
      lit?.classList.add('is-lit');
    }
    if (!lit) return;
    point = { x: event.clientX, y: event.clientY };
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
}
