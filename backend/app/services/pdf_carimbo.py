"""Carimbamento de PDFs anexados.

Espelha o `PdfToolkit::clone()` do PHP (que usa FPDI), mas faz overlay via
pypdf + reportlab:
  1. Gera um PDF de overlay (mesmo tamanho de cada página) com cabeçalho e rodapé.
  2. Merge das páginas originais com o overlay correspondente.

Cabeçalho: número do processo + e_doc.
Rodapé: página X/Y + data/hora atual.

Cache: o carimbado é gravado em disco e reutilizado em chamadas subsequentes.
O nome do arquivo junta tudo o que muda o carimbo (`nome_cache`):

- o **processo** (SI-70): o carimbo traz o número do processo, e o mesmo
  anexo pode estar em mais de um processo (RF-11);
- o **estado de substituição** (SI-72): versão 2+ leva "versão N" no
  cabeçalho, e a versão SUBSTITUÍDA leva uma faixa "DOCUMENTO SUBSTITUÍDO
  PELA VERSÃO N". Ser substituída muda depois do upload (chega uma versão
  nova; ou a nova é excluída e esta volta a valer), então cada estado tem o
  seu arquivo e nenhum caminho precisa lembrar de invalidar nada.

Anexo é imutável após upload, então o cache vale até o anexo sair daquele
processo (`invalidate_cache`).
"""
from __future__ import annotations

from datetime import datetime
from io import BytesIO
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from reportlab.lib.colors import HexColor
from reportlab.pdfgen import canvas

from ..config import get_settings, tenant_carimbados_dir

APRIMORA = HexColor("#1e3a5f")
GRAY = HexColor("#6b7280")
SUBSTITUIDO = HexColor("#b45309")


def texto_substituido(versao_substituta: int) -> str:
    return (
        f"DOCUMENTO SUBSTITUÍDO PELA VERSÃO {versao_substituta}"
        " · mantido no processo como histórico"
    )


class CarimboError(Exception):
    pass


def _gerar_overlay_pagina(
    width: float,
    height: float,
    *,
    numero_processo: str,
    e_doc: str,
    pagina_idx: int,
    total_paginas: int,
    emitido_em: str,
    versao: int = 1,
    substituido_pela_versao: int | None = None,
) -> bytes:
    """Cria um PDF de uma página única do tamanho dado, contendo só o carimbo."""
    buf = BytesIO()
    c = canvas.Canvas(buf, pagesize=(width, height))

    # Cabeçalho (faixa superior fina)
    header_h = 14
    c.setFillColor(APRIMORA)
    c.rect(0, height - header_h, width, header_h, fill=1, stroke=0)
    c.setFillColor(HexColor("#ffffff"))
    c.setFont("Helvetica-Bold", 8)
    c.drawString(8, height - header_h + 4, f"APRIMORA · Processo {numero_processo}")
    direita = f"e-doc: {e_doc}" if e_doc else ""
    if versao > 1:
        direita = f"{direita} · versão {versao}" if direita else f"versão {versao}"
    if direita:
        c.setFont("Helvetica", 7.5)
        c.drawRightString(width - 8, height - header_h + 4, direita)

    # SI-72 — faixa da versão substituída, logo abaixo do cabeçalho.
    if substituido_pela_versao is not None:
        faixa_h = 13
        c.setFillColor(SUBSTITUIDO)
        c.rect(0, height - header_h - faixa_h, width, faixa_h, fill=1, stroke=0)
        c.setFillColor(HexColor("#ffffff"))
        c.setFont("Helvetica-Bold", 7.5)
        c.drawCentredString(
            width / 2, height - header_h - faixa_h + 4,
            texto_substituido(substituido_pela_versao),
        )

    # Rodapé (faixa inferior fina)
    footer_h = 12
    c.setFillColor(HexColor("#f3f4f6"))
    c.rect(0, 0, width, footer_h, fill=1, stroke=0)
    c.setFillColor(GRAY)
    c.setFont("Helvetica", 7)
    c.drawString(8, 3, f"Página {pagina_idx}/{total_paginas}")
    c.drawRightString(width - 8, 3, f"Carimbado em {emitido_em}")

    c.showPage()
    c.save()
    return buf.getvalue()


