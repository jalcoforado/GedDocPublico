"""SI-101 — "hoje" no backend é o dia de Brasília, não o do container.

O container roda em UTC. Às 22h de Brasília do dia 17 já é 01:00 UTC do dia
18, e `date.today()` respondia 18: prazo de hoje aparecia vencido, data
padrão de registro saía com amanhã, denúncia de "amanhã" passava pela
validação de data futura. Sem banco.
"""
from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.utils import relogio

# 22:00 de 17/12 em Brasília (UTC-3).
VINTE_E_DUAS_UTC = datetime(2026, 12, 18, 1, 0)
DIA_17 = date(2026, 12, 17)
DIA_18 = date(2026, 12, 18)


@pytest.fixture
def relogio_as_22h(monkeypatch):
    """Congela o relógio único às 22h de Brasília (01:00 UTC do dia seguinte)."""
    monkeypatch.setattr(relogio, "agora_utc", lambda: VINTE_E_DUAS_UTC)


@pytest.mark.parametrize(
    ("agora_utc", "esperado"),
    [
        (datetime(2026, 12, 18, 1, 0), DIA_17),  # 22:00 de Brasília
        (datetime(2026, 12, 18, 2, 59, 59), DIA_17),  # 23:59:59
        (datetime(2026, 12, 18, 3, 0), DIA_18),  # meia-noite
        (datetime(2026, 12, 17, 12, 0), DIA_17),  # meio-dia, sem ambiguidade
    ],
)
def test_hoje_brasilia_vira_o_dia_a_meia_noite_de_brasilia(monkeypatch, agora_utc, esperado):
    monkeypatch.setattr(relogio, "agora_utc", lambda: agora_utc)
    assert relogio.hoje_brasilia() == esperado


def test_dia_brasilia_de_um_instante_das_22h():
    assert relogio.dia_brasilia(VINTE_E_DUAS_UTC) == DIA_17


def test_inicio_do_dia_utc_e_tres_da_manha_utc():
    assert relogio.inicio_do_dia_utc(DIA_17) == datetime(2026, 12, 17, 3, 0)


def test_relatorio_montado_usa_o_mesmo_hoje(relogio_as_22h):
    from app.services.relatorios_montado import hoje_local

    assert hoje_local() == DIA_17


def test_data_de_amanha_continua_futura_as_22h(relogio_as_22h):
    """Às 22h do dia 17 a denúncia com fato no dia 18 é futura. Antes passava,
    porque o "hoje" do container já era 18."""
    from app.schemas.transporte_regulado import DenunciaCidadaoCreate

    DenunciaCidadaoCreate(id_tipo=1, descricao="x", data_fato=DIA_17)
    with pytest.raises(ValidationError, match="não pode ser futura"):
        DenunciaCidadaoCreate(id_tipo=1, descricao="x", data_fato=DIA_18)


def test_prazo_de_hoje_nao_esta_vencido_as_22h(relogio_as_22h):
    """Pedido de avaliação com prazo no dia 17 não está vencido às 22h do 17."""
    from sqlalchemy.dialects import postgresql

    from app.services.avaliacoes import pedido_com_prazo_vencido

    sql = str(pedido_com_prazo_vencido().compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert "'2026-12-17'" in sql
    assert "'2026-12-18'" not in sql


# Fora de `app/cli/` (seeds de demonstração, onde o dia exato não importa),
# ninguém calcula "hoje" pelo relógio do container.
_HOJE_DO_CONTAINER = re.compile(
    r"\.today\(\)|utcnow\(\)\.date\(\)|now\([^)]*\)\.date\(\)|\bagora\.date\(\)"
)
_LIBERADOS = {"app/utils/relogio.py"}  # cita o padrão na docstring


def test_ninguem_calcula_hoje_pelo_relogio_do_container():
    raiz = Path(__file__).resolve().parents[1]
    achados = []
    for arq in sorted((raiz / "app").rglob("*.py")):
        rel = arq.relative_to(raiz).as_posix()
        if rel.startswith("app/cli/") or rel in _LIBERADOS:
            continue
        for n, linha in enumerate(arq.read_text(encoding="utf-8").splitlines(), 1):
            if _HOJE_DO_CONTAINER.search(linha):
                achados.append(f"{rel}:{n}: {linha.strip()}")
    assert not achados, (
        "Use `utils.relogio.hoje_brasilia()` — das 21h à meia-noite de Brasília o "
        "container (UTC) já está no dia seguinte (SI-101):\n" + "\n".join(achados)
    )
