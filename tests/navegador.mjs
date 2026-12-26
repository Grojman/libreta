// Prueba completa en Chromium, sin dependencias: node tests/navegador.mjs [carpeta-capturas]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import assert from 'node:assert/strict';
import { crearGitHubFalso } from './github-falso.mjs';
import { escribirNota } from '../js/notas.js';

const capturas = process.argv[2];
if (capturas) await mkdir(capturas, { recursive: true });
const raiz = new URL('..', import.meta.url).pathname;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const servidor = createServer(async (q, r) => {
  const ruta = q.url === '/' ? '/index.html' : q.url.split('?')[0];
  if (ruta === '/marco') { r.setHeader('content-type', 'text/html'); return r.end('<iframe src="/" width=600 height=400></iframe>'); }
  try {
    const b = await readFile(join(raiz, ruta));
    r.setHeader('content-type', MIME[extname(ruta)] ?? 'text/plain');
    r.end(b);
  } catch { r.statusCode = 404; r.end(); }
}).listen(0);
await new Promise((ok) => servidor.once('listening', ok));
const base = `http://localhost:${servidor.address().port}/`;

const g = crearGitHubFalso();
const idea = (titulo, libro, etiquetas, estado, cuerpo, dia) => escribirNota({ titulo, libro, etiquetas, estado, cuerpo, creada: `2026-0${dia}-02T10:00:00.000Z`, modificada: `2026-0${dia}-04T10:00:00.000Z` });
g.poner('ideas/faro.md', idea('El faro que escucha', 'La costa muda', ['misterio', 'mar'], 'en desarrollo', 'El farero descubre que la luz **responde** a las voces.\n\n- ¿Quién apagó el faro en 1931?\n- La hija guarda el *cuaderno de bitácora*\n\n> Nadie enciende un faro para que lo oigan.\n\n![mapa](../adjuntos/mapa.png)\n\n[plano](../adjuntos/plano.svg)\n\n<img src=x onerror="window.pirata=1"><script>window.pirata=1</script> [no](javascript:window.pirata=1)', 5));
g.poner('ideas/marea.md', idea('Marea de papel', 'La costa muda', ['mar'], 'semilla', 'Las cartas vuelven con la marea.', 4));
g.poner('ideas/reloj.md', idea('La relojera ciega', 'Doce campanas', ['personaje'], 'usada', 'Repara relojes de oído.', 3));
g.poner('ideas/tren.md', idea('Último tren a Soria', '', ['viaje'], 'descartada', 'Un vagón que no figura en ningún horario.', 2));
g.archivos.set('adjuntos/mapa.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
g.poner('adjuntos/plano.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>parent.pirata=1</script></svg>');

const perfil = await mkdtemp(join(tmpdir(), 'libreta-'));
const navegador = spawn(process.env.CHROMIUM ?? 'google-chrome', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const ws = await new Promise((ok, mal) => {
  let t = '';
  navegador.stderr.on('data', (d) => { t += d; const m = /ws:\/\/\S+/.exec(t); if (m) ok(m[0]); });
  navegador.on('exit', () => mal(new Error(t)));
});
const puerto = new URL(ws).port;
const pagina = (await (await fetch(`http://localhost:${puerto}/json`)).json()).find((p) => p.type === 'page');
const s = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise((ok) => { s.onopen = ok; });
let n = 0;
const espera = new Map();
const problemas = [];
const cdp = (method, params = {}) => new Promise((ok, mal) => { espera.set(++n, { ok, mal, method }); s.send(JSON.stringify({ id: n, method, params })); });
s.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) { const e = espera.get(m.id); espera.delete(m.id); return m.error ? e.mal(new Error(`${e.method}: ${m.error.message}`)) : e.ok(m.result); }
  if (m.method === 'Runtime.exceptionThrown') problemas.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && /Content Security|TrustedHTML/i.test(m.params.entry.text)) problemas.push(m.params.entry.text);
  if (m.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true });
  if (m.method === 'Fetch.requestPaused') {
    const q = m.params.request;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-github-api-version', 'access-control-allow-methods': 'GET, PUT, DELETE' };
    const r = q.method === 'OPTIONS' ? { status: 204, headers: {}, body: Buffer.alloc(0) } : g.atender({ metodo: q.method, url: q.url, cabeceras: q.headers, cuerpo: q.postData });
    cdp('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: r.status, body: r.body.toString('base64'), responseHeaders: Object.entries({ ...cors, ...r.headers }).map(([name, value]) => ({ name, value })) });
  }
};
const js = async (codigo) => {
  const r = await cdp('Runtime.evaluate', { expression: codigo, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(`${codigo}\n${r.exceptionDetails.exception?.description}`);
  return r.result.value;
};
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const hasta = async (codigo) => {
  for (let i = 0; i < 100; i++) { if (await js(codigo)) return; await dormir(60); }
  throw new Error(`No se cumple: ${codigo}\nEn pantalla: ${await js('document.body.innerText.slice(0, 900)')}`);
};
const poner = (id, v) => js(`{const e=document.getElementById(${JSON.stringify(id)}); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))}`);
const clic = (id) => js(`document.getElementById(${JSON.stringify(id)}).click()`);
const boton = (texto, dentro = 'body') => js(`{const b=[...document.querySelectorAll(${JSON.stringify(`${dentro} button`)})].find(b=>b.textContent.trim()===${JSON.stringify(texto)}); if(!b) throw new Error('sin botón: '+${JSON.stringify(texto)}); b.click()}`);
const solapa = (texto) => js(`[...document.querySelectorAll('#tira .solapa')].find(b=>b.textContent===${JSON.stringify(texto)}).click()`);
const pantalla = (w, h, movil) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: movil ? 2 : 1, mobile: movil });
const tema = (v) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] });
const foto = async (nombre) => { if (capturas) await writeFile(join(capturas, `${nombre}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); };
const paso = (t) => console.log(`✔ ${t}`);
const CLAVE = 'caballo grapa batería correcta';

try {
  for (const d of ['Page', 'Runtime', 'Log']) await cdp(`${d}.enable`);
  await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://api.github.com/*' }] });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await pantalla(1280, 800, false); await tema('light');
  await cdp('Page.navigate', { url: base });
  await hasta("document.readyState==='complete' && !document.getElementById('portada')?.hidden");
  await foto('01-alta');

  const alta = async (token, c1, c2) => { await poner('alta-usuario', 'ana'); await poner('alta-token', token); await poner('alta-contrasena', c1); await poner('alta-repetida', c2); await js("document.getElementById('form-alta').requestSubmit()"); };
  const error = (t) => hasta(`document.querySelector('#form-alta .error').textContent.includes(${JSON.stringify(t)})`);
  await alta('ghp_x', CLAVE, CLAVE); await error('fine-grained');
  await alta(g.token, 'corta', 'corta'); await error('14');
  await alta(g.token, CLAVE, `${CLAVE}x`); await error('no coinciden');
  await alta('github_pat_malo', CLAVE, CLAVE); await error('caducado');
  g.privado = false; await alta(g.token, CLAVE, CLAVE); await error('público'); g.privado = true;
  await alta(g.token, CLAVE, CLAVE);
  await hasta("document.querySelectorAll('#tira .solapa').length===5");
  const guardado = await js('JSON.stringify({...localStorage})+JSON.stringify({...sessionStorage})+document.cookie');
  assert.ok(!guardado.includes(g.token) && !guardado.includes('caballo') && !guardado.includes('ana"') && !guardado.includes('faro'));
  assert.equal(await js("[...document.querySelectorAll('input[type=password]')].every(i=>!i.value)"), true);
  paso('alta: valida, comprueba y solo deja datos cifrados');
  await foto('02-indice');

  await solapa('El faro que escucha');
  await dormir(200); await foto('03-ficha-cayendo');
  await hasta("document.querySelector('.cuerpo img')?.naturalWidth===1 && document.querySelectorAll('.ficha').length===1");
  assert.equal(await js('window.pirata'), undefined);
  assert.equal(await js("document.querySelectorAll('.cuerpo script, .cuerpo a').length"), 0);
  assert.equal(await js("!!document.querySelector('.cuerpo button')"), true);
  await foto('04-ficha');
  await clic('siguiente'); await clic('siguiente'); await clic('anterior'); // más rápido que la animación
  await dormir(150); await foto('05-ficha-volviendo');
  await dormir(700);
  assert.equal(await js("document.querySelectorAll('.ficha').length+document.querySelectorAll('.volante').length"), 1);
  assert.equal(await js("document.querySelector('.ficha h2').textContent"), 'Marea de papel');
  paso('fichas: animación, Markdown inerte, imágenes privadas');

  await poner('buscar', 'CAMPANAS oido');
  await hasta("document.querySelectorAll('#tira .solapa').length===2");
  await clic('limpiar'); await poner('filtro-etiqueta', 'mar');
  await hasta("document.querySelectorAll('#tira .solapa').length===3");
  await poner('filtro-estado', 'usada'); await hasta("document.body.innerText.includes('Ninguna idea coincide')");
  await clic('limpiar'); await hasta("document.querySelectorAll('#tira .solapa').length===5");
  paso('búsqueda y filtros');

  await clic('nueva'); await poner('e-titulo', 'Idea "nueva": ñ'); await poner('e-libro', 'Doce campanas'); await poner('e-etiquetas', 'uno, dos, UNO'); await poner('e-cuerpo', 'Texto inicial\n');
  await js("{const z=document.getElementById('e-cuerpo'); z.setSelectionRange(z.value.length,z.value.length); const t=new DataTransfer(); t.items.add(new File([new Uint8Array(200000).map((_, i) => i)],'Foto [1].PNG')); const i=document.getElementById('archivos'); i.files=t.files; i.dispatchEvent(new Event('change'))}");
  await hasta("document.getElementById('e-cuerpo').value.includes('../adjuntos/')");
  const adj = [...g.archivos.keys()].find((k) => k.includes('foto-1'));
  assert.equal(g.archivos.get(adj).length, 200000);
  await foto('06-editor');
  await clic('editor-guardar'); await hasta("document.querySelector('.ficha h2')?.textContent==='Idea \"nueva\": ñ'");
  const nueva = [...g.archivos.keys()].find((k) => k.includes('idea-nueva-n'));
  assert.match(g.archivos.get(nueva).toString(), /etiquetas: \["uno", "dos"\]\nestado: "semilla"\ncreada: "20/);
  await boton('Editar'); await poner('e-cuerpo', 'Segunda versión'); await clic('editor-guardar');
  await hasta("!document.getElementById('editor').open && document.querySelector('.cuerpo').innerText.includes('Segunda')");
  paso('crear, adjuntar y editar');

  await boton('Editar'); await poner('e-cuerpo', 'Mi cambio');
  g.poner(nueva, idea('Idea ajena', 'Doce campanas', [], 'usada', 'Cambio desde el móvil', 6));
  await clic('editor-guardar'); await hasta("document.getElementById('pregunta').open");
  assert.ok(await js("document.getElementById('pregunta').innerText.includes('Cambio desde el móvil')"));
  await foto('07-conflicto');
  await boton('Seguir editando'); assert.equal(await js("document.getElementById('e-cuerpo').value"), 'Mi cambio');
  await clic('editor-guardar'); await hasta("document.getElementById('pregunta').open"); await boton('Guardar la mía como copia');
  await hasta("document.querySelector('.ficha h2')?.textContent.endsWith('(copia)')");
  assert.ok(g.archivos.get(nueva).includes('Cambio desde el móvil'));
  paso('conflicto: no sobrescribe y permite guardar una copia');

  await solapa('La relojera ciega'); g.poner('ideas/reloj.md', idea('La relojera ciega', 'Doce campanas', [], 'usada', 'Otra cosa', 3));
  await boton('Borrar', '#ficha'); await boton('Borrar la idea', '#pregunta'); await hasta("document.getElementById('brindis').textContent.includes('No la he borrado')");
  assert.ok(g.archivos.has('ideas/reloj.md'));
  await boton('Borrar', '#ficha'); await boton('Cancelar', '#pregunta'); assert.ok(g.archivos.has('ideas/reloj.md'));
  await boton('Borrar', '#ficha'); await boton('Borrar la idea', '#pregunta'); await hasta("document.getElementById('brindis').textContent==='Idea borrada.'");
  assert.ok(!g.archivos.has('ideas/reloj.md'));
  paso('borrar: confirma y respeta los cambios ajenos');

  await clic('nueva'); await poner('e-titulo', 'A medias'); await poner('e-cuerpo', 'secreto a medias');
  // Adelanta el reloj 16 minutos: debe bloquear por inactividad.
  await js('{const r=Date.now; Date.now=()=>r()+16*60000; document.dispatchEvent(new Event("visibilitychange"))}');
  await hasta("!document.getElementById('portada').hidden && localStorage['libreta.borrador']");
  assert.equal(await js("document.querySelectorAll('.ficha,.solapa,dialog[open]').length"), 0);
  assert.equal(await js("(document.documentElement.outerHTML+[...document.querySelectorAll('input,textarea')].map(i=>i.value).join()+JSON.stringify({...localStorage})).includes('a medias')"), false);
  await foto('08-bloqueada');
  const abrir = async (c) => { await poner('abrir-contrasena', c); await js("document.getElementById('form-abrir').requestSubmit()"); };
  await abrir('contraseña que no es'); await hasta("document.querySelector('#form-abrir .error').textContent.includes('no es correcta')");
  await cdp('Page.reload'); await dormir(400); await hasta("document.readyState==='complete' && !document.getElementById('portada').hidden");
  await abrir(CLAVE); await hasta("document.getElementById('editor').open && document.getElementById('e-cuerpo').value==='secreto a medias'");
  await clic('editor-guardar'); await hasta("document.querySelector('.ficha h2')?.textContent==='A medias'");
  assert.equal(await js("localStorage['libreta.borrador']"), undefined);
  paso('bloqueo automático, borrador cifrado y recuperación');

  g.token = 'github_pat_renovado';
  await boton('Editar'); await poner('e-cuerpo', 'con token caducado'); await clic('editor-guardar');
  await hasta("document.getElementById('dialogo-token').open"); await foto('09-token');
  assert.ok(await js("document.getElementById('token-motivo').textContent.includes('caducado')"));
  await poner('token-nuevo', g.token); await js("document.getElementById('form-token').requestSubmit()");
  await hasta("!document.getElementById('dialogo-token').open"); await clic('editor-guardar'); await hasta("!document.getElementById('editor').open");
  await clic('bloquear'); await abrir(CLAVE); await hasta("document.querySelectorAll('#tira .solapa').length>3");
  paso('token caducado: avisa, se cambia y no se pierde el texto');

  for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
    await pantalla(w, h, true); await dormir(150);
    assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'), true, `${w}px desborda`);
    const pequenos = await js("[...document.querySelectorAll('.barra button,.frente button,.barra input')].filter(b=>{const r=b.getBoundingClientRect();return r.height<44||r.left<0||r.right>innerWidth||r.bottom>innerHeight}).map(b=>b.id)");
    assert.deepEqual(pequenos, [], `${w}px`);
    await foto(`10-movil-${w}`);
  }
  await pantalla(390, 844, true); await tema('dark');
  await solapa('El faro que escucha'); await dormir(900); await foto('11-movil-oscuro');
  const dedo = async (x0, x1, y0 = 400, y1 = 405) => {
    const t = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await t('touchStart', x0, y0);
    for (let i = 1; i <= 8; i++) await t('touchMove', x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8);
    await t('touchEnd');
  };
  const titulo = () => js("document.querySelector('#ficha h2').textContent");
  await dedo(320, 80); await dormir(120); await foto('12-deslizando'); await dormir(700);
  assert.equal(await titulo(), 'Marea de papel');
  await dedo(80, 320); await dormir(800); assert.equal(await titulo(), 'El faro que escucha');
  await dedo(200, 210, 600, 300); await dormir(500); assert.equal(await titulo(), 'El faro que escucha');
  await boton('Editar'); await dormir(200); await foto('13-movil-editor'); await clic('editor-cancelar');
  await clic('ver-menu'); await dormir(100); await foto('14-menu'); await js("document.getElementById('menu').hidePopover()");
  await pantalla(1280, 800, false); await dormir(200); await foto('15-oscuro');
  paso('móvil: cabe en pantalla, botones cómodos y gesto de deslizar');

  await cdp('Page.navigate', { url: `${base}marco` }); await dormir(800);
  assert.ok(await js("frames[0].document.body.innerText.includes('incrustada')"));
  paso('se niega a funcionar incrustada');
  assert.deepEqual(problemas, []);
  paso('sin errores de JavaScript ni avisos de la CSP');
} catch (e) {
  await foto('fallo').catch(() => {});
  console.error('✘', e.message, problemas);
  process.exitCode = 1;
} finally {
  s.close();
  const fin = new Promise((ok) => navegador.once('exit', ok));
  navegador.kill();
  await fin;
  servidor.close();
  servidor.closeAllConnections();
  await rm(perfil, { recursive: true, force: true, maxRetries: 5 });
}
