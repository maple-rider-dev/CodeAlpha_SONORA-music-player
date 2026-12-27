/** Interface primitives: toasts, dialogs, context menus, tooltips and drag-to-reorder. */
import { $, $$, clamp, esc, icon } from './utils.js';

/* ----------------------------------------------------------------- Toasts */

const MAX_TOASTS = 3;

/**
 * @param {string} message
 * @param {{ type?: 'info'|'success'|'error', action?: { label: string, run: () => void }, duration?: number }} [options]
 */
export function toast(message, { type = 'info', action, duration = action ? 7000 : 4000 } = {}) {
  const region = $('#toasts');
  // Repeating a message refreshes it rather than stacking copies.
  $$('.toast', region).filter((el) => el.dataset.message === message).forEach((el) => el.remove());
  const element = document.createElement('div');
  element.className = `toast toast--${type}`;
  element.dataset.message = message;
  if (type === 'error') element.setAttribute('role', 'alert');
  element.innerHTML = `${icon({ info: 'info', success: 'check', error: 'alert' }[type])}<p>${esc(message)}</p>${
    action ? `<button class="btn btn--ghost btn--sm" type="button" data-toast-action>${esc(action.label)}</button>` : ''
  }<button class="icon-btn" type="button" aria-label="Dismiss">${icon('close')}</button>`;

  let timer;
  const close = () => {
    clearTimeout(timer);
    element.classList.add('is-leaving');
    setTimeout(() => element.remove(), 180);
  };
  const arm = () => { timer = setTimeout(close, duration); };
  element.addEventListener('click', (event) => {
    if (!event.target.closest('button')) return;
    if (event.target.closest('[data-toast-action]')) action.run();
    close();
  });
  element.addEventListener('pointerenter', () => clearTimeout(timer));
  element.addEventListener('pointerleave', arm);
  region.append(element);
  while (region.children.length > MAX_TOASTS) region.firstElementChild.remove();
  arm();
}

/* ---------------------------------------------------------------- Dialogs */

/**
 * Open the shared modal dialog. Resolves with FormData when confirmed, or null.
 * `onOpen(dialog)` can attach extra behaviour to the body.
 */
