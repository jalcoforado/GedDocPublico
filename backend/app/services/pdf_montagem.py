"""Monta um PDF completo do processo: capa + anexos PDF carimbados.

Espelha `Imprimir::montarProcesso()` do PHP. Versão atual:
- Inclui capa (sempre).
- Inclui todos os anexos PDF ativos do processo, na ordem de `anexo_processo.ordem`.
- Anexos não-PDF são pulados (silenciosamente). Conversão de imagem→PDF
  fica para iteração futura.
- Anexos com PDF corrompido são pulados (carimbo falha, log no stdout).

Reusa o cache de carimbado: se o anexo já foi carimbado antes, leitura instantânea.
"""
from __future__ import annotations

from io import BytesIO

from pypdf import PdfReader, PdfWriter

from ..schemas.processo import ProcessoDetail
from .pdf_capa import gerar_capa_pdf
from .pdf_carimbo import CarimboError, carimbar_anexo_com_cache
from .pdf_selo_assinatura import SeloAssinatura, aplicar_selos_pdf_bytes


async def gerar_processo_completo_pdf(
    detail: ProcessoDetail,
    *,
    tenant_slug: str,
    selos: dict[int, list[SeloAssinatura]] | None = None,
) -> bytes:
    """`selos` (SI-68): por id de anexo, os selos das assinaturas posicionadas,
    desenhados por cima do carimbo — os mesmos do `carimbado.pdf` avulso."""
    writer = PdfWriter()

    # 1. Capa
    capa_bytes = gerar_capa_pdf(detail)
    for p in PdfReader(BytesIO(capa_bytes)).pages:
        writer.add_page(p)

    # 2. Anexos PDF na ordem definida em anexo_processo.ordem.
    pdf_anexos = [
        a for a in detail.anexos
        if a.e_doc and a.e_doc.lower().endswith(".pdf")
    ]
    pdf_anexos.sort(key=lambda a: (a.ordem if a.ordem is not None else 9999, a.id))
    # SI-72 — a versão substituída continua no PDF (folha não se renumera),
    # mas com a faixa "substituído pela versão N".
    por_id = {a.id: a for a in detail.anexos}

    for anexo in pdf_anexos:
        # A sucessora pode não estar na lista (desentranhada); a versão dela é
        # sempre a desta + 1.
        substituta = None
        if anexo.id_anexo_substituto is not None:
            sucessora = por_id.get(anexo.id_anexo_substituto)
            substituta = sucessora.versao if sucessora else (anexo.versao or 1) + 1
        # O original é lido pela abstração de storage (services/storage.py),
        # que mantém o fallback legado (Sobral) do download avulso.
        try:
            carimbado_path = await carimbar_anexo_com_cache(
                anexo_id=anexo.id,
                processo_id=detail.id,
                numero_processo=detail.numero_processo,
                e_doc=anexo.e_doc or "",
                tenant_slug=tenant_slug,
                versao=anexo.versao or 1,
                substituido_pela_versao=substituta,
            )
        except CarimboError:
            # PDF corrompido — pula em vez de quebrar a montagem inteira.
            continue
        except FileNotFoundError:
            # Arquivo ausente do storage — pula, como antes da abstração.
            continue
        try:
            do_anexo = (selos or {}).get(anexo.id)
            origem = (
                BytesIO(aplicar_selos_pdf_bytes(carimbado_path.read_bytes(), do_anexo))
                if do_anexo
                else str(carimbado_path)
            )
            for p in PdfReader(origem).pages:
                writer.add_page(p)
        except Exception:
            continue

    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()
