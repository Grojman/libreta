// Cliente de la API de contenidos de GitHub. El token vive solo en este cierre.
import { aBase64, deBase64, aBytes, aTexto } from './bytes.js';

export const REPO = 'libreta-datos';

export class ErrorGitHub extends Error {
  constructor(tipo, mensaje) {
    super(mensaje);
    this.tipo = tipo;
  }
}

const MENSAJES = {
  token: 'Tu token de GitHub ha caducado, se ha revocado o no es correcto. Crea uno nuevo y cámbialo aquí; tus ideas siguen a salvo en GitHub.',
  permiso: `El token no tiene permiso para hacer esto. Necesita «Contents: Read and write» sobre ${REPO}.`,
  red: 'No hay conexión con GitHub. Comprueba tu red y vuelve a intentarlo.',
  conflicto: 'La nota ha cambiado en otro dispositivo.',
  noexiste: 'GitHub no encuentra ese archivo.',
  grande: 'El archivo es demasiado grande.',
  cerrado: 'La libreta está bloqueada.',
  publico: `El repositorio ${REPO} es público: cualquiera podría leer tus ideas. Hazlo privado en GitHub y vuelve a intentarlo.`,
};

const error = (tipo) => new ErrorGitHub(tipo, MENSAJES[tipo]);

function errorDeRespuesta(r) {
  const espera = r.headers.get('retry-after');
  const agotado = r.headers.get('x-ratelimit-remaining') === '0';
  if (r.status === 401) return error('token');
  if (r.status === 429 || (r.status === 403 && (espera || agotado))) {
    const reinicio = Number(r.headers.get('x-ratelimit-reset')) * 1000;
    const segundos = Number(espera) || Math.max(60, Math.round((reinicio - Date.now()) / 1000) || 60);
    const minutos = Math.ceil(segundos / 60);
    return new ErrorGitHub('limite', `GitHub pide una pausa por exceso de peticiones. Prueba dentro de ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`);
  }
  if (r.status === 403) return error('permiso');
  if (r.status === 404) return error('noexiste');
  if (r.status === 409 || r.status === 422) return error('conflicto');
  if (r.status === 413) return error('grande');
  return new ErrorGitHub('otro', `GitHub ha respondido con un error (${r.status}). Vuelve a intentarlo en un rato.`);
}

export function crearCliente({ usuario, token, fetch: pedir = (...a) => globalThis.fetch(...a) }) {
  const raiz = `https://api.github.com/repos/${encodeURIComponent(usuario)}/${REPO}`;
  const corte = new AbortController();
  const url = (ruta) => `${raiz}/contents/${ruta.split('/').map(encodeURIComponent).join('/')}`;

  async function peticion(direccion, { metodo = 'GET', cuerpo, crudo = false } = {}) {
    if (corte.signal.aborted) throw error('cerrado');
    try {
      const r = await pedir(direccion, {
        method: metodo,
        headers: {
          Accept: crudo ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: cuerpo && JSON.stringify(cuerpo),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: corte.signal,
      });
      if (!r.ok) throw errorDeRespuesta(r);
      return crudo ? new Uint8Array(await r.arrayBuffer()) : await r.json();
    } catch (e) {
      if (e instanceof ErrorGitHub) throw e;
      throw error(corte.signal.aborted ? 'cerrado' : 'red');
    }
  }

  async function comprobar() {
    let repo;
    try {
      repo = await peticion(raiz);
    } catch (e) {
      if (e.tipo !== 'noexiste') throw e;
      throw new ErrorGitHub('repo', `No encuentro el repositorio «${REPO}» de ${usuario}. Comprueba el usuario, que el repositorio exista y que el token tenga acceso a él.`);
    }
    if (repo.private !== true) throw error('publico');
  }

  // Un 404 puede ser «no existe» o «el token ha perdido el acceso»:
  // comprobar() lanza un error en el segundo caso.
  async function siExiste(promesa, alternativa) {
    try {
      return await promesa;
    } catch (e) {
      if (e.tipo !== 'noexiste') throw e;
      await comprobar();
      return alternativa;
    }
  }

  async function leer(ruta) {
    const f = await siExiste(peticion(url(ruta)), null);
    if (!f) return null;
    if (f.encoding !== 'base64') throw error('grande');
    return { sha: f.sha, texto: aTexto(deBase64(f.content)) };
  }

  const escribir = async (ruta, bytes, sha, mensaje) =>
    (await peticion(url(ruta), {
      metodo: 'PUT',
      cuerpo: { message: mensaje, content: aBase64(bytes), ...(sha && { sha }) },
    })).content.sha;

  // Ejecuta una escritura solo si el archivo sigue en la versión `base`
  // (null = no existía). GitHub vuelve a comprobar el sha al escribir.
  async function siNoCambio(ruta, base, reciente, accion) {
    // Tras escribir nosotros, la lectura de GitHub puede ir unos segundos
    // por detrás; entonces basta con la comprobación de la propia escritura.
    if (!reciente) {
      const remota = await leer(ruta);
      if ((remota?.sha ?? null) !== base) return { conflicto: true, remota };
    }
    for (let intento = 0; ; intento++) {
      try {
        return { conflicto: false, sha: await accion() };
      } catch (e) {
        if (e.tipo !== 'conflicto' && e.tipo !== 'noexiste') throw e;
        const remota = await leer(ruta);
        if ((remota?.sha ?? null) !== base) return { conflicto: true, remota };
        if (intento) throw e; // mismo sha: chocó con otro commit; un reintento
      }
    }
  }

  return {
    comprobar,
    leer,
    async listar(carpeta) {
      const lista = await siExiste(peticion(url(carpeta)), []);
      return lista.filter((f) => f.type === 'file').map(({ path, sha }) => ({ ruta: path, sha }));
    },
    leerAdjunto: (ruta) => peticion(url(ruta), { crudo: true }),
    subir: (ruta, bytes) => escribir(ruta, bytes, null, `Adjunto: ${ruta}`),
    guardar: (ruta, texto, base, reciente = false) =>
      siNoCambio(ruta, base, reciente, () => escribir(ruta, aBytes(texto), base, `${base ? 'Edita' : 'Crea'} ${ruta}`)),
    async borrar(ruta, base, reciente = false) {
      const r = await siNoCambio(ruta, base, reciente, async () => {
        await peticion(url(ruta), { metodo: 'DELETE', cuerpo: { message: `Borra ${ruta}`, sha: base } });
      });
      return r.conflicto && !r.remota ? { conflicto: false } : r; // ya estaba borrada
    },
    cerrar: () => corte.abort(),
  };
}