export function openDialog({ title, body = '', confirm = 'Save', cancel = 'Cancel', danger = false, onOpen }) {
  const dialog = $('#dialog');
  if (dialog.open) dialog.close('cancel');
  dialog.innerHTML = `<form method="dialog">
    <h2 id="dialog-title">${esc(title)}</h2>
    ${body}
    <div class="dialog__actions">
      ${cancel ? `<button class="btn btn--ghost" type="submit" value="cancel" formnovalidate>${esc(cancel)}</button>` : ''}
      ${confirm ? `<button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" type="submit" value="confirm">${esc(confirm)}</button>` : ''}
    </div>
  </form>`;
  dialog.returnValue = '';
  const form = $('form', dialog);

  return new Promise((resolve) => {
    // Enter in a text field should confirm, but the first submit button is Cancel.
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !event.target.matches('input:not([type=checkbox])')) return;
      event.preventDefault();
      const button = $('[value="confirm"]', form);
      if (button && !button.disabled) form.requestSubmit(button);
    });
    dialog.onclick = (event) => { if (event.target === dialog) dialog.close('cancel'); };
    dialog.onclose = () => resolve(dialog.returnValue === 'confirm' ? new FormData(form) : null);
    dialog.showModal();
    const focus = $('[autofocus]', dialog) ?? $(danger ? '[value="cancel"]' : 'button', dialog);
    focus?.focus();
    focus?.select?.();
    onOpen?.(dialog);
  });
}

export const confirmDialog = async (options) => Boolean(await openDialog({
  danger: true, ...options, body: `<p>${esc(options.message)}</p>`,
}));

export const field = ({ label, name, value = '', required = false, autofocus = false, max = 200, type = 'text' }) =>
  `<label class="field"><span>${esc(label)}</span><input class="input" type="${type}" name="${name}" value="${esc(value)}" maxlength="${max}" autocomplete="off" ${required ? 'required pattern=".*\\S.*" title="Enter at least one character"' : ''} ${autofocus ? 'autofocus' : ''}></label>`;

/* ------------------------------------------------------------------- Menu */

let menuTrigger = null;

export function closeMenu({ restoreFocus = false } = {}) {
  const menu = $('#menu');
  if (menu.hidden) return;
  menu.hidden = true;
  menuTrigger?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) menuTrigger?.focus();
  menuTrigger = null;
}

/** @param {HTMLElement} trigger @param {({label, icon, run, danger, disabled} | '-')[]} items @param {{x: number, y: number}} [point] */
export function openMenu(trigger, items, point) {
  const menu = $('#menu');
  const reopening = menuTrigger === trigger && !menu.hidden && !point;
  closeMenu();
  if (reopening) return;
  menuTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  menu.innerHTML = items.map((item, index) => (item === '-'
    ? '<hr>'
    : `<button type="button" role="menuitem" tabindex="-1" data-index="${index}" class="${item.danger ? 'is-danger' : ''}" ${item.disabled ? 'disabled' : ''}>${icon(item.icon)}<span>${esc(item.label)}</span></button>`)).join('');
  menu.hidden = false;
  menu.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    closeMenu({ restoreFocus: true });
    items[button.dataset.index].run();
  };

  const box = trigger.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = menu;
  const x = point ? point.x : box.right - width;
  let y = point ? point.y : box.bottom + 6;
  if (y + height > innerHeight - 12) y = point ? innerHeight - height - 12 : box.top - height - 6;
  menu.style.left = `${clamp(x, 12, Math.max(12, innerWidth - width - 12))}px`;
  menu.style.top = `${clamp(y, 12, Math.max(12, innerHeight - height - 12))}px`;
  $('button:not(:disabled)', menu)?.focus();
}

function setupMenu() {
  const menu = $('#menu');
  menu.addEventListener('keydown', (event) => {
    const buttons = $$('button:not(:disabled)', menu);
    const index = buttons.indexOf(document.activeElement);
    const move = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (move !== undefined) buttons.at(move % buttons.length)?.focus();
    else if (event.key === 'Escape' || event.key === 'Tab') closeMenu({ restoreFocus: true });
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#menu') && !menuTrigger?.contains(event.target)) closeMenu();
  });
  document.addEventListener('scroll', (event) => { if (event.target !== menu) closeMenu(); }, true);
  addEventListener('resize', () => closeMenu());
}

/* --------------------------------------------------------------- Tooltips */

function setupTooltips() {
  const tip = $('#tooltip');
  let timer;
  const hide = () => { clearTimeout(timer); tip.hidden = true; };
  const show = (target) => {
    // Rail labels are only needed while the sidebar is collapsed to icons.
    const label = target.dataset.tip ?? ($('.brand__name').offsetWidth ? null : target.dataset.tipRail);
    if (!label || !target.isConnected) return;
    tip.textContent = label;
    tip.hidden = false;
    const box = target.getBoundingClientRect();
    const beside = Boolean(target.dataset.tipRail);
    const x = beside ? box.right + 10 : box.left + box.width / 2 - tip.offsetWidth / 2;
    const y = beside ? box.top + box.height / 2 - tip.offsetHeight / 2 : box.top - tip.offsetHeight - 8;
    tip.style.left = `${clamp(x, 8, innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${y < 8 ? box.bottom + 8 : y}px`;
  };
  document.addEventListener('pointerover', (event) => {
    const target = event.target.closest?.('[data-tip], [data-tip-rail]');
    hide();
    if (target && event.pointerType === 'mouse') timer = setTimeout(() => show(target), 450);
  });
  document.addEventListener('focusin', (event) => {
    hide();
    if (event.target.matches('[data-tip]:focus-visible, [data-tip-rail]:focus-visible')) show(event.target);
  });
  for (const type of ['pointerdown', 'focusout', 'keydown']) document.addEventListener(type, hide);
}

/* ---------------------------------------------------------- Drag to reorder */

/**
 * Pointer-based reordering for any list whose rows contain a `[data-grip]` button. It works with
 * mouse, touch and pen, and with the arrow keys while a grip has focus.
 *
 * @param {HTMLElement} list
 * @param {(from: number, to: number) => void} onMove
 */
export function makeSortable(list, onMove) {
  const rows = () => [...list.children].filter((row) => row.querySelector('[data-grip]'));

  list.addEventListener('pointerdown', (event) => {
    const grip = event.target.closest('[data-grip]');
    if (!grip || event.button) return;
    event.preventDefault();
    const items = rows();
    const row = items.find((item) => item.contains(grip));
    const from = items.indexOf(row);
    const height = row.offsetHeight;
    const scroller = list.closest('.main, .queue, .np');
    const startY = event.clientY;
    const startScroll = scroller?.scrollTop ?? 0;
    let to = from;
    let pointerY = startY;
    let frame = 0;

    grip.setPointerCapture(event.pointerId);
    list.classList.add('is-sorting');
    row.classList.add('is-dragging');

    const update = () => {
      frame = 0;
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        if (pointerY < box.top + 60) scroller.scrollTop -= 10;
        else if (pointerY > box.bottom - 140) scroller.scrollTop += 10;
      }
      const delta = pointerY - startY + (scroller ? scroller.scrollTop - startScroll : 0);
      to = clamp(from + Math.round(delta / height), 0, items.length - 1);
      row.style.transform = `translateY(${delta}px)`;
      items.forEach((item, index) => {
        if (item === row) return;
        const shift = index > from && index <= to ? -height : index < from && index >= to ? height : 0;
        item.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const move = (e) => { pointerY = e.clientY; if (!frame) frame = requestAnimationFrame(update); };
    const end = (e) => {
      cancelAnimationFrame(frame);
      for (const type of ['pointermove', 'pointerup', 'pointercancel']) grip.removeEventListener(type, type === 'pointermove' ? move : end);
      if (e.type === 'pointerup') { pointerY = e.clientY; update(); cancelAnimationFrame(frame); }
      list.classList.remove('is-sorting');
      row.classList.remove('is-dragging');
      items.forEach((item) => { item.style.transform = ''; });
      if (e.type === 'pointerup' && to !== from) onMove(from, to);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  });

  list.addEventListener('keydown', (event) => {
    const grip = event.target.closest('[data-grip]');
    if (!grip || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const items = rows();
    const from = items.findIndex((item) => item.contains(grip));
    const to = from + (event.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= items.length) return;
    onMove(from, to);
    // The list re-renders asynchronously; put focus back on the row that moved.
    setTimeout(() => {
      const live = list.isConnected ? list : list.id ? document.getElementById(list.id) : $(`[data-list="${CSS.escape(list.dataset.list ?? '')}"]`);
      $$('[data-grip]', live ?? document)[to]?.focus();
    }, 80);
  });
}

/* ------------------------------------------------------------------ Misc. */

export function syncRange(input, percent) {
  input.value = percent;
  input.style.setProperty('--fill', `${percent}%`);
}

export function setupUi() {
  setupMenu();
  setupTooltips();
}
