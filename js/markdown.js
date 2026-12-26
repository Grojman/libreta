// Markdown -> árbol de nodos -> DOM. Nunca se genera ni se interpreta HTML:
// las etiquetas escritas en una nota se muestran como texto.
const PROFUNDIDAD = 12;
const VENTANA = 3000; // límite de búsqueda para enlaces, evita costes cuadráticos

const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?: +(.*)|)$/;
const REGLA = /^ {0,3}(?:(?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$/;
const TITULO = /^ {0,3}(#{1,6}) +(.*)$/;
const VALLA = /^ {0,3}(`{3,}|~{3,})([^`]*)$/;
const CITA = /^ {0,3}> ?(.*)$/;

export function urlSegura(cruda) {
  try {
    const u = new URL(cruda.trim());
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

export function nombreAdjunto(cruda) {
  const m = /^(?:\.{0,2}\/)?adjuntos\/([^/\\?#]+)$/.exec(cruda.trim());
  if (!m) return null;
  try {
    const nombre = decodeURIComponent(m[1]);
    return /[/\\]/.test(nombre) || /^\.+$/.test(nombre) ? null : nombre;
  } catch {
    return null;
  }
}

export const analizar = (texto) =>
  bloques(texto.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/^\t+/, (t) => '    '.repeat(t.length))), 0);

const empiezaBloque = (l) => TITULO.test(l) || VALLA.test(l) || CITA.test(l) || REGLA.test(l) || ITEM.test(l);

function bloques(lineas, prof) {
  const salida = [];
  let i = 0;
  while (i < lineas.length) {
    const linea = lineas[i];
    let m;
    if (!linea.trim()) { i++; continue; }

    if ((m = VALLA.exec(linea))) {
      const [marca] = m[1];
      const cierre = new RegExp(`^ {0,3}\\${marca}{${m[1].length},} *$`);
      const codigo = [];
      for (i++; i < lineas.length && !cierre.test(lineas[i]); i++) codigo.push(lineas[i]);
      i++;
      salida.push({ tipo: 'codigo', texto: codigo.join('\n') });
    } else if ((m = TITULO.exec(linea))) {
      salida.push({ tipo: 'titulo', nivel: m[1].length, hijos: enLinea(m[2].replace(/ +#+ *$/, '')) });
      i++;
    } else if (REGLA.test(linea)) {
      salida.push({ tipo: 'regla' });
      i++;
    } else if (prof < PROFUNDIDAD && CITA.test(linea)) {
      const dentro = [];
      while (i < lineas.length && (m = CITA.exec(lineas[i]))) { dentro.push(m[1]); i++; }
      salida.push({ tipo: 'cita', hijos: bloques(dentro, prof + 1) });
    } else if (prof < PROFUNDIDAD && ITEM.test(linea)) {
      const [nodo, siguiente] = lista(lineas, i, prof);
      salida.push(nodo);
      i = siguiente;
    } else {
      const parrafo = [linea.trim()];
      for (i++; i < lineas.length && lineas[i].trim() && !empiezaBloque(lineas[i]); i++) parrafo.push(lineas[i].trim());
      salida.push({ tipo: 'parrafo', hijos: enLinea(parrafo.join('\n')) });
    }
  }
  return salida;
}

function lista(lineas, i, prof) {
  const primero = ITEM.exec(lineas[i]);
  const base = primero[1].length;
  const ordenada = /\d/.test(primero[2]);
  const nodo = { tipo: 'lista', ordenada, inicio: ordenada ? parseInt(primero[2], 10) : 1, hijos: [] };

  while (i < lineas.length) {
    const m = ITEM.exec(lineas[i]);
    if (!m || m[1].length > base + 1 || m[1].length < base || /\d/.test(m[2]) !== ordenada || REGLA.test(lineas[i])) break;
    const sangria = m[1].length + m[2].length + 1;
    let texto = m[3] ?? '';
    const tarea = /^\[([ xX])\] +(.*)$/.exec(texto);
    if (tarea) texto = tarea[2];
    const dentro = [texto];
    for (i++; i < lineas.length; i++) {
      const l = lineas[i];
      if (!l.trim()) {
        const sig = lineas.slice(i, i + 20).find((x) => x.trim());
        if (!sig || /^ */.exec(sig)[0].length < base + 2) break;
        dentro.push('');
      } else if (/^ */.exec(l)[0].length >= base + 2) {
        dentro.push(l.slice(Math.min(/^ */.exec(l)[0].length, sangria)));
      } else if (dentro.at(-1).trim() && !empiezaBloque(l)) {
        dentro.push(l.trim());
      } else break;
    }
    const hijos = bloques(dentro, prof + 1);
    if (hijos[0]?.tipo === 'parrafo') hijos.splice(0, 1, ...hijos[0].hijos); // lista compacta
    nodo.hijos.push({ tipo: 'item', tarea: tarea ? tarea[1] !== ' ' : null, hijos });
    while (i < lineas.length && !lineas[i].trim() && lineas[i + 1] !== undefined && ITEM.test(lineas[i + 1])) i++;
  }
  return [nodo, i];
}

const MARCAS = [['**', 'fuerte'], ['__', 'fuerte'], ['~~', 'tachado'], ['*', 'enfasis'], ['_', 'enfasis']];

function enLinea(texto, prof = 0) {
  const salida = [];
  const sinCierre = new Set();
  let suelto = '';
  const soltar = () => { if (suelto) salida.push({ tipo: 'texto', texto: suelto }); suelto = ''; };
  const poner = (nodo) => { soltar(); salida.push(nodo); };

  for (let i = 0; i < texto.length;) {
    const c = texto[i];
    if (c === '\\' && /[!-/:-@[-`{-~]/.test(texto[i + 1] ?? '')) { suelto += texto[i + 1]; i += 2; continue; }
    if (c === '\n') { poner({ tipo: 'salto' }); i++; continue; }

    if (c === '`') {
      const marca = /^`+/.exec(texto.slice(i, i + 20))[0];
      const fin = sinCierre.has(marca) ? -1 : texto.indexOf(marca, i + marca.length);
      if (fin > 0) { poner({ tipo: 'clave', texto: texto.slice(i + marca.length, fin).trim() }); i = fin + marca.length; continue; }
      sinCierre.add(marca);
      suelto += marca; i += marca.length; continue;
    }

    if (prof < PROFUNDIDAD && (c === '[' || (c === '!' && texto[i + 1] === '['))) {
      const enlace = leerEnlace(texto, c === '!' ? i + 1 : i);
      if (enlace) {
        const adjunto = nombreAdjunto(enlace.destino);
        if (adjunto) poner({ tipo: 'adjunto', nombre: adjunto, imagen: c === '!', alt: enlace.rotulo });
        else {
          const href = urlSegura(enlace.destino);
          const hijos = enLinea(enlace.rotulo || enlace.destino, prof + 1);
          if (href) poner({ tipo: 'enlace', href, hijos }); // las imágenes externas quedan como enlace
          else { soltar(); salida.push(...hijos); }
        }
        i = enlace.fin;
        continue;
      }
    }

    if (c === 'h' && !/\w/.test(texto[i - 1] ?? '')) {
      const m = /^https?:\/\/[^\s<>"]+/.exec(texto.slice(i, i + 2000));
      const cruda = m?.[0].replace(/[.,;:!?)\]'»*_]+$/, '');
      const href = cruda && urlSegura(cruda);
      if (href) { poner({ tipo: 'enlace', href, hijos: [{ tipo: 'texto', texto: cruda }] }); i += cruda.length; continue; }
    }

    const marca = prof < PROFUNDIDAD && MARCAS.find(([s]) => texto.startsWith(s, i));
    if (marca) {
      const [s, tipo] = marca;
      const abre = /\S/.test(texto[i + s.length] ?? ' ') && !(s[0] === '_' && /[\p{L}\p{N}]/u.test(texto[i - 1] ?? ''));
      const fin = abre && !sinCierre.has(s) ? cierre(texto, s, i + s.length) : -1;
      if (fin > 0) { poner({ tipo, hijos: enLinea(texto.slice(i + s.length, fin), prof + 1) }); i = fin + s.length; continue; }
      if (abre) sinCierre.add(s);
      suelto += s; i += s.length; continue;
    }
    suelto += c;
    i++;
  }
  soltar();
  return salida;
}

function cierre(texto, s, desde) {
  for (let j = texto.indexOf(s, desde); j > 0; j = texto.indexOf(s, j + 1)) {
    if (j === desde || /\s/.test(texto[j - 1]) || texto[j - 1] === '\\') continue;
    if (s.length === 1 && texto[j + 1] === s) { j++; continue; } // es un ** o __ interior
    if (s[0] === '_' && /[\p{L}\p{N}]/u.test(texto[j + s.length] ?? '')) continue;
    if (s.length === 2 && texto[j + 2] === s[0]) return j + 1; // ***ambos***
    return j;
  }
  return -1;
}

function leerEnlace(texto, inicio) {
  const tope = Math.min(texto.length, inicio + VENTANA);
  let nivel = 0;
  let i = inicio;
  for (; i < tope; i++) {
    if (texto[i] === '\\') i++;
    else if (texto[i] === '[') nivel++;
    else if (texto[i] === ']' && --nivel === 0) break;
  }
  if (nivel || texto[i] !== ']' || texto[i + 1] !== '(') return null;
  const rotulo = texto.slice(inicio + 1, i);
  const desde = i + 2;
  nivel = 1;
  for (i = desde; i < tope; i++) {
    if (texto[i] === '\n') return null;
    if (texto[i] === '(') nivel++;
    else if (texto[i] === ')' && --nivel === 0) break;
  }
  if (nivel || i >= tope) return null;
  const destino = texto.slice(desde, i).trim().replace(/\s+["'(].*$/, '').replace(/^<(.*)>$/, '$1');
  return { rotulo, destino, fin: i + 1 };
}

const ETIQUETAS = { parrafo: 'p', cita: 'blockquote', fuerte: 'strong', enfasis: 'em', tachado: 's' };

// `adjunto(nodo)` devuelve el elemento que representa una imagen o archivo.
export function pintar(nodos, adjunto) {
  const crear = (n) => {
    if (n.tipo === 'texto') return document.createTextNode(n.texto);
    if (n.tipo === 'salto') return document.createElement('br');
    if (n.tipo === 'regla') return document.createElement('hr');
    if (n.tipo === 'adjunto') return adjunto(n);
    if (n.tipo === 'clave' || n.tipo === 'codigo') {
      const codigo = document.createElement('code');
      codigo.textContent = n.texto;
      if (n.tipo === 'clave') return codigo;
      const pre = document.createElement('pre');
      pre.append(codigo);
      return pre;
    }
    let e;
    if (n.tipo === 'titulo') e = document.createElement(`h${Math.min(n.nivel + 2, 6)}`);
    else if (n.tipo === 'lista') {
      e = document.createElement(n.ordenada ? 'ol' : 'ul');
      if (n.ordenada && n.inicio !== 1) e.start = n.inicio;
    } else if (n.tipo === 'item') {
      e = document.createElement('li');
      if (n.tarea !== null) {
        const caja = document.createElement('input');
        caja.type = 'checkbox';
        caja.disabled = true;
        caja.checked = n.tarea;
        e.className = 'tarea';
        e.append(caja, ' ');
      }
    } else if (n.tipo === 'enlace') {
      e = document.createElement('a');
      e.href = n.href;
      e.target = '_blank';
      e.rel = 'noopener noreferrer';
    } else e = document.createElement(ETIQUETAS[n.tipo]);
    e.append(...n.hijos.map(crear));
    return e;
  };
  const f = document.createDocumentFragment();
  f.append(...nodos.map(crear));
  return f;
}
