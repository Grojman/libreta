// La hoja de escritura. No guarda nada por su cuenta: avisa a quien la abre.
import { $, el, preguntar } from './ui.js';
import { ESTADOS, limpiarEtiquetas } from './notas.js';

const CAMPOS = ['e-titulo', 'e-libro', 'e-estado', 'e-etiquetas', 'e-cuerpo'];

// alGuardar(datos), alEscribir(datos) con retardo, alDescartar(),
// subir(archivo) -> texto Markdown, pintarCuerpo(texto) -> nodos
export function crearEditor({ alGuardar, alEscribir, alDescartar, subir, pintarCuerpo }) {
  const d = $('editor');
  let base = null; // idea de partida: { ruta, sha, creada, extra, ... }
  let sucio = false;
  let ocupado = false;
  let reloj;

  const datos = () => ({
    ...base,
    titulo: $('e-titulo').value.trim(),
    libro: $('e-libro').value.trim(),
    estado: $('e-estado').value,
    etiquetas: limpiarEtiquetas($('e-etiquetas').value.split(',')),
    cuerpo: $('e-cuerpo').value,
  });

  function mensaje(texto = '') {
    $('editor-aviso').textContent = texto;
    $('editor-aviso').hidden = !texto;
  }

  function cambio() {
    sucio = true;
    clearTimeout(reloj);
    reloj = setTimeout(() => alEscribir(datos()), 500);
  }

  function modo(ver) {
    $('modo-ver').setAttribute('aria-pressed', ver);
    $('modo-escribir').setAttribute('aria-pressed', !ver);
    $('e-cuerpo').hidden = ver;
    $('e-vista').hidden = !ver;
    $('e-vista').replaceChildren(...(ver ? [pintarCuerpo($('e-cuerpo').value)] : []));
  }

  function ocupar(si, texto) {
    ocupado = si;
    $('editor-guardar').disabled = $('editor-cancelar').disabled = $('adjuntar').disabled = si;
    for (const id of CAMPOS) $(id).disabled = si;
    if (texto !== undefined) mensaje(texto);
  }

  function abrir(idea, { esBorrador = false, aviso = '' } = {}) {
    clearTimeout(reloj);
    base = idea;
    $('editor-titulo').textContent = idea.sha ? 'Editar idea' : 'Nueva idea';
    $('e-estado').replaceChildren(...[...new Set([...ESTADOS, idea.estado])].map((e) => el('option', { value: e }, e)));
    $('e-titulo').value = idea.titulo;
    $('e-libro').value = idea.libro;
    $('e-estado').value = idea.estado;
    $('e-etiquetas').value = idea.etiquetas.join(', ');
    $('e-cuerpo').value = idea.cuerpo;
    modo(false);
    ocupar(false, aviso);
    sucio = esBorrador;
    if (!d.open) d.showModal();
    $(idea.sha ? 'e-cuerpo' : 'e-titulo').focus();
    if (idea.sha) $('e-cuerpo').setSelectionRange(0, 0);
  }

  // Cierra y vacía los campos: al bloquear no debe quedar texto en la página.
  function cerrar() {
    clearTimeout(reloj);
    base = null;
    sucio = false;
    ocupado = false;
    for (const id of CAMPOS) $(id).value = '';
    $('e-vista').replaceChildren();
    $('archivos').value = '';
    mensaje();
    if (d.open) d.close();
  }

  async function cancelar() {
    if (ocupado) return;
    if (sucio) {
      const mia = base;
      const r = await preguntar({
        titulo: '¿Descartar los cambios?',
        contenido: [el('p', {}, 'Lo que has escrito desde la última vez que guardaste se perderá.')],
        opciones: [{ valor: null, texto: 'Seguir escribiendo' }, { valor: 'si', texto: 'Descartar', clase: 'peligro' }],
      });
      if (r !== 'si' || base !== mia) return;
    }
    cerrar();
    alDescartar();
  }

  async function adjuntar(archivos) {
    if (ocupado || !archivos.length) return;
    const mia = base;
    const zona = $('e-cuerpo');
    let { selectionStart: a, selectionEnd: b } = zona;
    const fallos = [];
    for (const [i, archivo] of archivos.entries()) {
      ocupar(true, `Subiendo ${archivo.name} (${i + 1} de ${archivos.length})…`);
      try {
        const texto = await subir(archivo);
        if (base !== mia) return; // se bloqueó mientras tanto
        zona.setRangeText(texto, a, b, 'end');
        a = b = zona.selectionEnd;
        cambio();
      } catch (e) {
        if (base !== mia) return;
        fallos.push(`${archivo.name}: ${e.message}`);
      }
    }
    ocupar(false, fallos.join(' '));
    if (!$('e-vista').hidden) modo(true);
    else zona.focus();
  }

  for (const id of CAMPOS) $(id).addEventListener('input', cambio);
  // En los campos cortos, Intro pasa al siguiente en vez de guardar.
  for (const [i, id] of CAMPOS.slice(0, -1).entries()) {
    $(id).addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || id === 'e-estado') return;
      e.preventDefault();
      $(CAMPOS[i + 1]).focus();
    });
  }
  $('modo-ver').addEventListener('click', () => modo(true));
  $('modo-escribir').addEventListener('click', () => { modo(false); $('e-cuerpo').focus(); });
  $('editor-cancelar').addEventListener('click', cancelar);
  d.addEventListener('cancel', (e) => { if (e.target === d) { e.preventDefault(); cancelar(); } });
  $('adjuntar').addEventListener('click', () => $('archivos').click());
  $('archivos').addEventListener('change', (e) => {
    const lista = [...e.target.files];
    e.target.value = '';
    adjuntar(lista);
  });
  $('e-cuerpo').addEventListener('paste', (e) => {
    if (!e.clipboardData.files.length || e.clipboardData.types.includes('text/plain')) return;
    e.preventDefault();
    adjuntar([...e.clipboardData.files]);
  });
  $('form-editor').addEventListener('submit', (e) => {
    e.preventDefault();
    if (ocupado || !base) return;
    if (!$('e-titulo').value.trim()) { mensaje('Ponle un título para que tenga su solapa.'); $('e-titulo').focus(); return; }
    alGuardar(datos());
  });
  addEventListener('beforeunload', (e) => { if (sucio) e.preventDefault(); });

  return {
    abrir, cerrar, ocupar, mensaje,
    get idea() { return base; },
    get borrador() { return base && sucio ? datos() : null; },
  };
}