def carimbar_pdf_bytes(
    pdf_bytes: bytes,
    *,
    numero_processo: str,
    e_doc: str,
    versao: int = 1,
    substituido_pela_versao: int | None = None,
) -> bytes:
    """Recebe bytes do PDF original, devolve bytes do PDF carimbado."""
    try:
        reader = PdfReader(BytesIO(pdf_bytes))
    except Exception as e:  # PDF corrompido
        raise CarimboError(f"Falha ao ler PDF: {type(e).__name__}: {e}")

    total = len(reader.pages)
    if total == 0:
        raise CarimboError("PDF sem páginas")

    writer = PdfWriter()
    # Hora de Brasília (SI-41): o carimbo é lido no PDF, fora do navegador.
    from ..utils.relogio import agora_utc
    from .relatorios_comum import hora_local  # lazy: evita ciclo de import

    now_str = hora_local(agora_utc()).strftime("%d/%m/%Y %H:%M")

    for idx, page in enumerate(reader.pages, start=1):
        # mediabox pode ter coords negativas em alguns PDFs; usamos width/height absolutos
        w = float(page.mediabox.width)
        h = float(page.mediabox.height)
        overlay_bytes = _gerar_overlay_pagina(
            w,
            h,
            numero_processo=numero_processo,
            e_doc=e_doc,
            pagina_idx=idx,
            total_paginas=total,
            emitido_em=now_str,
            versao=versao,
            substituido_pela_versao=substituido_pela_versao,
        )
        overlay_page = PdfReader(BytesIO(overlay_bytes)).pages[0]
        try:
            page.merge_page(overlay_page)
        except Exception:
            # Algumas páginas podem ter content stream incomum; pula carimbo nesta página
            # em vez de quebrar o PDF inteiro.
            pass
        writer.add_page(page)

    out = BytesIO()
    writer.write(out)
    return out.getvalue()


def nome_cache(
    anexo_id: int, processo_id: int, substituido_pela_versao: int | None = None
) -> str:
    """Nome do arquivo carimbado: anexo + processo + estado de substituição.

    - processo (SI-70): com a chave só por anexo, o primeiro processo a
      carimbar ficava gravado no cache e aparecia no carimbo dos outros;
    - estado (SI-72): cada estado tem o seu cache, e voltar a ser vigente
      reaproveita o antigo.
    """
    base = f"{anexo_id}-p{processo_id}"
    if substituido_pela_versao is None:
        return f"{base}.pdf"
    return f"{base}-subst-v{substituido_pela_versao}.pdf"


def cache_path(
    anexo_id: int,
    processo_id: int,
    tenant_slug: str,
    substituido_pela_versao: int | None = None,
) -> Path:
    """Path do cache carimbado de um anexo **dentro de um processo**, no
    estado de substituição dado."""
    return tenant_carimbados_dir(tenant_slug) / nome_cache(
        anexo_id, processo_id, substituido_pela_versao
    )


def _legacy_dir() -> Path:
    settings = get_settings()
    legacy = Path(settings.uploads_dir) / "carimbados"
    legacy.mkdir(parents=True, exist_ok=True)
    return legacy


def _caches_antigos(anexo_id: int, tenant_slug: str | None) -> list[Path]:
    """Caches dos formatos sem o processo (`{id}.pdf` e `{id}-subst-v{N}.pdf`,
    anteriores ao SI-70): não são mais lidos, só apagados quando o anexo sai
    de um processo."""
    dirs = [_legacy_dir()]
    if tenant_slug:
        dirs.insert(0, tenant_carimbados_dir(tenant_slug))
    paths: list[Path] = []
    for d in dirs:
        paths.append(d / f"{anexo_id}.pdf")
        paths.extend(d.glob(f"{anexo_id}-subst-v*.pdf"))
    return paths


async def carimbar_anexo_com_cache(
    *,
    anexo_id: int,
    processo_id: int,
    numero_processo: str,
    e_doc: str,
    tenant_slug: str,
    versao: int = 1,
    substituido_pela_versao: int | None = None,
) -> Path:
    """Retorna o path do PDF carimbado do anexo no processo dado, gerando e
    cacheando se necessário.

    O original é lido pela abstração de storage (`services/storage.py`), não
    por caminho local. Levanta `FileNotFoundError` se o original não existir.
    **Não autoriza**: quem chama já tem de ter passado pelo guard de sigilo.
    O cache de carimbados continua no disco local."""
    cache = cache_path(anexo_id, processo_id, tenant_slug, substituido_pela_versao)
    if cache.exists():
        return cache

    from .storage import obter_storage

    original_bytes = await obter_storage().get_bytes(tenant_slug, e_doc)
    stamped = carimbar_pdf_bytes(
        original_bytes,
        numero_processo=numero_processo,
        e_doc=e_doc,
        versao=versao,
        substituido_pela_versao=substituido_pela_versao,
    )
    cache.write_bytes(stamped)
    return cache


def invalidate_cache(anexo_id: int, processo_id: int, tenant_slug: str) -> None:
    """Remove os caches do anexo naquele processo, em todos os estados de
    substituição (chamar quando o anexo sai do processo). O cache do mesmo
    anexo em outros processos fica — o carimbo de lá continua valendo. Apaga
    também os caches dos formatos antigos, sem o processo."""
    vigente = cache_path(anexo_id, processo_id, tenant_slug)
    substituidos = vigente.parent.glob(f"{anexo_id}-p{processo_id}-subst-v*.pdf")
    for path in (vigente, *substituidos, *_caches_antigos(anexo_id, tenant_slug)):
        path.unlink(missing_ok=True)
