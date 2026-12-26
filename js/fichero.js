// El fichero: solapas arriba y fichas que caen hacia delante o se levantan.
import { $, el } from './ui.js';

const DURACION = 480;
const sinMovimiento = matchMedia('(prefers-reduced-motion: reduce)');

// `contenido(id)` devuelve los nodos de cada ficha; `alCambiar(id, pos, total)`
// avisa de cuál está a la vista.
export function crearFichero({ contenido, alCambiar }) {
  const tira = $('tira');
  const escenario = $('escenario');
  let fichas = []; // [{ id, titulo, color }]
  let activa = null;
  let hoja = null;
  let terminar = null;

  const posicion = (id) => fichas.findIndex((f) => f.id === id);
  const solapa = (id) => tira.children[posicion(id)];

  function crearFicha(f) {
    return el('article', { class: `ficha ${f.color}`, id: 'ficha', role: 'tabpanel', 'aria-label': f.titulo },
      el('div', { class: 'hoja', tabindex: '0' }, contenido(f.id)));
  }

  function marcar(suave) {
    for (const [i, s] of [...tira.children].entries()) {
      const si = fichas[i].id === activa;
      s.setAttribute('aria-selected', si);
      s.tabIndex = si ? 0 : -1;
    }
    const s = solapa(activa);
    const maximo = tira.scrollWidth - tira.clientWidth;
    const destino = Math.max(0, Math.min(maximo, s.offsetLeft - (tira.clientWidth - s.offsetWidth) / 2));
    tira.scrollTo({ left: destino, behavior: suave && !sinMovimiento.matches ? 'smooth' : 'instant' });
    alCambiar(activa, posicion(activa), fichas.length);
    return destino;
  }

  // La ficha que se mueve se lleva pegada su solapa.
  function pegarSolapa(ficha, f, izquierda) {
    const copia = el('div', { class: `solapa volante ${f.color}`, 'aria-hidden': 'true' }, el('span', {}, f.titulo));
    copia.style.left = `${izquierda}px`;
    ficha.append(copia);
    return copia;
  }

  function ir(id, { animar = true, giro = 0 } = {}) {
    const hasta = posicion(id);
    if (hasta < 0 || id === activa) return;
    terminar?.();
    const desde = posicion(activa);
    const delante = hasta > desde;
    const vieja = hoja;
    const izquierdaVieja = desde >= 0 ? solapa(activa).offsetLeft - tira.scrollLeft : 0;
    const anterior = fichas[desde];
    activa = id;
    const nueva = crearFicha(fichas[hasta]);
    hoja = nueva;
    const desplazada = marcar(animar);

    if (!animar || !vieja || !anterior || sinMovimiento.matches) {
      escenario.replaceChildren(nueva);
      return;
    }
    vieja.removeAttribute('id');
    vieja.inert = true;
    vieja.style.transform = '';
    escenario.append(nueva);
    const movil = delante ? vieja : nueva;
    const copia = delante
      ? pegarSolapa(vieja, anterior, izquierdaVieja)
      : pegarSolapa(nueva, fichas[hasta], solapa(id).offsetLeft - desplazada);
    movil.classList.add('volando');

    const enPie = { transform: `rotateX(${delante ? giro : 0}deg)`, opacity: 1 };
    const media = { transform: 'rotateX(-58deg)', opacity: 1, offset: delante ? .72 : .28 };
    const caida = { transform: 'rotateX(-88deg)', opacity: 0 };
    const vuelo = movil.animate(delante ? [enPie, media, caida] : [caida, media, enPie], {
      duration: DURACION, easing: delante ? 'cubic-bezier(.45, 0, .85, .6)' : 'cubic-bezier(.15, .5, .4, 1)',
    });
    const quieta = delante ? nueva : vieja;
    const fondo = quieta.animate(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(8px)' }, { transform: 'translateY(0)' }], { duration: DURACION });
    terminar = () => {
      terminar = null;
      vuelo.cancel();
      fondo.cancel();
      movil.classList.remove('volando');
      copia.remove();
      vieja.remove();
    };
    const mia = terminar;
    vuelo.onfinish = () => { if (terminar === mia) mia(); };
  }

  const saltar = (paso, opciones) => {
    const f = fichas[posicion(activa) + paso];
    if (f) ir(f.id, opciones);
    return Boolean(f);
  };

  // Cambia el conjunto de fichas conservando la que se está leyendo si sigue ahí.
  function poner(lista, preferida = activa) {
    terminar?.();
    const conFoco = tira.contains(document.activeElement);
    const lectura = hoja?.firstElementChild.scrollTop ?? 0;
    const misma = preferida === activa;
    fichas = lista;
    tira.replaceChildren(...lista.map((f) =>
      el('button', { class: `solapa ${f.color}`, role: 'tab', type: 'button', title: f.titulo, 'aria-controls': 'ficha', onclick: () => ir(f.id) },
        el('span', {}, f.titulo))));
    activa = null;
    hoja = null;
    ir(posicion(preferida) < 0 ? lista[0].id : preferida, { animar: false });
    if (misma) hoja.firstElementChild.scrollTop = lectura;
    if (conFoco) solapa(activa).focus({ preventScroll: true });
  }

  function vaciar() {
    terminar?.();
    fichas = [];
    activa = null;
    hoja = null;
    tira.replaceChildren();
    escenario.replaceChildren();
  }

  tira.addEventListener('keydown', (e) => {
    const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (paso) saltar(paso);
    else if (e.key === 'Home') ir(fichas[0].id);
    else if (e.key === 'End') ir(fichas.at(-1).id);
    else return;
    e.preventDefault();
    solapa(activa).focus({ preventScroll: true });
  });
  tira.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    tira.scrollLeft += e.deltaY;
  }, { passive: false });

  // Deslizar con el dedo: la ficha se inclina mientras arrastras.
  let gesto = null;
  const giroDe = (dx) => (dx < 0 ? Math.max(-26, dx / 7) : Math.min(5, dx / 40));
  escenario.addEventListener('pointerdown', (e) => {
    gesto = e.isPrimary && e.pointerType !== 'mouse' && !e.target.closest('pre') ? { x: e.clientX, y: e.clientY, dx: 0 } : null;
  });
  escenario.addEventListener('pointermove', (e) => {
    if (!gesto || !e.isPrimary) return;
    const dx = e.clientX - gesto.x;
    if (!gesto.dx && (Math.abs(dx) < 12 || Math.abs(dx) < 1.5 * Math.abs(e.clientY - gesto.y))) return;
    if (!gesto.dx) terminar?.();
    gesto.dx = dx || .1;
    if (hoja && !sinMovimiento.matches) hoja.style.transform = `rotateX(${giroDe(dx)}deg)`;
  });
  const soltar = (vale) => () => {
    const dx = gesto?.dx;
    gesto = null;
    if (!dx || !hoja) return;
    const giro = giroDe(dx);
    const suelta = hoja;
    if (vale && Math.abs(dx) > 55 && saltar(dx < 0 ? 1 : -1, { giro })) return;
    suelta.style.transform = '';
    if (!sinMovimiento.matches) suelta.animate([{ transform: `rotateX(${giro}deg)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
  };
  escenario.addEventListener('pointerup', soltar(true));
  escenario.addEventListener('pointercancel', soltar(false));

  return { poner, ir, saltar, vaciar, get activa() { return activa; } };
}
