// Pequeñas ayudas de interfaz. Todo el texto entra como texto, nunca como HTML.
export const $ = (id) => document.getElementById(id);

export function el(etiqueta, props = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat().filter((h) => h != null && h !== false));
  return e;
}

let relojBrindis;
export function brindis(texto, ms = 5000) {
  const b = $('brindis');
  clearTimeout(relojBrindis);
  if (b.matches(':popover-open')) b.hidePopover();
  b.textContent = texto;
  if (!texto) return;
  b.showPopover(); // al reabrirlo queda por encima de cualquier diálogo
  relojBrindis = setTimeout(() => b.hidePopover(), Math.max(ms, texto.length * 65));
}

let responder = null;
// opciones: [{ valor, texto, clase }]. Devuelve el valor elegido o null.
export function preguntar({ titulo, contenido = [], opciones }) {
  cerrarPregunta();
  const d = $('pregunta');
  return new Promise((resolver) => {
    responder = resolver;
    d.replaceChildren(
      el('h2', { id: 'pregunta-titulo' }, titulo),
      ...contenido,
      el('div', { class: 'acciones' }, opciones.map((o) =>
        el('button', { type: 'button', class: o.clase, onclick: () => cerrarPregunta(o.valor) }, o.texto))),
    );
    d.showModal();
  });
}

export function cerrarPregunta(valor = null) {
  const d = $('pregunta');
  if (d.open) d.close();
  d.replaceChildren();
  const r = responder;
  responder = null;
  r?.(valor);
}
$('pregunta').addEventListener('cancel', (e) => { e.preventDefault(); cerrarPregunta(); });

export function fecha(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}
