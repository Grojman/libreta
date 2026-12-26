// AES-GCM con clave derivada de la contraseña (PBKDF2-SHA256).
// La clave no es exportable y la contraseña no se conserva en ningún sitio.
import { aBase64, deBase64, aBytes, aTexto } from './bytes.js';

export const ITERACIONES = 600_000;
export const MIN_CONTRASENA = 14;

export class ContrasenaIncorrecta extends Error {}

async function derivar(contrasena, sal) {
  const base = await crypto.subtle.importKey('raw', aBytes(contrasena.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: ITERACIONES },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// `uso` queda autenticado: un borrador no puede hacerse pasar por el cofre.
export async function cifrar(clave, uso, objeto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aBytes(uso) }, clave, aBytes(JSON.stringify(objeto)));
  return { iv: aBase64(iv), datos: aBase64(new Uint8Array(datos)) };
}

export async function descifrar(clave, uso, sobre) {
  const claro = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: deBase64(sobre.iv), additionalData: aBytes(uso) }, clave, deBase64(sobre.datos));
  return JSON.parse(aTexto(new Uint8Array(claro)));
}

export async function sellarCofre(clave, sal, datos) {
  return { v: 1, sal, ...(await cifrar(clave, 'cofre', datos)) };
}

export async function crearCofre(contrasena, datos) {
  const bytesSal = crypto.getRandomValues(new Uint8Array(16));
  const clave = await derivar(contrasena, bytesSal);
  const sal = aBase64(bytesSal);
  return { clave, sal, cofre: await sellarCofre(clave, sal, datos) };
}

export async function abrirCofre(contrasena, cofre) {
  const clave = await derivar(contrasena, deBase64(cofre.sal));
  try {
    return { clave, sal: cofre.sal, datos: await descifrar(clave, 'cofre', cofre) };
  } catch {
    throw new ContrasenaIncorrecta('La contraseña no es correcta.');
  }
}
