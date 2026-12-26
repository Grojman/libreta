// Conversión entre bytes, texto y base64.
export function aBase64(bytes) {
  const trozos = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    trozos.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
  }
  return btoa(trozos.join(''));
}

export function deBase64(texto) {
  const binario = atob(texto);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

export const aBytes = (texto) => new TextEncoder().encode(texto);
export const aTexto = (bytes) => new TextDecoder().decode(bytes);

export function azar(longitud = 4) {
  const letras = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 símbolos: sin sesgo
  return Array.from(crypto.getRandomValues(new Uint8Array(longitud)), (b) => letras[b % 32]).join('');
}
