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

function montar(objetos: Uint8Array[]): Uint8Array {
  let pdf = bytesDe("%PDF-1.4\n");
  let tabela = "0000000000 65535 f \n";
  objetos.forEach((objeto, i) => {
    tabela += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf = juntar(pdf, bytesDe(`${i + 1} 0 obj\n`), objeto, bytesDe("\nendobj\n"));
  });
  const quantos = objetos.length + 1;
  const trailer = `trailer\n<< /Size ${quantos} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  return juntar(pdf, bytesDe(`xref\n0 ${quantos}\n${tabela}${trailer}`));
}

export function comprimido(dados: string | Uint8Array, atributos = ""): Uint8Array {
  const conteudo = new Uint8Array(deflateSync(dados));
  const dicionario = `<< /Length ${conteudo.length} /Filter /FlateDecode ${atributos} >>`;
  return juntar(bytesDe(`${dicionario}\nstream\n`), conteudo, bytesDe("\nendstream"));
}

/** Um PDF de uma página com o desenho recebido. A fonte se chama /F, e os objetos extras começam no 5. */
export function pdfCom(
  desenho: string,
  { atributos = "/MediaBox [0 0 595 842]", recursos = "", extras = [] as Uint8Array[] } = {},
): Uint8Array {
  const fonte = "/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>";
  return montar([
    bytesDe("<< /Type /Catalog /Pages 2 0 R >>"),
    bytesDe("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    bytesDe(
      `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << ${fonte} ${recursos} >> ${atributos} >>`,
    ),
    comprimido(desenho),
    ...extras,
  ]);
}
