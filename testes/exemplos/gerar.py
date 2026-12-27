"""Cria os PDFs de teste. Todos são fictícios: o banco 000 não existe e nada aqui pode ser pago.

Os arquivos são feitos com programas diferentes do que o projeto usa para ler (reportlab, pypdf,
qpdf e pyHanko). Assim, um erro na leitura não fica escondido por um erro igual na escrita.

    pip install -r testes/exemplos/requisitos.txt
    python testes/exemplos/gerar.py
"""

import binascii
import datetime
import io
from pathlib import Path

import pikepdf
import pypdfium2
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.sign import signers
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import FreeText
from pypdf.generic import NameObject
from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.common import I2of5
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

PASTA = Path(__file__).parent
SENHA = "12345"


def modulo10(numeros: str) -> int:
    soma = 0
    for i, n in enumerate(reversed(numeros)):
        produto = int(n) * (2 if i % 2 == 0 else 1)
        soma += produto // 10 + produto % 10
    return (10 - soma % 10) % 10


def modulo11(numeros: str) -> int:
    soma = sum(int(n) * (2 + i % 8) for i, n in enumerate(reversed(numeros)))
    digito = 11 - soma % 11
    return 1 if digito in (0, 10, 11) else digito


def codigo_de_barras(campo_livre: str, centavos: int, vencimento: datetime.date) -> str:
    fator = 1000 + (vencimento - datetime.date(2025, 2, 22)).days
    sem_digito = f"0009{fator}{centavos:010d}{campo_livre}"
    return sem_digito[:4] + str(modulo11(sem_digito)) + sem_digito[4:]


def linha_digitavel(barras: str) -> str:
    livre = barras[19:]
    a, b, c = barras[:4] + livre[:5], livre[5:15], livre[15:]
    a, b, c = (campo + str(modulo10(campo)) for campo in (a, b, c))
    return f"{a[:5]}.{a[5:]} {b[:5]}.{b[5:]} {c[:5]}.{c[5:]} {barras[4]} {barras[5:19]}"


VERDADEIRO = codigo_de_barras("1111111111111111111111111", 15000, datetime.date(2027, 1, 15))
TROCADO = codigo_de_barras("9999999999999999999999999", 15000, datetime.date(2027, 1, 15))


CHAVE = "00000000-0000-4000-8000-000000000000"
OUTRA_CHAVE = "99999999-9999-4999-8999-999999999999"


def pix(recebedor: str, valor: str = "150.00", chave: str = CHAVE) -> str:
    def campo(numero: int, texto: str) -> str:
        return f"{numero:02d}{len(texto):02d}{texto}"

    conta = campo(0, "br.gov.bcb.pix") + campo(1, chave)
    codigo = (
        campo(0, "01")
        + campo(26, conta)
        + campo(52, "0000")
        + campo(53, "986")
        + campo(54, valor)
        + campo(58, "BR")
        + campo(59, recebedor)
        + campo(60, "CURITIBA")
        + campo(62, campo(5, "EXEMPLO"))
        + "6304"
    )
    return f"{codigo}{binascii.crc_hqx(codigo.encode(), 0xFFFF):04X}"


def desenhar(
    c,
    barras: str,
    linha: str | None = None,
    valor: str = "R$ 150,00",
    vencimento: str = "15/01/2027",
    qr: str = pix("LOJA FICTICIA LTDA"),
) -> None:
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, 760, "BANCO EXEMPLO | 000-0")
    c.setFont("Helvetica", 11)
    c.drawString(250, 760, linha_digitavel(linha or barras))
    c.setFont("Helvetica", 10)
    for y, rotulo, texto in (
        (720, "Beneficiário", "Loja Fictícia Ltda"),
        (690, "Pagador", "Ana Exemplo"),
        (660, "Vencimento", vencimento),
        (630, "Valor", valor),
    ):
        c.drawString(50, y, rotulo)
        c.drawString(230, y, texto)
    I2of5(barras, barWidth=0.8, barHeight=40, checksum=0, bearers=0, quiet=0).drawOn(c, 50, 560)
    desenho = Drawing(110, 110)
    desenho.add(QrCodeWidget(qr, barWidth=110, barHeight=110))
    renderPDF.draw(desenho, c, 430, 625)
    c.setFont("Helvetica", 10)
    c.drawString(50, 530, "DOCUMENTO FICTÍCIO, SEM VALOR")


