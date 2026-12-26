import test from 'node:test';
import assert from 'node:assert/strict';
import { crearCofre, abrirCofre, cifrar, descifrar, sellarCofre, ContrasenaIncorrecta } from '../js/cifrado.js';
import { leerNota, escribirNota, filtrar, ordenar, rutaDeIdea, nombreDeAdjunto, mismoContenido } from '../js/notas.js';
import { analizar, urlSegura, nombreAdjunto } from '../js/markdown.js';
import { crearCliente } from '../js/github.js';
import { crearBloqueo } from '../js/bloqueo.js';
import { crearGitHubFalso } from './github-falso.mjs';

test('cifrado: ida y vuelta, contraseña errónea, sal e IV únicos', async () => {
  const datos = { usuario: 'ana', token: 'github_pat_secreto' };
  const a = await crearCofre('una contraseña larga', datos);
  const b = await crearCofre('una contraseña larga', datos);
  assert.ok(!JSON.stringify(a.cofre).includes('secreto'));
  assert.notEqual(a.cofre.sal, b.cofre.sal);
  assert.notEqual(a.cofre.iv, b.cofre.iv);
  assert.equal(a.clave.extractable, false);
  assert.deepEqual((await abrirCofre('una contraseña larga', a.cofre)).datos, datos);
  await assert.rejects(abrirCofre('otra contraseña larga', a.cofre), ContrasenaIncorrecta);

  const nuevo = await sellarCofre(a.clave, a.sal, { usuario: 'ana', token: 'nuevo' });
  assert.equal((await abrirCofre('una contraseña larga', nuevo)).datos.token, 'nuevo');
  await assert.rejects(descifrar(a.clave, 'cofre', await cifrar(a.clave, 'borrador', {})));
});

test('notas: ida y vuelta con caracteres difíciles', () => {
  const n = {
    titulo: 'Él dijo: "no" # y \\ se fue', libro: "L'any", etiquetas: ['a, b', 'ñandú', 'x"y'], estado: 'usada',
    creada: '2026-01-02T03:04:05.000Z', modificada: '2026-01-03T03:04:05.000Z', cuerpo: '---\nno es frontmatter\n---\n\n  hola', extra: ['peso: 3', 'lista:', '  - x'],
  };
  assert.deepEqual(leerNota(escribirNota(n)), n);
  assert.ok(mismoContenido(n, { ...n, modificada: 'otra' }));
  assert.ok(!mismoContenido(n, { ...n, cuerpo: 'otra' }));
});

test('notas: frontmatter escrito a mano, o ausente', () => {
  const n = leerNota("\uFEFF---\r\ntítulo: Hola mundo # comentario\r\nlibro: 'It''s'\r\netiquetas:\r\n  - uno\r\n  - Uno\r\n  - dos\r\n---\r\nTexto\r\n");
  assert.deepEqual([n.titulo, n.libro, n.etiquetas, n.estado, n.cuerpo], ['Hola mundo', "It's", ['uno', 'dos'], 'semilla', 'Texto']);
  assert.equal(leerNota('solo texto', 'ideas/mi-nota.md').titulo, 'mi-nota');
  assert.equal(leerNota('---\nsin cierre').cuerpo, '---\nsin cierre');
});

test('notas: nombres de archivo seguros', () => {
  assert.match(rutaDeIdea('¡Ñandú / ../../etc!', new Date('2026-05-01')), /^ideas\/2026-05-01-nandu-etc-[a-z2-9]{4}\.md$/);
  assert.match(rutaDeIdea('日本'), /-idea-[a-z2-9]{4}\.md$/);
  assert.match(nombreDeAdjunto('Foto ñ.JPG'), /-foto-n-[a-z2-9]{6}\.jpg$/);
});

test('notas: filtrar y ordenar', () => {
  const i = (ruta, libro, creada, cuerpo = '', etiquetas = []) => ({ ruta, titulo: ruta, libro, creada, cuerpo, etiquetas, estado: 'semilla' });
  const ideas = [i('a', '', '3'), i('b', 'Zeta', '1', 'El dragón duerme', ['Magia']), i('c', 'Álamo', '1'), i('d', 'Álamo', '2')];
  assert.deepEqual(ordenar(ideas).map((x) => x.ruta), ['d', 'c', 'b', 'a']);
  assert.deepEqual(filtrar(ideas, { texto: 'DRAGON zeta' }).map((x) => x.ruta), ['b']);
  assert.deepEqual(filtrar(ideas, { etiqueta: 'magia', libro: 'Zeta' }).map((x) => x.ruta), ['b']);
  assert.equal(filtrar(ideas, { estado: 'usada' }).length, 0);
});

test('markdown: enlaces peligrosos y HTML quedan inertes', () => {
  for (const u of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'vbscript:x', '//malo.example', 'file:///etc/passwd', 'blob:https://x/y']) {
    assert.equal(urlSegura(u), null, u);
  }
  const tipos = (n) => n.flatMap((x) => [x.tipo, ...tipos(x.hijos ?? [])]);
  assert.deepEqual(tipos(analizar('<img src=x onerror=alert(1)><script>alert(1)</script>')), ['parrafo', 'texto']);
  assert.ok(!tipos(analizar('[clic](javascript:alert(1)) ![x](data:image/svg+xml,a)')).includes('enlace'));
  assert.equal(analizar('![x](https://rastreo.example/a.png)')[0].hijos[0].tipo, 'enlace');
  assert.equal(nombreAdjunto('../adjuntos/a%20b.png'), 'a b.png');
  for (const r of ['adjuntos/../ideas/x', 'adjuntos/..', 'adjuntos/%2e%2e%2fx', 'adjuntos/a?ref=x', 'otra/a.png']) assert.equal(nombreAdjunto(r), null, r);
});

