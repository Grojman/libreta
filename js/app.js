// Une todo: portada, sesión, sincronización y acciones.
import { $, el, brindis, preguntar, cerrarPregunta, fecha } from './ui.js';
import { crearCofre, abrirCofre, sellarCofre, cifrar, descifrar, ContrasenaIncorrecta, MIN_CONTRASENA } from './cifrado.js';
import { crearCliente } from './github.js';
import { ESTADOS, leerNota, escribirNota, mismoContenido, rutaDeIdea, nombreDeAdjunto, filtrar, ordenar, plano } from './notas.js';
import { analizar, pintar } from './markdown.js';
import { crearBloqueo } from './bloqueo.js';
import { crearFichero } from './fichero.js';
import { crearEditor } from './editor.js';

const COFRE = 'libreta.cofre';
const BORRADOR = 'libreta.borrador';
const TEMA = 'libreta.tema';
const INDICE = 'indice';
const MAX_ADJUNTO = 20 * 1024 * 1024;
const MAX_NOTA = 700_000;
const RECIENTE = 60_000; // margen por si la lista de GitHub va por detrás
const IMAGENES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };

// Todo lo sensible cuelga de `sesion`; bloquear es soltarla.
// { cliente, clave, sal, usuario, ideas, blobs, borradas, sincronizando, cargada, fallo }
let sesion = null;
let visibles = []; // ideas que pasan el filtro, en orden

const criterios = () => ({ texto: $('buscar').value, libro: $('filtro-libro').value, etiqueta: $('filtro-etiqueta').value, estado: $('filtro-estado').value });
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const fichero = crearFichero({
  contenido: (id) => (id === INDICE ? pintarIndice() : pintarIdea(sesion.ideas.get(id))),
  alCambiar(id, pos, total) {
    $('rotulo').textContent = !sesion.cargada ? (sesion.fallo ? 'Sin leer' : 'Abriendo…')
      : id === INDICE ? plural(total - 1, 'idea', 'ideas') : `${pos} de ${total - 1}`;
    $('anterior').disabled = pos === 0;
    $('siguiente').disabled = pos === total - 1;
  },
});

const editor = crearEditor({
  alGuardar: guardar,
  alEscribir: (datos) => sesion && guardarBorrador(sesion.clave, datos),
  alDescartar: quitarBorrador,
  subir: subirAdjunto,
  pintarCuerpo: (texto) => pintar(analizar(texto), pintarAdjunto),
});

const bloqueo = crearBloqueo(() => bloquear('Se ha bloqueado tras 15 minutos sin actividad.'));

/* ---------- Portada ---------- */

function leerCofre() {
  try {
    const c = JSON.parse(localStorage.getItem(COFRE));
    return c?.v === 1 && c.sal && c.iv && c.datos ? c : null;
  } catch {
    return null;
  }
}

function mostrarPortada(aviso = '') {
  const cofre = leerCofre();
  $('mesa').hidden = true;
  $('portada').hidden = false;
  $('form-abrir').hidden = !cofre;
  $('form-alta').hidden = Boolean(cofre);
  $('form-abrir').querySelector('.error').textContent = aviso;
  $(cofre ? 'abrir-contrasena' : 'alta-usuario').focus();
}

// Ejecuta el envío de un formulario mostrando progreso y errores en él.
function alEnviar(form, ocupado, accion) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const boton = form.querySelector('.principal');
    if (boton.disabled) return;
    const texto = boton.textContent;
    const error = form.querySelector('.error');
    boton.disabled = true;
    boton.textContent = ocupado;
    error.textContent = '';
    try {
      await accion();
    } catch (err) {
      if (err.tipo !== 'cerrado') error.textContent = err.message;
    } finally {
      boton.disabled = false;
      boton.textContent = texto;
    }
  });
}

function validarToken(id) {
  const token = $(id).value.trim();
  if (!/^github_pat_\w+$/.test(token)) throw new Error('Eso no parece un token fine-grained: deben empezar por «github_pat_».');
  return token;
}

