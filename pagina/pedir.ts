import type { Resposta } from "./mensagens.ts";

const SEGUNDOS = 40;

let emAndamento: Worker | null = null;

export function cancelar(): void {
  emAndamento?.terminate();
  emAndamento = null;
}

/** Pede a análise a um worker novo e o encerra no fim, ou quando o tempo acaba. */
export function pedirAnalise(bytes: Uint8Array, senha?: string): Promise<Resposta> {
  cancelar();
  return new Promise((resolver) => {
    const worker = new Worker(new URL("./trabalho.ts", import.meta.url), { type: "module" });
    emAndamento = worker;
    const terminar = (resposta: Resposta) => {
      clearTimeout(relogio);
      worker.terminate();
      if (emAndamento === worker) emAndamento = null;
      resolver(resposta);
    };
    const relogio = setTimeout(() => {
      terminar({
        tipo: "erro",
        mensagem: "A análise demorou demais e foi interrompida. Desconfie deste arquivo.",
      });
    }, SEGUNDOS * 1000);
    worker.addEventListener("message", (evento: MessageEvent<Partial<Resposta>>) => {
      // Ao carregar, o pdf.js também manda um aviso por aqui. Só as nossas respostas têm "tipo".
      if (evento.data.tipo) terminar(evento.data as Resposta);
    });
    worker.addEventListener("error", () => {
      terminar({ tipo: "erro", mensagem: "Não consegui analisar este arquivo neste navegador." });
    });
    const pastaDasFontes = new URL("fontes/", document.baseURI).href;
    worker.postMessage({ bytes, senha, pastaDasFontes });
  });
}
