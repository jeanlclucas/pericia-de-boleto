import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { comprimido, pdfCom } from "../apoio.ts";

const caminho = (nome: string) => fileURLToPath(new URL(`../exemplos/${nome}.pdf`, import.meta.url));

async function enviar(page: Page, nome: string): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Escolher um PDF").setInputFiles(caminho(nome));
}

const titulo = (page: Page) => page.getByRole("heading", { level: 1 });

/** Conta os pontos escuros da imagem, para saber se a página foi mesmo desenhada. */
function pontosEscuros(page: Page, descricao: RegExp): Promise<number> {
  return page.getByRole("img", { name: descricao }).evaluate((elemento) => {
    const canvas = elemento as HTMLCanvasElement;
    const dados = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
    let escuros = 0;
    for (let i = 0; i < dados.length; i += 4) if ((dados[i] ?? 255) < 100) escuros++;
    return escuros;
  });
}

test("mostra o antes e o depois de um boleto alterado", async ({ page }) => {
  await enviar(page, "alterado");
  await expect(titulo(page)).toHaveText("O código de pagamento foi trocado");
  await expect(titulo(page)).toBeFocused();
  await expect(page.getByText("00091.11113 11111.111115 11111.111115 8 16920000015000")).toBeVisible();
  await expect(page.getByText("00099.99996 99999.999990 99999.999990 3 16920000015000")).toBeVisible();
  expect(await pontosEscuros(page, /^Documento antes/)).toBeGreaterThan(10_000);
  expect(await pontosEscuros(page, /^Documento atual/)).toBeGreaterThan(10_000);
});

test("os exemplos da página funcionam", async ({ page }) => {
  for (const [botao, esperado] of [
    ["Conta trocada", "O código de pagamento foi trocado"],
    ["QR Code trocado", "O código de pagamento foi trocado"],
    ["Remendo por cima", "As partes deste boleto não combinam"],
    ["Sem alteração", "Não achei sinais de alteração"],
  ] as const) {
    await page.goto("/");
    await page.getByRole("button", { name: botao }).click();
    await expect(titulo(page)).toHaveText(esperado);
  }
});

test("baixa a versão anterior, igual ao arquivo original", async ({ page }) => {
  await enviar(page, "alterado");
  const baixado = page.waitForEvent("download");
  await page.getByRole("button", { name: "Baixar a versão 1" }).click();
  const arquivo = await (await baixado).path();
  expect(readFileSync(arquivo).equals(readFileSync(caminho("original")))).toBe(true);
});

test("o arquivo não sai do navegador", async ({ page, baseURL }) => {
  const pedidos: { url: string; metodo: string; corpo: Buffer | null }[] = [];
  page.context().on("request", (pedido) => {
    pedidos.push({ url: pedido.url(), metodo: pedido.method(), corpo: pedido.postDataBuffer() });
  });
  await enviar(page, "alterado");
  await expect(titulo(page)).toHaveText("O código de pagamento foi trocado");
  expect(pedidos.length).toBeGreaterThan(3);
  for (const { url, metodo, corpo } of pedidos) {
    expect(url.startsWith(`${baseURL}/`), url).toBe(true);
    expect(url).not.toContain("?");
    expect([metodo, corpo], url).toEqual(["GET", null]);
  }
  // Mesmo que um código malicioso tentasse, o navegador bloqueia o envio para outro endereço.
  const bloqueado = await page.evaluate(() =>
    fetch("https://example.com/", { method: "POST", body: "x" }).then(() => false, () => true),
  );
  expect(bloqueado).toBe(true);
});

test("pede a senha e abre com a certa", async ({ page }) => {
  await enviar(page, "com-senha");
  await expect(titulo(page)).toHaveText("Este PDF tem senha");
  await page.getByLabel("Senha do PDF").fill("errada");
  await page.getByRole("button", { name: "Abrir" }).click();
  await expect(page.getByRole("alert")).toHaveText("Esta senha não abre o PDF.");
  await page.getByLabel("Senha do PDF").fill("12345");
  await page.getByRole("button", { name: "Abrir" }).click();
  await expect(titulo(page)).toHaveText("Não achei sinais de alteração");
});

