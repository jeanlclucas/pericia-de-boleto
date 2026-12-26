import { cpSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const raiz = fileURLToPath(new URL(".", import.meta.url));
const EXEMPLOS = ["original", "alterado", "qr-alterado", "remendado"];

/** Copia para o site as fontes do pdf.js e os boletos de exemplo, para nada vir de outro endereço. */
function arquivosDoSite(): Plugin {
  const fontes = join(raiz, "node_modules/pdfjs-dist/standard_fonts");
  const exemplos = join(raiz, "testes/exemplos");
  const origem = (url: string): string | null => {
    const nome = basename(url);
    if (url === `/fontes/${nome}` && readdirSync(fontes).includes(nome)) return join(fontes, nome);
    if (url === `/exemplos/${nome}` && EXEMPLOS.includes(nome.replace(".pdf", ""))) {
      return join(exemplos, nome);
    }
    return null;
  };
  return {
    name: "arquivos-do-site",
    transformIndexHtml(html, { server }) {
      // Ao programar, o Vite injeta estilos na página, e a regra de segurança bloquearia todos eles.
      return server ? html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/, "") : html;
    },
    configureServer(servidor) {
      servidor.middlewares.use((pedido, resposta, seguir) => {
        const arquivo = origem(pedido.url ?? "");
        if (arquivo) resposta.end(readFileSync(arquivo));
        else seguir();
      });
    },
    writeBundle({ dir = "dist" }) {
      cpSync(fontes, join(dir, "fontes"), { recursive: true });
      for (const nome of EXEMPLOS) {
        cpSync(join(exemplos, `${nome}.pdf`), join(dir, "exemplos", `${nome}.pdf`));
      }
    },
  };
}

export default defineConfig({
  root: "pagina",
  // Endereços relativos funcionam em qualquer hospedagem, inclusive dentro de uma subpasta.
  base: "./",
  build: { outDir: "../dist", emptyOutDir: true, target: "es2023", chunkSizeWarningLimit: 3000 },
  worker: { format: "es" },
  plugins: [arquivosDoSite()],
});
