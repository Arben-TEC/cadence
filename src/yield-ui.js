// src/yield-ui.js — ceder el hilo principal al navegador.
//
// Cuando hay trabajo largo (codificar un vídeo de 45 minutos, medir el BPM de
// una canción entera) hay que dejar que el navegador respire: si no, la
// pantalla se congela y el usuario cree que la app se ha colgado.
//
// Se hace con un MessageChannel: se encola una tarea y se espera a que el
// navegador llame al manejador, que es cuando ya ha pintado.

/** Canal y cola de las esperas. */
export const yieldCh = new MessageChannel();
const yieldQ = [];

yieldCh.port1.onmessage = () => {
  const r = yieldQ.shift();
  if (r) r();
};

/** Cede el hilo principal una vez. */
export const yieldUI = () =>
  new Promise((r) => {
    yieldQ.push(r);
    yieldCh.port2.postMessage(0);
  });

/**
 * Espera a que el codificador libere cola (sin girar en vacío: así le deja
 * la CPU).
 * @param {VideoEncoder} enc
 */
export const waitDequeue = (enc) =>
  new Promise((r) => {
    let done = false;
    const f = () => {
      if (!done) {
        done = true;
        r();
      }
    };
    enc.addEventListener('dequeue', f, { once: true });
    setTimeout(f, 40);
  });
