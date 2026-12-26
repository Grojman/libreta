// GitHub simulado en memoria: lo usan las pruebas de Node y las del navegador.
import { createHash } from 'node:crypto';

export function crearGitHubFalso({ usuario = 'ana', token = 'github_pat_valido' } = {}) {
  const archivos = new Map(); // ruta -> Buffer
  const g = { archivos, token, privado: true, registro: [], forzar: null };
  g.sha = (b) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
  g.poner = (ruta, texto) => archivos.set(ruta, Buffer.from(texto));

  g.atender = ({ metodo, url, cabeceras, cuerpo }) => {
    const h = Object.fromEntries(Object.entries(cabeceras).map(([k, v]) => [k.toLowerCase(), v]));
    const json = (status, cuerpo, headers = {}) => ({ status, headers, body: Buffer.from(JSON.stringify(cuerpo)) });
    const ruta = decodeURIComponent(new URL(url).pathname);
    g.registro.push(`${metodo} ${ruta}`);
    const forzado = g.forzar?.({ metodo, ruta });
    if (forzado) return json(forzado.status, {}, forzado.headers);
    if (h.authorization !== `Bearer ${g.token}`) return json(401, { message: 'Bad credentials' });
    const raiz = `/repos/${usuario}/libreta-datos`;
    if (ruta === raiz) return json(200, { private: g.privado });
    if (!ruta.startsWith(`${raiz}/contents/`)) return json(404, {});
    const f = ruta.slice(`${raiz}/contents/`.length);
    const actual = archivos.get(f);
    const datos = cuerpo ? JSON.parse(cuerpo) : null;

    if (metodo === 'GET') {
      if (actual) {
        if (h.accept.includes('raw')) return { status: 200, headers: {}, body: actual };
        return json(200, { type: 'file', path: f, sha: g.sha(actual), encoding: 'base64', content: actual.toString('base64').replace(/(.{60})/g, '$1\n') });
      }
      const hijos = [...archivos].filter(([r]) => r.startsWith(`${f}/`));
      return hijos.length ? json(200, hijos.map(([path, b]) => ({ type: 'file', path, sha: g.sha(b) }))) : json(404, {});
    }
    if (actual && !datos.sha) return json(422, {});
    if (datos.sha && (!actual || datos.sha !== g.sha(actual))) return json(409, {});
    if (metodo === 'DELETE') { archivos.delete(f); return json(200, {}); }
    const nuevo = Buffer.from(datos.content, 'base64');
    archivos.set(f, nuevo);
    return json(actual ? 200 : 201, { content: { path: f, sha: g.sha(nuevo) } });
  };

  g.fetch = async (url, o) => {
    const r = g.atender({ metodo: o.method, url, cabeceras: o.headers, cuerpo: o.body });
    return new Response(r.body, { status: r.status, headers: r.headers });
  };
  return g;
}
