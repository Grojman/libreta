# Libreta

Un fichero de ideas para libros, sobre un escritorio de madera. HTML, CSS y JavaScript sin dependencias.

**Este repositorio es público y solo contiene la interfaz.** Las ideas viven en el repositorio privado `libreta-datos` (`ideas/*.md` y `adjuntos/`), al que el navegador accede con la API de GitHub. No subas aquí ideas, tokens ni contraseñas.

## Puesta en marcha

1. Crea en GitHub un repositorio **privado** llamado `libreta-datos`.
2. Crea un [token fine-grained](https://github.com/settings/personal-access-tokens/new): *Only select repositories* → `libreta-datos`; permiso *Contents: Read and write*; con fecha de caducidad.
3. En este repositorio: *Settings → Pages → Deploy from a branch → `main` / `(root)`*.
4. Abre la página y escribe tu usuario, el token y una contraseña larga.

## Seguridad

- El token se guarda en `localStorage` cifrado con AES-GCM y una clave PBKDF2-SHA256 (600.000 iteraciones). La contraseña no se guarda.
- El texto sin guardar se conserva como borrador, cifrado con la misma clave.
- Se bloquea a mano o tras 15 minutos sin actividad.
- Otras páginas del mismo dominio `usuario.github.io` comparten `localStorage`. Un dominio propio lo evita.

## Desarrollo

```sh
python3 -m http.server 8000                # http://localhost:8000
node --test tests/*.test.mjs               # pruebas de lógica
node tests/navegador.mjs [carpeta]         # prueba completa en Chrome, con GitHub simulado
```
