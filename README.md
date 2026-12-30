# Perícia de boleto

O Perícia de boleto é um site que mostra se um boleto em PDF tem sinais de alteração. Ele recupera versões anteriores guardadas dentro do próprio arquivo, compara os códigos com o texto e marca na página o que mudou.

**Feito com:** TypeScript, Node.js, pdf.js, zxing-cpp (leitura dos códigos), Vite e Playwright.

**[Testar no navegador](https://jeanlclucas.github.io/pericia-de-boleto/)**, com um boleto fictício ou com um seu. O arquivo não sai do computador de quem usa.

![Boleto fictício antes e depois da alteração, com o QR Code marcado nas duas versões](docs/imagens/qr-trocado.png)

Neste exemplo, o nome, o valor e o vencimento continuam iguais. Só a chave dentro do QR Code do Pix mudou, e a olho nu não dá para perceber.

> **English:** A web app that checks a boleto (a Brazilian payment slip) in PDF for signs of tampering. It recovers earlier versions stored in the file and compares the barcode, the payment number, the Pix code and the text. It runs in the browser, and the file never leaves your computer.

## O problema

Em um golpe [descrito pela Kaspersky em 2024](https://www.hardware.com.br/noticias/2024-03/boletos-e-qrcode-pix-novo-golpe-frauda-pagamentos-sem-infectar-o-pc.html), o criminoso entra no e-mail da vítima e edita o boleto que já estava lá. O nome da empresa, o valor e o vencimento continuam certos. Só muda para onde vai o dinheiro.

Quem recebe o boleto quase não tem como notar a troca. Mas a alteração costuma deixar rastros no arquivo, e são eles que este projeto procura.

## Como funciona

O programa procura a alteração de três jeitos, porque cada golpe deixa um rastro diferente.

### 1. Versões anteriores

Muitos programas não reescrevem o PDF quando salvam uma mudança. Eles acrescentam a parte nova no fim do arquivo, e a versão antiga continua ali:

```
[ versão 1 ... startxref 900 %%EOF ][ mudança ... startxref 1500 %%EOF ]
```

`src/versoes.ts` acha onde cada versão termina. Cortar o arquivo nesse ponto devolve o documento antigo, byte por byte. Depois, `src/comparar.ts` mostra o que foi trocado, movido, removido ou incluído, e `src/diferencas.ts` marca os lugares na página.

### 2. Dados que não combinam

Um boleto repete os mesmos dados em vários lugares, e quem altera só um deles deixa uma diferença. O programa compara:

- o código de barras com a linha digitável;
- o valor, o vencimento e o banco do código com o que está escrito;
- o valor e o recebedor do Pix com os do boleto.

Um carnê traz vários boletos no mesmo arquivo. Nesse caso, cada linha digitável precisa ter o seu código de barras.

Ele também refaz as contas dos dígitos de conferência. As regras estão em `src/codigos/`.

### 3. Texto escondido

Um remendo cobre o texto antigo com um retângulo branco e escreve por cima. O texto some da tela, mas continua no arquivo. `src/sobrepostos.ts` acha textos diferentes no mesmo lugar.

Se o remendo for uma imagem, não há outro texto para comparar. Por isso `src/escondidos.ts` desenha a página duas vezes, com e sem as letras. Se quase nada muda no lugar de uma linha, ela não aparece para quem lê e não serve de prova de que o boleto está certo. Com a linha digitável a exigência é maior: clara ou pequena demais, ela também não vale.

## Decisões do projeto

Estas foram as escolhas que mais pesaram, com o motivo de cada uma.

| Decisão | Motivo |
|---|---|
| A busca pelas versões tem código próprio | O pdf.js mostra só a versão atual. A parte difícil do projeto é justamente chegar às outras |
| O índice de cada versão também é conferido | Procurar só a marca `%%EOF` acusaria PDFs que nunca foram alterados, como os preparados para abrir rápido na internet |
| O resultado diz o que mudou, e não "é golpe" | Uma assinatura digital também acrescenta uma versão ao arquivo. O programa mostra o fato, e a pessoa decide |
| Os PDFs de teste são criados com outros programas | Se o mesmo código escrevesse e lesse os arquivos, um erro poderia esconder o outro |
| Os códigos são lidos da página desenhada | É o que a câmera do celular vê. Também funciona quando o boleto é uma foto |
| Tudo acontece no navegador | Um boleto tem nome, CPF e valor. O arquivo nunca é enviado, e uma regra da página (CSP) bloqueia conexões com outros endereços |
| O antes e o depois aparecem desenhados | A comparação ponto a ponto acha mudanças em qualquer parte da página, inclusive em imagens |
| A análise roda em separado, com limite de tempo | O arquivo vem de um desconhecido. Um PDF de 4 KB pode mandar fazer milhões de desenhos para travar o programa |

## Limitações

- **Não diz que um boleto é seguro.** Um golpista pode gerar um PDF do zero, com todos os dados combinando. Nesse caso, não há rastro no arquivo.
- Não confirma quem recebe. O nome escrito no Pix é livre, e o código de barras nem traz esse nome.
- Não lê contas de luz, água e impostos, que usam outro formato de código.
- Em uma foto, lê os códigos, mas não o texto.
- Pode apontar textos sobrepostos em documentos que já nascem assim. Em 475 PDFs comuns, isso aconteceu em 12.
- Também aponta documentos escaneados que guardam, invisível, o texto lido da foto.
- Mostra na tela a primeira versão e a atual. As versões do meio aparecem na lista.
- Procura códigos e textos escondidos só nas 3 primeiras páginas.
- Não confere se uma assinatura digital é válida.
- Não percebe uma fonte feita para mostrar um número e registrar outro, nem lê um número que faz parte de uma imagem.
- Não consulta bancos. Quem confirma o beneficiário é o aplicativo do banco, na hora de pagar.

O que um golpista poderia tentar, o que cada tentativa encontra e o que ainda passa estão em [Ameaças](docs/AMEACAS.md).

## Como rodar

O projeto usa o Node.js 22.18 ou mais novo.

```bash
npm ci
npm run dev                                 # abre a tela em http://localhost:5173
npm run analisar -- caminho/do/boleto.pdf   # analisa pelo terminal, com a senha no fim, se houver
npm test                                    # testa a análise
npx playwright install                      # baixa os navegadores de teste, só na primeira vez
npm run test:tela                           # testa a tela nos três navegadores
```

Para testes com boletos de verdade, a pasta `meus-boletos/` já está fora do Git, e nada do que estiver nela vai para o repositório.

## Testes

Os testes usam PDFs fictícios de um banco que não existe. Eles cobrem arquivos alterados, remendados, escaneados, assinados, com senha, danificados ao acaso e feitos para travar a leitura ou esconder a alteração. Os testes da tela rodam no Chromium, no Firefox e no WebKit, o motor do Safari. Eles conferem também que nenhum pedido leva o arquivo para fora do navegador e que a página não tem os problemas de acessibilidade que o [axe](https://github.com/dequelabs/axe-core) detecta.

As contas dos códigos são testadas com os exemplos dos manuais do [Santander](https://cms.santander.com.br/sites/WPS/documentos/arq-cobranca-barras-port-jul22/25-05-06_134319_codigo-de+barras-santander-abril-2025-v36-ptbr.pdf) e do [Banco Central](https://www.bcb.gov.br/content/estabilidadefinanceira/spb_docs/ManualBRCode.pdf).

A contagem de versões também foi comparada com a do [pyHanko](https://github.com/MatthiasValvekens/pyHanko) em 517 PDFs de teste de outros projetos. O pyHanko abriu 501. Em 443, os números foram iguais. Os outros 58 são PDFs linearizados: esse formato usa dois índices em uma única gravação, o pyHanko conta os índices, e este projeto conta as gravações.

## Licença

[MIT](LICENSE)
