/** Selector de juegos (izquierda / tira horizontal en móvil).
 *  Todas las fichas son idénticas: caja de logo de proporción fija (3:1), nombre debajo en una línea
 *  y una línea reservada para «Reglas pendientes» en todas (no cambia la altura). */
import { h } from './dom.js';
import { assetUrl } from '../assets.js';

/** Proporción de la caja del logo (ancho / alto); debe coincidir con styles.css. */
export const LOGO_BOX_ASPECT = 3;
/** Área objetivo (fracción de la caja) para igualar el peso visual de logos anchos y altos. */
export const LOGO_TARGET_AREA = 0.62;

/**
 * Tamaño del logo dentro de la caja, en fracciones de su ancho/alto. Parte del ajuste «contain»
 * (nunca deforma: se mantiene la proporción del logo) y reduce los logos que ocuparían más área
 * que el objetivo, para que uno muy ancho no domine frente a uno más alto.
 */
export function logoFit(aspect, boxAspect = LOGO_BOX_ASPECT, target = LOGO_TARGET_AREA) {
  if (!(aspect > 0)) return { w: 1, h: 1 };
  const w = aspect >= boxAspect ? 1 : aspect / boxAspect;
  const hh = aspect >= boxAspect ? boxAspect / aspect : 1;
  const s = Math.min(1, Math.sqrt(target / (w * hh)));
  return { w: w * s, h: hh * s };
}

export function renderGameSelector(listEl, games, currentId, onSelect) {
  listEl.replaceChildren(...games.map((g) => {
    const initials = h('span', { class: 'initials', 'aria-hidden': 'true' }, g.initials);
    const logo = h('span', { class: 'game-logo', style: { '--g': g.accent } }, initials);
    if (g.logo) {
      const img = h('img', { src: assetUrl(g.logo), alt: '', loading: 'lazy', decoding: 'async', class: g.logoPlate ? 'plate' : null });
      // Si el logo no existe o falla, se quedan las iniciales
      img.addEventListener('load', () => {
        const f = logoFit(img.naturalWidth / img.naturalHeight);
        img.style.width = `${(f.w * 100).toFixed(1)}%`;
        img.style.height = `${(f.h * 100).toFixed(1)}%`;
        initials.remove();
      });
      img.addEventListener('error', () => img.remove());
      logo.prepend(img);
    }
    const pending = g.rule.kind === 'pending';
    const btn = h('button', {
      type: 'button', class: 'game-btn', 'aria-current': g.id === currentId ? 'true' : 'false',
      title: pending ? `${g.name} · Reglas pendientes` : g.name,
      onclick: () => onSelect(g.id),
    }, logo, h('span', { class: 'game-name' }, g.name),
    // Línea reservada en TODAS las fichas (vacía si no hay nota) → misma altura siempre
    h('span', { class: 'game-tag' + (pending ? ' pending' : ''), 'aria-hidden': pending ? null : 'true' }, pending ? h('span', { class: 'lbl' }, 'Reglas pendientes') : '\u00a0'));
    return h('li', {}, btn);
  }));
}