test('markdown: sintaxis habitual', () => {
  const [t, p, l, c, cod, r] = analizar('# Uno #\n\nHola **fuerte *y* más** `x<y` ~~no~~ snake_case_aquí\notra\n\n- a\n  - b\n- [x] c\n\n> cita\n> dos\n\n```js\n**no**\n```\n---');
  assert.equal(t.nivel, 1); assert.equal(t.hijos[0].texto, 'Uno');
  assert.deepEqual(p.hijos.map((x) => x.tipo), ['texto', 'fuerte', 'texto', 'clave', 'texto', 'tachado', 'texto', 'salto', 'texto']);
  assert.deepEqual(p.hijos[1].hijos.map((x) => x.tipo), ['texto', 'enfasis', 'texto']);
  assert.equal(p.hijos[6].texto, ' snake_case_aquí');
  assert.equal(l.hijos.length, 2); assert.equal(l.hijos[0].hijos[1].tipo, 'lista'); assert.equal(l.hijos[1].tarea, true);
  assert.equal(c.tipo, 'cita'); assert.equal(cod.texto, '**no**'); assert.equal(r.tipo, 'regla');
  assert.equal(analizar('3. a\n4. b')[0].inicio, 3);
  const [ambos] = analizar('***a***')[0].hijos;
  assert.deepEqual([ambos.tipo, ambos.hijos[0].tipo, ambos.hijos[0].hijos[0].texto], ['fuerte', 'enfasis', 'a']);
});

test('markdown: entradas hostiles terminan pronto', () => {
  const t = Date.now();
  for (const s of ['[', '![', '*a ', '`', '``` ', '> ', '- ', '_', '**', '[a](', '~~a', '\n- ', '  - x\n', '\\', '*', '***a']) analizar(s.repeat(8000));
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

test('github: crear, editar, conflicto y borrado', async () => {
  const g = crearGitHubFalso();
  const c = crearCliente({ usuario: 'ana', token: g.token, fetch: g.fetch });
  await c.comprobar();
  assert.deepEqual(await c.listar('ideas'), []);
  const { sha } = await c.guardar('ideas/a.md', 'ñ uno', null);
  assert.deepEqual(await c.leer('ideas/a.md'), { sha, texto: 'ñ uno' });

  g.poner('ideas/a.md', 'cambio ajeno');
  for (const reciente of [false, true]) {
    const r = await c.guardar('ideas/a.md', 'lo mío', sha, reciente);
    assert.equal(r.conflicto, true); assert.equal(r.remota.texto, 'cambio ajeno');
    assert.equal((await c.borrar('ideas/a.md', sha, reciente)).conflicto, true);
  }
  assert.equal(g.archivos.get('ideas/a.md').toString(), 'cambio ajeno');

  g.archivos.clear();
  assert.deepEqual(await c.guardar('ideas/a.md', 'x', sha), { conflicto: true, remota: null });
  assert.equal((await c.borrar('ideas/a.md', sha)).conflicto, false);
});

test('github: un choque de commits sin cambio de la nota se reintenta', async () => {
  const g = crearGitHubFalso();
  const c = crearCliente({ usuario: 'ana', token: g.token, fetch: g.fetch });
  let fallos = 1;
  g.forzar = ({ metodo }) => metodo === 'PUT' && fallos-- > 0 && { status: 409 };
  assert.equal((await c.guardar('ideas/a.md', 'x', null)).conflicto, false);
});

test('github: cada fallo tiene su tipo', async () => {
  const g = crearGitHubFalso();
  const c = crearCliente({ usuario: 'ana', token: g.token, fetch: g.fetch });
  const tipo = (t) => (e) => e.tipo === t;
  g.forzar = () => ({ status: 401 }); await assert.rejects(c.listar('ideas'), tipo('token'));
  g.forzar = () => ({ status: 403 }); await assert.rejects(c.listar('ideas'), tipo('permiso'));
  g.forzar = () => ({ status: 403, headers: { 'x-ratelimit-remaining': '0' } }); await assert.rejects(c.listar('ideas'), tipo('limite'));
  g.forzar = () => ({ status: 404 }); await assert.rejects(c.listar('ideas'), tipo('repo')); // perder el acceso no es «carpeta vacía»
  g.forzar = null; g.privado = false; await assert.rejects(c.comprobar(), tipo('publico'));
  await assert.rejects(crearCliente({ usuario: 'a', token: 't', fetch: async () => { throw new TypeError(); } }).comprobar(), tipo('red'));
  c.cerrar(); await assert.rejects(c.comprobar(), tipo('cerrado'));
});

test('bloqueo: caduca a los 15 minutos y el toque que despierta no lo alarga', () => {
  let t = 0; let veces = 0;
  const b = crearBloqueo(() => veces++, { ahora: () => t });
  b.empezar();
  t = 14 * 60_000; b.actividad();
  t = 28 * 60_000; b.revisar(); assert.equal(veces, 0);
  t = 29 * 60_000; b.actividad(); assert.equal(veces, 1);
  b.actividad(); assert.equal(veces, 1);
});
