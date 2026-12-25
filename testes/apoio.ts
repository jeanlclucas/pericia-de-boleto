import { readFileSync } from "node:fs";

/** Abre um dos PDFs fictícios criados por exemplos/gerar.py. */
export function exemplo(nome: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`exemplos/${nome}.pdf`, import.meta.url)));
}

export function bytesDe(texto: string): Uint8Array {
  return Uint8Array.from(texto, (letra) => letra.charCodeAt(0));
}

export function textoDe(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
}

export function juntar(...partes: Uint8Array[]): Uint8Array {
  return new Uint8Array(Buffer.concat(partes));
}
