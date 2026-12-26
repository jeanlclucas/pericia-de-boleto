import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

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

/** Um PDF de uma página com o desenho recebido. */
export function pdfCom(desenho: string): Uint8Array {
  const conteudo = deflateSync(desenho);
  const objetos = [
    bytesDe("<< /Type /Catalog /Pages 2 0 R >>"),
    bytesDe("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    bytesDe("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>"),
    juntar(
      bytesDe(`<< /Length ${conteudo.length} /Filter /FlateDecode >>\nstream\n`),
      new Uint8Array(conteudo),
      bytesDe("\nendstream"),
    ),
  ];
  let pdf = bytesDe("%PDF-1.4\n");
  let tabela = "0000000000 65535 f \n";
  objetos.forEach((objeto, i) => {
    tabela += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf = juntar(pdf, bytesDe(`${i + 1} 0 obj\n`), objeto, bytesDe("\nendobj\n"));
  });
  const fim = `xref\n0 5\n${tabela}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  return juntar(pdf, bytesDe(fim));
}
