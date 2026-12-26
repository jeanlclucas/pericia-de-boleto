/// <reference types="vite/client" />

declare module "pdfjs-dist/legacy/build/pdf.worker.mjs";
declare module "zxing-wasm/reader/zxing_reader.wasm?url" {
  const endereco: string;
  export default endereco;
}
