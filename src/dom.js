/**
 * Utilidades DOM mínimas para el modo módulo y para el bundle IIFE.
 * Todas las dependencias son nativas (document/window).
 */

export const $ = (id) => document.getElementById(id);
export const $x = (sel, root = document) => root.querySelector(sel);
