// Bloqueo por inactividad. Compara horas en vez de fiarse del temporizador,
// porque el móvil congela las páginas en segundo plano.
export const MINUTOS = 15;

export function crearBloqueo(alCaducar, { ahora = () => Date.now(), limite = MINUTOS * 60_000 } = {}) {
  let ultima = 0;
  let reloj = null;

  function revisar() {
    if (reloj === null) return false;
    if (ahora() - ultima < limite) return false;
    parar();
    alCaducar();
    return true;
  }
  function parar() {
    clearInterval(reloj);
    reloj = null;
  }
  return {
    revisar,
    parar,
    empezar() {
      parar();
      ultima = ahora();
      reloj = setInterval(revisar, 5_000);
    },
    // Primero se revisa: el toque que despierta el móvil no debe alargar la sesión.
    actividad() {
      if (reloj !== null && !revisar()) ultima = ahora();
    },
  };
}
