// Ideas <-> archivos .md con frontmatter, más búsqueda y orden.
import { azar } from './bytes.js';

export const ESTADOS = ['semilla', 'en desarrollo', 'usada', 'descartada'];

const CLAVES = {
  titulo: 'titulo', 'título': 'titulo', title: 'titulo',
  libro: 'libro',
  etiquetas: 'etiquetas', tags: 'etiquetas',
  estado: 'estado',
  creada: 'creada', modificada: 'modificada',
};

const unaLinea = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

export function limpiarEtiquetas(lista) {
  const vistas = new Map();
  for (const e of lista) {
    const limpia = unaLinea(e).replace(/^#/, '');
    if (limpia && !vistas.has(plano(limpia))) vistas.set(plano(limpia), limpia);
  }
  return [...vistas.values()];
}

function escalar(crudo) {
  const t = crudo.trim();
  if (t.startsWith('"')) {
    const m = /^"(?:[^"\\]|\\.)*"/.exec(t);
    if (m) try { return JSON.parse(m[0]); } catch { return m[0].slice(1, -1); }
    return t;
  }
  if (t.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'/.exec(t);
    return m ? m[1].replaceAll("''", "'") : t;
  }
  const sinComentario = t.replace(/\s+#.*$/, '');
  return sinComentario === '~' || sinComentario === 'null' ? '' : sinComentario;
}

function lista(crudo) {
  const t = crudo.trim().replace(/^\[/, '').replace(/\]\s*$/, '');
  return (t.match(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+/g) ?? []).map(escalar);
}

export function leerNota(texto, ruta = '') {
  const nota = { titulo: '', libro: '', etiquetas: [], estado: '', creada: '', modificada: '', cuerpo: '', extra: [] };
  const limpio = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lineas = limpio.split('\n');
  const fin = lineas[0].trimEnd() === '---' ? lineas.findIndex((l, i) => i > 0 && l.trimEnd() === '---') : -1;

  if (fin > 0) {
    let actual = null;
    for (const linea of lineas.slice(1, fin)) {
      const m = /^([^\s:#-][^:]*):(?:\s+(.*)|)$/.exec(linea);
      if (m) {
        actual = CLAVES[m[1].trim().toLowerCase()] ?? null;
        if (!actual) nota.extra.push(linea); // campos ajenos: se conservan tal cual
        else if (actual === 'etiquetas') nota.etiquetas = lista(m[2] ?? '');
        else nota[actual] = unaLinea(escalar(m[2] ?? ''));
      } else if (actual === 'etiquetas' && /^\s*-\s+/.test(linea)) {
        nota.etiquetas.push(escalar(linea.replace(/^\s*-\s+/, '')));
      } else if (!actual && linea.trim()) {
        nota.extra.push(linea);
      }
    }
    nota.cuerpo = lineas.slice(fin + 1).join('\n').replace(/^\n/, '').trimEnd();
  } else {
    nota.cuerpo = limpio.trimEnd();
  }
  nota.etiquetas = limpiarEtiquetas(nota.etiquetas);
  nota.titulo ||= ruta.split('/').pop().replace(/\.md$/i, '') || 'Sin título';
  nota.estado ||= ESTADOS[0];
  return nota;
}

// Las cadenas JSON son también YAML válido, así que no hay comillas que romper.
export function escribirNota(n) {
  const c = (v) => JSON.stringify(unaLinea(v));
  return [
    '---',
    `titulo: ${c(n.titulo)}`,
    `libro: ${c(n.libro)}`,
    `etiquetas: [${n.etiquetas.map(c).join(', ')}]`,
    `estado: ${c(n.estado)}`,
    `creada: ${c(n.creada)}`,
    `modificada: ${c(n.modificada)}`,
    ...(n.extra ?? []),
    '---',
    '',
    n.cuerpo.replace(/\r\n?/g, '\n').trimEnd(),
    '',
  ].join('\n');
}

export const mismoContenido = (a, b) =>
  escribirNota({ ...a, creada: '', modificada: '' }) === escribirNota({ ...b, creada: '', modificada: '' });

export const plano = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const trocear = (t, largo) => plano(t).replace(/[^a-z0-9]+/g, '-').slice(0, largo).replace(/^-+|-+$/g, '');

export function rutaDeIdea(titulo, fecha = new Date()) {
  return `ideas/${fecha.toISOString().slice(0, 10)}-${trocear(titulo, 50) || 'idea'}-${azar()}.md`;
}

export function nombreDeAdjunto(nombre, fecha = new Date()) {
  const punto = nombre.lastIndexOf('.');
  const extension = punto > 0 ? plano(nombre.slice(punto + 1)).replace(/[^a-z0-9]/g, '').slice(0, 10) : '';
  const base = trocear(punto > 0 ? nombre.slice(0, punto) : nombre, 40) || 'archivo';
  return `${fecha.toISOString().slice(0, 10)}-${base}-${azar(6)}${extension && `.${extension}`}`;
}

export function filtrar(ideas, { texto = '', libro = '', etiqueta = '', estado = '' }) {
  const palabras = plano(texto).split(/\s+/).filter(Boolean);
  return ideas.filter((i) => {
    if (libro && plano(i.libro) !== plano(libro)) return false;
    if (estado && plano(i.estado) !== plano(estado)) return false;
    if (etiqueta && !i.etiquetas.some((e) => plano(e) === plano(etiqueta))) return false;
    if (!palabras.length) return true;
    const pajar = plano([i.titulo, i.libro, i.estado, ...i.etiquetas, i.cuerpo].join('\n'));
    return palabras.every((p) => pajar.includes(p));
  });
}

// Por libro (sin libro, al final) y, dentro de cada uno, lo más nuevo primero.
export function ordenar(ideas) {
  return [...ideas].sort((a, b) =>
    (!a.libro - !b.libro)
    || a.libro.localeCompare(b.libro, 'es', { sensitivity: 'base' })
    || b.creada.localeCompare(a.creada)
    || a.ruta.localeCompare(b.ruta));
}