alEnviar($('form-alta'), 'Comprobando…', async () => {
  const usuario = $('alta-usuario').value.trim().replace(/^@/, '');
  const contrasena = $('alta-contrasena').value;
  if (!/^[\w-]{1,39}$/.test(usuario)) throw new Error('El usuario de GitHub no es válido.');
  const token = validarToken('alta-token');
  if ([...contrasena].length < MIN_CONTRASENA) throw new Error(`La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres.`);
  if (contrasena !== $('alta-repetida').value) throw new Error('Las dos contraseñas no coinciden.');
  const cliente = crearCliente({ usuario, token });
  await cliente.comprobar();
  const { clave, sal, cofre } = await crearCofre(contrasena, { usuario, token });
  localStorage.setItem(COFRE, JSON.stringify(cofre));
  $('form-alta').reset();
  entrar({ cliente, clave, sal, usuario });
});

alEnviar($('form-abrir'), 'Abriendo…', async () => {
  const campo = $('abrir-contrasena');
  try {
    const { clave, sal, datos } = await abrirCofre(campo.value, leerCofre());
    entrar({ cliente: crearCliente(datos), clave, sal, usuario: datos.usuario });
  } catch (e) {
    if (e instanceof ContrasenaIncorrecta) campo.focus();
    throw e;
  } finally {
    campo.value = '';
  }
});

async function olvidar(titulo) {
  const r = await preguntar({
    titulo,
    contenido: [el('p', {}, 'Se borrarán de este navegador el token cifrado y cualquier borrador sin guardar. Tus ideas seguirán en GitHub. Para volver a entrar necesitarás un token; si no conservas el actual, crea otro.')],
    opciones: [{ valor: null, texto: 'Cancelar' }, { valor: 'si', texto: 'Olvidar este dispositivo', clase: 'peligro' }],
  });
  if (r !== 'si') return;
  bloquear();
  quitarBorrador();
  localStorage.removeItem(COFRE);
  mostrarPortada();
}
$('olvidar').addEventListener('click', () => olvidar('Sin la contraseña no se puede recuperar el token'));

/* ---------- Sesión ---------- */

function entrar(datos) {
  sesion = { ...datos, ideas: new Map(), blobs: new Map(), borradas: new Map(), sincronizando: false, cargada: false, fallo: false };
  $('portada').hidden = true;
  $('mesa').hidden = false;
  bloqueo.empezar();
  refrescar(INDICE);
  // Antes de nada: así una idea nueva no puede pisar el borrador pendiente.
  recuperarBorrador(sesion).then(() => sincronizar());
}

function bloquear(aviso) {
  const s = sesion;
  if (!s) return;
  const borrador = editor.borrador;
  sesion = null;
  bloqueo.parar();
  s.cliente.cerrar();
  if (borrador) guardarBorrador(s.clave, borrador);
  editor.cerrar();
  cerrarPregunta();
  cerrarToken();
  if ($('menu').matches(':popover-open')) $('menu').hidePopover();
  brindis('');
  fichero.vaciar();
  s.ideas.clear();
  visibles = [];
  for (const url of s.blobs.values()) url.then(URL.revokeObjectURL, () => {});
  s.blobs.clear();
  $('buscar').value = '';
  for (const id of ['filtro-libro', 'filtro-etiqueta', 'filtro-estado', 'libros']) $(id).replaceChildren();
  $('rotulo').textContent = '';
  mostrarPortada(aviso);
}

// Un único borrador, cifrado con la misma clave. `turno` impide que un cifrado
// en curso resucite un borrador ya descartado.
let turno = 0;
let avisadoBorrador = false;
async function guardarBorrador(clave, datos) {
  const mio = ++turno;
  try {
    const sobre = await cifrar(clave, 'borrador', datos);
    if (mio === turno) localStorage.setItem(BORRADOR, JSON.stringify(sobre));
  } catch {
    if (!avisadoBorrador) brindis('No queda espacio en el navegador para el borrador automático. Guarda la idea a menudo.');
    avisadoBorrador = true;
  }
}
function quitarBorrador() {
  turno++;
  localStorage.removeItem(BORRADOR);
}
async function recuperarBorrador(s) {
  const guardado = localStorage.getItem(BORRADOR);
  if (!guardado) return;
  let datos;
  try {
    datos = await descifrar(s.clave, 'borrador', JSON.parse(guardado));
  } catch {
    if (s === sesion) quitarBorrador();
    return;
  }
  if (s === sesion && !editor.idea) editor.abrir(datos, { esBorrador: true, aviso: 'He recuperado lo que estabas escribiendo. Aún no está guardado.' });
}