test("explica quando o arquivo não é um PDF e deixa tentar de novo", async ({ page }) => {
  await page.goto("/");
  const texto = { name: "nota.pdf", mimeType: "application/pdf", buffer: Buffer.from("oi") };
  await page.getByLabel("Escolher um PDF").setInputFiles(texto);
  await expect(page.getByText("Este arquivo não é um PDF.")).toBeVisible();
  await page.getByRole("button", { name: "Escolher outro PDF" }).click();
  await page.getByLabel("Escolher um PDF").setInputFiles(caminho("original"));
  await expect(titulo(page)).toHaveText("Não achei sinais de alteração");
});

test("um PDF feito para travar não congela a página e pode ser cancelado", async ({ page }) => {
  await page.goto("/");
  const buffer = Buffer.from(pdfCom("q ".repeat(5_000_000)));
  await page.getByLabel("Escolher um PDF").setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer });
  await expect(page.getByRole("status")).toHaveText("Analisando a.pdf");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(titulo(page)).toHaveText("Este boleto foi alterado?");
  await page.getByLabel("Escolher um PDF").setInputFiles(caminho("original"));
  await expect(titulo(page)).toHaveText("Não achei sinais de alteração");
});

test("recusa uma imagem que acabaria com a memória", async ({ page }) => {
  await page.goto("/");
  const imagem = "/Subtype /Image /Width 60000 /Height 60000 /ColorSpace /DeviceRGB /BitsPerComponent 8";
  const buffer = Buffer.from(
    pdfCom("500 0 0 500 0 0 cm /X Do", {
      recursos: "/XObject << /X 5 0 R >>",
      extras: [comprimido("0", `/Type /XObject ${imagem}`)],
    }),
  );
  await page.getByLabel("Escolher um PDF").setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer });
  await expect(page.getByText("O arquivo tem uma imagem grande demais para um boleto.")).toBeVisible();
});

test("mostra a linha digitável que foi coberta por uma imagem", async ({ page }) => {
  await enviar(page, "coberto-por-imagem");
  await expect(titulo(page)).toHaveText("Há texto que não aparece ou quase não dá para ler");
  await expect(page.getByText("00091.11113 11111.111115 11111.111115 8 16920000015000")).toBeVisible();
  await expect(page.locator(".marca-de-mudanca")).toHaveCount(1);
});

test("o nome do arquivo entra como texto, e não como código", async ({ page }) => {
  await page.goto("/");
  const nome = "<img src=x onerror=alert(1)>.pdf";
  const buffer = readFileSync(caminho("original"));
  await page.getByLabel("Escolher um PDF").setInputFiles({ name: nome, mimeType: "application/pdf", buffer });
  await expect(page.getByText(nome)).toBeVisible();
  await expect(page.locator("main img")).toHaveCount(0);
});

test("funciona ao soltar o arquivo na página", async ({ page }) => {
  await page.goto("/");
  const conteudo = readFileSync(caminho("original")).toString("base64");
  const dados = await page.evaluateHandle((base64) => {
    const transferencia = new DataTransfer();
    const bytes = Uint8Array.from(atob(base64), (letra) => letra.charCodeAt(0));
    transferencia.items.add(new File([bytes], "boleto.pdf", { type: "application/pdf" }));
    return transferencia;
  }, conteudo);
  await page.dispatchEvent("body", "drop", { dataTransfer: dados });
  await expect(titulo(page)).toHaveText("Não achei sinais de alteração");
});

test("sem problemas de acessibilidade, no claro e no escuro", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const nome of ["alterado", "assinado", "original"]) {
      await enviar(page, nome);
      await expect(page.getByRole("heading", { name: "Os dados combinam?" })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations, `${nome}, ${colorScheme}`).toEqual([]);
    }
  }
});

test("nada passa da largura da tela", async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 700 });
  await enviar(page, "qr-alterado");
  await expect(titulo(page)).toBeVisible();
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sobra).toBeLessThanOrEqual(0);
});
