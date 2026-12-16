"""SI-41 — PDF e texto gerados fora dos Relatórios saem na hora de Brasília.

O banco guarda UTC sem fuso. 02:30 UTC do dia 11 é 23:30 do dia 10 em
Brasília: é o caso que mostra a conversão (hora E dia mudam). Sem banco.
"""
from __future__ import annotations

from datetime import datetime
from io import BytesIO

from pypdf import PdfReader

from app.services.ia.contexto import _data, _data_hora
from app.services.pdf_protocolo import gerar_comprovante_protocolo

GRAVADO_UTC = datetime(2026, 12, 11, 2, 30)


def test_comprovante_e_contexto_da_ia_em_brasilia_perto_da_meia_noite():
    pdf = gerar_comprovante_protocolo(
        numero_processo="P000001/2026",
        manifestante="Fulana de Tal",
        especie="Ofício",
        assunto="Assunto",
        unidade="Protocolo Geral",
        data_recepcao=GRAVADO_UTC,
    )
    texto = "\n".join(p.extract_text() for p in PdfReader(BytesIO(pdf)).pages)
    assert "10/12/2026 23:30" in texto
    assert "11/12/2026 02:30" not in texto
    assert "(hora de Brasília)" in texto

    assert _data_hora(GRAVADO_UTC) == "10/12/2026 23:30"
    assert _data(GRAVADO_UTC) == "10/12/2026"


def test_prazo_do_encaminhamento_vence_no_fim_do_dia_de_brasilia():
    """Prazo "10/12" vale até 23:59:59 de Brasília = 02:59:59 UTC do dia 11.
    Antes, às 21h de Brasília (00:00 UTC) o processo já virava "atrasado"."""
    from datetime import date

    from app.services.prazos import prazo_da_caixa

    def status(now: datetime) -> str:
        return prazo_da_caixa(
            data_abertura=datetime(2026, 12, 1, 12, 0),
            prazo_snapshot_dias=None,
            prazo_encaminhamento=date(2026, 12, 10),
            arquivado=False,
            now=now,
        ).status

    assert status(datetime(2026, 12, 11, 1, 0)) == "vencendo"  # 22:00 do dia 10
    assert status(datetime(2026, 12, 11, 2, 59, 59)) == "vencendo"  # 23:59:59
    assert status(datetime(2026, 12, 11, 3, 0, 0)) == "atrasado"  # 00:00 do dia 11
    vence = prazo_da_caixa(
        data_abertura=datetime(2026, 12, 1, 12, 0),
        prazo_snapshot_dias=None,
        prazo_encaminhamento=date(2026, 12, 10),
        arquivado=False,
        now=datetime(2026, 12, 9, 12, 0),
    ).vence_em
    assert vence == datetime(2026, 12, 11, 2, 59, 59)