function tratar(e) {
  if (e.tipo === 'cerrado') return;
  if (e.tipo === 'token') pedirToken(e.message);
  else brindis(e.message);
}

/* ---------- Token ---------- */

function pedirToken(motivo) {
  $('token-motivo').textContent = motivo;
  if (!$('dialogo-token').open) $('dialogo-token').showModal();
}
function cerrarToken() {
  $('form-token').reset();
  $('form-token').querySelector('.error').textContent = '';
  if ($('dialogo-token').open) $('dialogo-token').close();
}
$('token-luego').addEventListener('click', cerrarToken);

alEnviar($('form-token'), 'Comprobando…', async () => {
  const s = sesion;
  const token = validarToken('token-nuevo');
  const cliente = crearCliente({ usuario: s.usuario, token });
  await cliente.comprobar();
  const cofre = await sellarCofre(s.clave, s.sal, { usuario: s.usuario, token });
  if (s !== sesion) return cliente.cerrar();
  localStorage.setItem(COFRE, JSON.stringify(cofre));
  s.cliente = cliente;
  cerrarToken();
  brindis('Token cambiado.');
  sincronizar();
});

/* ---------- Sincronización ---------- */

async function sincronizar({ silencioso = false } = {}) {
  const s = sesion;
  if (!s || s.sincronizando) return;
  s.sincronizando = true;
  const primera = !s.cargada;
  if (s.fallo) { s.fallo = false; refrescar(); }
  let cambios = 0;
  let fallidas = 0;
  try {
    const lista = (await s.cliente.listar('ideas')).filter((f) => /\.md$/i.test(f.ruta));
    const ahora = Date.now();
    const reciente = (t) => t && ahora - t < RECIENTE;
    const presentes = new Set(lista.map((f) => f.ruta));
    const pendientes = lista.filter((f) => {
      const local = s.ideas.get(f.ruta);
      return local?.sha !== f.sha && !reciente(local?.escrita) && !reciente(s.borradas.get(f.ruta));
    });
    const total = pendientes.length;
    const trabajar = async () => {
      for (let f; (f = pendientes.shift());) {
        try {
          const r = await s.cliente.leer(f.ruta);
          if (s !== sesion) return;
          if (r && !reciente(s.ideas.get(f.ruta)?.escrita)) {
            s.ideas.set(f.ruta, { ...leerNota(r.texto, f.ruta), ruta: f.ruta, sha: r.sha });
            cambios++;
          }
        } catch (e) {
          if (['cerrado', 'token', 'limite', 'red', 'repo'].includes(e.tipo)) { pendientes.length = 0; throw e; }
          fallidas++;
        }
        if (primera) $('rotulo').textContent = `Leyendo ${total - pendientes.length} de ${total}…`;
      }
    };
    await Promise.all(Array.from({ length: 6 }, trabajar));
    if (s !== sesion) return;
    for (const [ruta, idea] of s.ideas) {
      if (!presentes.has(ruta) && !reciente(idea.escrita)) { s.ideas.delete(ruta); cambios++; }
    }
    s.cargada = true;
    if (cambios || primera) refrescar();
    if (editor.idea?.sha && !reciente(s.ideas.get(editor.idea.ruta)?.escrita) && s.ideas.get(editor.idea.ruta)?.sha !== editor.idea.sha) {
      editor.mensaje('Esta idea ha cambiado en otro dispositivo. Sigue escribiendo: al guardar podrás elegir, sin perder nada.');
    }
    if (fallidas) brindis(`No he podido leer ${plural(fallidas, 'idea', 'ideas')}. Prueba a buscar cambios de nuevo.`);
    else if (lista.length >= 950) brindis(`Tienes ${lista.length} ideas. GitHub solo lista 1.000 archivos por carpeta: conviene archivar algunas.`);
    else if (!primera && cambios) brindis(`${plural(cambios, 'cambio traído', 'cambios traídos')} de otro dispositivo.`);
    else if (!primera && !silencioso) brindis('Todo está al día.');
  } catch (e) {
    if (s !== sesion) return;
    if (primera) { s.fallo = true; refrescar(); }
    if (!silencioso || e.tipo === 'token') tratar(e);
  } finally {
    s.sincronizando = false;
  }
}