def boleto(barras: str, **opcoes) -> bytes:
    saida = io.BytesIO()
    c = canvas.Canvas(saida, pagesize=A4, invariant=1)
    c.setTitle("Boleto de exemplo")
    desenhar(c, barras, **opcoes)
    c.save()
    return saida.getvalue()


def carne(barras_da_segunda: str | None = None) -> bytes:
    """Três parcelas na mesma página, cada uma com o seu vencimento e os seus códigos."""
    saida = io.BytesIO()
    c = canvas.Canvas(saida, pagesize=A4, invariant=1)
    for i, mes in enumerate((1, 2, 3)):
        parcela = codigo_de_barras(f"{mes}" * 25, 123456, datetime.date(2027, mes, 15))
        c.saveState()
        c.translate(0, -255 * i)
        desenhar(
            c,
            barras_da_segunda if i == 1 and barras_da_segunda else parcela,
            linha=parcela,
            valor="R$ 1234,56",
            vencimento=f"15/{mes:02d}/2027",
            qr=pix("LOJA FICTICIA LTDA", valor="1234.56", chave=f"{mes:08d}{CHAVE[8:]}"),
        )
        c.restoreState()
    c.save()
    return saida.getvalue()


def gravar(escritor) -> bytes:
    saida = io.BytesIO()
    escritor.write(saida)
    return saida.getvalue()


def trocar_conteudo(pdf: bytes, novo: bytes) -> bytes:
    """Acrescenta no fim do arquivo uma versão com o desenho da página de `novo`."""
    escritor = PdfWriter(io.BytesIO(pdf), incremental=True)
    conteudo = PdfReader(io.BytesIO(novo)).pages[0]["/Contents"].get_object()
    escritor.pages[0][NameObject("/Contents")] = escritor._add_object(conteudo.clone(escritor))
    return gravar(escritor)


def anotar(pdf: bytes) -> bytes:
    escritor = PdfWriter(io.BytesIO(pdf), incremental=True)
    escritor.add_annotation(0, FreeText(text="pago", rect=(400, 500, 500, 520)))
    return gravar(escritor)


def assinar(pdf: bytes) -> bytes:
    chave = ec.generate_private_key(ec.SECP256R1())
    nome = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Loja Ficticia")])
    inicio = datetime.datetime(2026, 1, 1)
    certificado = (
        x509.CertificateBuilder()
        .subject_name(nome)
        .issuer_name(nome)
        .public_key(chave.public_key())
        .serial_number(1)
        .not_valid_before(inicio)
        .not_valid_after(inicio + datetime.timedelta(days=3650))
        .sign(chave, hashes.SHA256())
    )
    # A chave só existe durante este comando e não é gravada em lugar nenhum.
    pacote = serialization.pkcs12.serialize_key_and_certificates(
        b"teste", chave, certificado, None, serialization.NoEncryption()
    )
    assinante = signers.SimpleSigner.load_pkcs12_data(pacote, other_certs=[], passphrase=None)
    saida = signers.sign_pdf(
        IncrementalPdfFileWriter(io.BytesIO(pdf)),
        signers.PdfSignatureMetadata(field_name="Assinatura"),
        signer=assinante,
    )
    return saida.getvalue()


def remendar(pdf: bytes) -> bytes:
    """Cobre a linha digitável e o código de barras com um retângulo branco e desenha outros."""
    remendo = io.BytesIO()
    c = canvas.Canvas(remendo, pagesize=A4, invariant=1)
    c.setFillColorRGB(1, 1, 1)
    c.rect(245, 755, 330, 18, stroke=0, fill=1)
    c.rect(45, 555, 400, 50, stroke=0, fill=1)
    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica", 11)
    c.drawString(250, 760, linha_digitavel(TROCADO))
    I2of5(TROCADO, barWidth=0.8, barHeight=40, checksum=0, bearers=0, quiet=0).drawOn(c, 50, 560)
    c.save()
    pagina = PdfReader(io.BytesIO(pdf)).pages[0]
    escritor = PdfWriter()
    nova = escritor.add_page(pagina)
    nova.merge_page(PdfReader(io.BytesIO(remendo.getvalue())).pages[0])
    nova.compress_content_streams()
    return gravar(escritor)