/* ---------- Pintar ---------- */

function colorDe(libro) {
  if (!libro) return '';
  let h = 7;
  for (const c of plano(libro)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `color-${h % 8}`;
}

function refrescar(preferida) {
  const todas = ordenar([...sesion.ideas.values()]);
  const unicos = (lista) => [...new Map(lista.filter(Boolean).map((v) => [plano(v), v])).values()].sort((a, b) => a.localeCompare(b, 'es'));
  const libros = unicos(todas.map((i) => i.libro));
  const rellenar = (id, todos, valores) => {
    const antes = $(id).value;
    $(id).replaceChildren(el('option', { value: '' }, todos), ...valores.map((v) => el('option', { value: v }, v)));
    $(id).value = valores.includes(antes) ? antes : '';
  };
  rellenar('filtro-libro', 'Todos', libros);
  rellenar('filtro-etiqueta', 'Todas', unicos(todas.flatMap((i) => i.etiquetas)));
  rellenar('filtro-estado', 'Todos', [...new Set([...ESTADOS, ...unicos(todas.map((i) => i.estado))])]);
  $('libros').replaceChildren(...libros.map((v) => el('option', { value: v })));

  const activos = ['libro', 'etiqueta', 'estado'].filter((k) => criterios()[k]).length;
  $('ver-filtros').textContent = activos ? `Filtros (${activos})` : 'Filtros';
  $('ver-filtros').classList.toggle('activo', activos > 0);

  visibles = filtrar(todas, criterios());
  fichero.poner([
    { id: INDICE, titulo: 'Índice', color: '' },
    ...visibles.map((i) => ({ id: i.ruta, titulo: i.titulo, color: colorDe(i.libro) })),
  ], preferida);
}

function pintarIndice() {
  const s = sesion;
  const partes = [el('h2', {}, 'Índice')];
  if (!s.cargada && !s.fallo) partes.push(el('p', { class: 'vacio' }, 'Abriendo el fichero…'));
  else if (!s.cargada) {
    partes.push(el('p', { class: 'vacio' }, 'No he podido leer tus ideas.'), el('button', { onclick: () => sincronizar() }, 'Volver a intentarlo'));
  } else if (!s.ideas.size) partes.push(el('p', { class: 'vacio' }, 'El fichero está vacío. Pulsa «Nueva idea» para poner la primera ficha.'));
  else if (!visibles.length) {
    partes.push(el('p', { class: 'vacio' }, 'Ninguna idea coincide con lo que buscas.'), el('button', { onclick: quitarFiltros }, 'Ver todas las ideas'));
  }
  let libro = null;
  let ul;
  for (const i of visibles) {
    if (libro === null || plano(i.libro) !== plano(libro)) {
      libro = i.libro;
      ul = el('ul');
      partes.push(el('h3', {}, libro || 'Sin libro'), ul);
    }
    ul.append(el('li', {}, el('button', { onclick: () => fichero.ir(i.ruta) },
      el('span', { class: 'nombre' }, i.titulo), el('small', {}, i.estado))));
  }
  return el('div', { class: 'indice' }, partes);
}

function pintarIdea(i) {
  const filtro = (id, valor) => () => { $(id).value = valor; $('filtros').hidden = false; $('ver-filtros').setAttribute('aria-expanded', 'true'); alFiltrar(); };
  const creada = fecha(i.creada);
  const modificada = fecha(i.modificada);
  return [
    el('h2', {}, i.titulo),
    el('div', { class: 'datos' },
      el('span', { class: 'sello' }, i.estado),
      i.libro && el('span', {}, i.libro),
      i.etiquetas.map((e) => el('button', { type: 'button', title: `Ver las ideas con la etiqueta ${e}`, onclick: filtro('filtro-etiqueta', e) }, `#${e}`)),
      creada && el('span', {}, `Creada el ${creada}`),
      modificada && modificada !== creada && el('span', {}, `Modificada el ${modificada}`)),
    el('div', { class: 'cuerpo' }, pintar(analizar(i.cuerpo), pintarAdjunto)),
    el('div', { class: 'acciones' },
      el('button', { onclick: () => editor.abrir({ ...i }) }, 'Editar'),
      el('button', { class: 'peligro', onclick: () => borrar(i) }, 'Borrar')),
  ];
}

/* ---------- Adjuntos ---------- */

const extension = (nombre) => nombre.split('.').pop().toLowerCase();

// Solo las imágenes de mapa de bits se abren; el resto (también SVG y HTML)
// se descarga como binario para que nunca se ejecute en esta página.
function urlAdjunto(nombre) {
  const s = sesion;
  if (!s.blobs.has(nombre)) {
    const promesa = s.cliente.leerAdjunto(`adjuntos/${nombre}`).then((bytes) => {
      if (s !== sesion) throw new Error('bloqueada');
      return URL.createObjectURL(new Blob([bytes], { type: IMAGENES[extension(nombre)] ?? 'application/octet-stream' }));
    });
    promesa.catch(() => s.blobs.delete(nombre));
    s.blobs.set(nombre, promesa);
  }
  return s.blobs.get(nombre);
}

function pintarAdjunto({ nombre, alt, imagen }) {
  if (imagen && IMAGENES[extension(nombre)]) {
    const hueco = el('span', { class: 'adjunto-pendiente' }, 'Cargando imagen…');
    urlAdjunto(nombre).then(
      (src) => hueco.replaceWith(el('img', { src, alt: alt || nombre })),
      (e) => { hueco.textContent = `No se puede mostrar la imagen ${nombre}. ${e.message}`; });
    return hueco;
  }
  const boton = el('button', {
    type: 'button',
    async onclick() {
      boton.disabled = true;
      try {
        const href = await urlAdjunto(nombre);
        el('a', { href, download: nombre }).click();
      } catch (e) {
        if (sesion) tratar(e);
      } finally {
        boton.disabled = false;
      }
    },
  }, `Descargar ${alt || nombre}`);
  return boton;
}

async function subirAdjunto(archivo) {
  const s = sesion;
  if (archivo.size > MAX_ADJUNTO) throw new Error('supera el máximo de 20 MB.');
  const nombre = nombreDeAdjunto(archivo.name);
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  try {
    await s.cliente.subir(`adjuntos/${nombre}`, bytes);
  } catch (e) {
    if (e.tipo === 'token' && s === sesion) pedirToken(e.message);
    throw e;
  }
  const rotulo = archivo.name.replace(/[[\]\\\s]+/g, ' ').trim();
  // Ruta relativa a /ideas: así también se ve la imagen al leer la nota en GitHub.
  return `${IMAGENES[extension(nombre)] ? '!' : ''}[${rotulo}](../adjuntos/${nombre})\n`;
}

/* ---------- Guardar y borrar ---------- */

function nuevaIdea() {
  const libro = $('filtro-libro').value || sesion.ideas.get(fichero.activa)?.libro || '';
  editor.abrir({ ruta: null, sha: null, titulo: '', libro, etiquetas: [], estado: ESTADOS[0], creada: '', modificada: '', cuerpo: '', extra: [] });
}

const esReciente = (ruta) => Date.now() - (sesion.ideas.get(ruta)?.escrita ?? 0) < RECIENTE;

async function guardar(datos) {
  const s = sesion;
  const ahora = new Date().toISOString();
  // La ruta se fija antes de enviar: si se corta la red, reintentar no duplica.
  datos.ruta ??= rutaDeIdea(datos.titulo);
  editor.idea.ruta = datos.ruta;
  const idea = { ...datos, creada: datos.creada || ahora, modificada: ahora };
  const texto = escribirNota(idea);
  if (texto.length > MAX_NOTA) return editor.mensaje('La nota es demasiado larga para guardarla en un solo archivo. Divídela en dos.');
  editor.ocupar(true, 'Guardando…');
  await guardarBorrador(s.clave, datos);
  if (s !== sesion) return;
  try {
    const local = s.ideas.get(idea.ruta);
    const r = await s.cliente.guardar(idea.ruta, texto, idea.sha, Boolean(idea.sha) && local?.sha === idea.sha && esReciente(idea.ruta));
    if (s !== sesion) return;
    const remota = r.remota && { ...leerNota(r.remota.texto, idea.ruta), ruta: idea.ruta, sha: r.remota.sha };
    if (!r.conflicto) aceptar(s, { ...idea, sha: r.sha, escrita: Date.now() });
    else if (remota && mismoContenido(remota, idea)) aceptar(s, { ...remota, escrita: Date.now() }); // se guardó pese al corte
    else {
      editor.ocupar(false, 'Sin guardar: la idea ha cambiado en otro dispositivo.');
      await resolverConflicto(s, datos, remota);
    }
  } catch (e) {
    if (s !== sesion) return;
    editor.ocupar(false, `No se ha guardado. ${e.message}`);
    if (e.tipo === 'token') pedirToken(e.message);
  }
}

function aceptar(s, idea) {
  s.ideas.set(idea.ruta, idea);
  editor.cerrar();
  quitarBorrador();
  if (!filtrar([idea], criterios()).length) vaciarFiltros();
  refrescar(idea.ruta);
  brindis('Idea guardada.');
}

async function resolverConflicto(s, mia, remota) {
  const r = await preguntar({
    titulo: remota ? 'Esta idea ha cambiado en otro dispositivo' : 'Esta idea se ha borrado en otro dispositivo',
    contenido: remota
      ? [
        el('p', {}, 'No he sobrescrito nada. Esta es la versión que hay en GitHub:'),
        el('pre', { class: 'otra', tabindex: '0' }, `${remota.titulo}\n${[remota.libro, remota.estado, ...remota.etiquetas.map((e) => `#${e}`)].filter(Boolean).join(' · ')}\n\n${remota.cuerpo}`),
      ]
      : [el('p', {}, 'Tu texto sigue aquí. Puedes guardarlo como una idea nueva.')],
    opciones: [
      { valor: null, texto: 'Seguir editando' },
      { valor: 'otra', texto: remota ? 'Descartar la mía y abrir la otra' : 'Descartar la mía', clase: 'peligro' },
      { valor: 'copia', texto: remota ? 'Guardar la mía como copia' : 'Guardar como nueva', clase: 'principal' },
    ],
  });
  if (s !== sesion) return;
  if (remota) s.ideas.set(remota.ruta, remota);
  else s.ideas.delete(mia.ruta);
  if (r === 'copia') {
    const copia = { ...mia, ruta: null, sha: null, creada: '', titulo: remota ? `${mia.titulo} (copia)` : mia.titulo };
    editor.abrir(copia, { esBorrador: true });
    await guardar(copia);
  } else if (r === 'otra') {
    editor.cerrar();
    quitarBorrador();
    refrescar(remota ? remota.ruta : INDICE);
  } else refrescar();
}

async function borrar(idea) {
  const s = sesion;
  const r = await preguntar({
    titulo: `¿Borrar «${idea.titulo}»?`,
    contenido: [el('p', {}, 'La ficha saldrá del fichero. Sus adjuntos no se borran, y el historial del repositorio conserva una copia.')],
    opciones: [{ valor: null, texto: 'Cancelar' }, { valor: 'si', texto: 'Borrar la idea', clase: 'peligro' }],
  });
  if (r !== 'si' || s !== sesion) return;
  brindis('Borrando…');
  try {
    const res = await s.cliente.borrar(idea.ruta, idea.sha, esReciente(idea.ruta));
    if (s !== sesion) return;
    if (res.conflicto) {
      s.ideas.set(idea.ruta, { ...leerNota(res.remota.texto, idea.ruta), ruta: idea.ruta, sha: res.remota.sha });
      refrescar();
      brindis('No la he borrado: ha cambiado en otro dispositivo. Ya ves aquí la versión nueva.', 8000);
      return;
    }
    s.ideas.delete(idea.ruta);
    s.borradas.set(idea.ruta, Date.now());
    refrescar();
    brindis('Idea borrada.');
  } catch (e) {
    if (s === sesion) tratar(e);
  }
}

/* ---------- Controles ---------- */

function vaciarFiltros() {
  for (const id of ['buscar', 'filtro-libro', 'filtro-etiqueta', 'filtro-estado']) $(id).value = '';
}
function quitarFiltros() {
  vaciarFiltros();
  refrescar(INDICE);
}
function alFiltrar() {
  refrescar(INDICE);
}

$('buscar').addEventListener('input', alFiltrar);
for (const id of ['filtro-libro', 'filtro-etiqueta', 'filtro-estado']) $(id).addEventListener('change', alFiltrar);
$('limpiar').addEventListener('click', quitarFiltros);
$('ver-filtros').addEventListener('click', () => {
  $('filtros').hidden = !$('filtros').hidden;
  $('ver-filtros').setAttribute('aria-expanded', !$('filtros').hidden);
});
$('anterior').addEventListener('click', () => fichero.saltar(-1));
$('siguiente').addEventListener('click', () => fichero.saltar(1));
$('nueva').addEventListener('click', nuevaIdea);
$('bloquear').addEventListener('click', () => bloquear());
$('menu').addEventListener('click', (e) => { if (e.target.id !== 'tema') $('menu').hidePopover(); });
$('actualizar').addEventListener('click', () => sincronizar());
$('cambiar-token').addEventListener('click', () => pedirToken('Pega aquí un token nuevo. Sustituirá al actual, cifrado con la misma contraseña.'));
$('desconectar').addEventListener('click', () => olvidar('¿Olvidar este dispositivo?'));

const TEMAS = { auto: 'automático', claro: 'claro', oscuro: 'oscuro' };
function aplicarTema(tema) {
  if (tema === 'auto') delete document.documentElement.dataset.tema;
  else document.documentElement.dataset.tema = tema;
  $('tema').textContent = `Tema: ${TEMAS[tema]}`;
}
$('tema').addEventListener('click', () => {
  const orden = Object.keys(TEMAS);
  const actual = document.documentElement.dataset.tema ?? 'auto';
  const tema = orden[(orden.indexOf(actual) + 1) % orden.length];
  localStorage.setItem(TEMA, tema);
  aplicarTema(tema);
});

for (const tipo of ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel', 'touchmove']) {
  addEventListener(tipo, bloqueo.actividad, { capture: true, passive: true });
}
function alVolver() {
  if (document.visibilityState === 'visible' && !bloqueo.revisar() && sesion?.cargada) sincronizar({ silencioso: true });
}
document.addEventListener('visibilitychange', alVolver);
addEventListener('pageshow', (e) => { if (e.persisted) alVolver(); });
setInterval(alVolver, 120_000);

/* ---------- Arranque ---------- */

const temaGuardado = localStorage.getItem(TEMA);
aplicarTema(Object.hasOwn(TEMAS, temaGuardado ?? '') ? temaGuardado : 'auto');
if (window.top !== window.self) {
  document.body.replaceChildren(el('p', { class: 'sin-js' }, 'Por seguridad, la libreta no funciona incrustada en otra página.'));
} else if (!globalThis.crypto?.subtle) {
  document.body.replaceChildren(el('p', { class: 'sin-js' }, 'La libreta necesita HTTPS y un navegador actual para cifrar tu token.'));
} else {
  mostrarPortada();
}