def cobrir_com_imagem(pdf: bytes) -> bytes:
    """Cobre a linha digitável com a foto de outra e estraga as barras, para a pessoa ter de digitar."""
    falso = pypdfium2.PdfDocument(boleto(TROCADO))[0].render(scale=3).to_pil()
    # A foto traz só a faixa da linha digitável. A imagem conta de cima para baixo; o PDF, de baixo.
    faixa = falso.crop((245 * 3, round((A4[1] - 773) * 3), 575 * 3, round((A4[1] - 755) * 3)))
    remendo = io.BytesIO()
    c = canvas.Canvas(remendo, pagesize=A4, invariant=1)
    c.drawImage(ImageReader(faixa), 245, 755, 330, 18)
    c.setFillColorRGB(1, 1, 1)
    c.rect(150, 555, 60, 50, stroke=0, fill=1)
    c.save()
    pagina = PdfReader(io.BytesIO(pdf)).pages[0]
    escritor = PdfWriter()
    nova = escritor.add_page(pagina)
    nova.merge_page(PdfReader(io.BytesIO(remendo.getvalue())).pages[0])
    nova.compress_content_streams()
    return gravar(escritor)


def escanear(pdf: bytes) -> bytes:
    """Troca a página por uma foto dela, como faz um scanner."""
    foto = pypdfium2.PdfDocument(pdf)[0].render(scale=200 / 72).to_pil().convert("L").quantize(8)
    saida = io.BytesIO()
    c = canvas.Canvas(saida, pagesize=A4, invariant=1)
    c.drawImage(ImageReader(foto), 0, 0, *A4)
    c.save()
    return saida.getvalue()


def com_qpdf(pdf: bytes, **opcoes) -> bytes:
    saida = io.BytesIO()
    with pikepdf.open(io.BytesIO(pdf)) as aberto:
        aberto.save(saida, **opcoes)
    return saida.getvalue()


def main() -> None:
    original = boleto(VERDADEIRO)
    adulterado = boleto(TROCADO)
    alterado = trocar_conteudo(original, adulterado)
    linearizado = com_qpdf(original, linearize=True)
    comprimido = com_qpdf(original, object_stream_mode=pikepdf.ObjectStreamMode.generate)

    arquivos = {
        "original": original,
        "alterado": alterado,
        "alterado-duas-vezes": trocar_conteudo(alterado, boleto(TROCADO, valor="R$ 950,00")),
        "alterado-e-regravado": com_qpdf(alterado),
        "linearizado": linearizado,
        "linearizado-e-alterado": trocar_conteudo(linearizado, adulterado),
        "comprimido": comprimido,
        "comprimido-e-alterado": trocar_conteudo(comprimido, adulterado),
        "assinado": assinar(original),
        "anotado": anotar(original),
        "qr-alterado": trocar_conteudo(
            original, boleto(VERDADEIRO, qr=pix("LOJA FICTICIA LTDA", chave=OUTRA_CHAVE))
        ),
        "remendado": remendar(original),
        "coberto-por-imagem": cobrir_com_imagem(original),
        "escaneado": escanear(original),
        "barras-trocadas": boleto(TROCADO, linha=VERDADEIRO),
        "valor-trocado": boleto(VERDADEIRO, valor="R$ 95,00"),
        "pix-trocado": boleto(VERDADEIRO, qr=pix("OUTRA PESSOA", valor="950.00")),
        "carne": carne(),
        # A segunda parcela ficou com as barras de outra conta.
        "carne-alterado": carne(codigo_de_barras("9" * 25, 123456, datetime.date(2027, 2, 15))),
        "com-senha": com_qpdf(original, encryption=pikepdf.Encryption(owner=SENHA, user=SENHA)),
    }
    for nome, conteudo in arquivos.items():
        (PASTA / f"{nome}.pdf").write_bytes(conteudo)
        print(f"{nome}.pdf: {len(conteudo)} bytes")


if __name__ == "__main__":
    main()
