"""Guarda: listagem de processo filtra sigilo por `sigilo.filtro_visivel` (SI-64).

O filtro antigo, `Processo.nivel_sigilo.in_(niveis)`, só conhece a escada de
graus. Com o nível `restrito` (visível por vínculo: unidade dona, unidades por
onde passou, quem abriu), quem o usar de novo esconde o processo da própria
unidade que o tramita — e ninguém percebe, porque a lista só fica menor.
Esta guarda reprova o uso fora de `services/sigilo.py`.
"""
from __future__ import annotations

import re
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
PADRAO = re.compile(r"nivel_sigilo\s*\.\s*in_\(")
PERMITIDOS = {"services/sigilo.py"}


def test_ninguem_filtra_sigilo_com_in_fora_do_servico_de_sigilo():
    achados = []
    for arquivo in APP.rglob("*.py"):
        rel = arquivo.relative_to(APP).as_posix()
        if rel in PERMITIDOS:
            continue
        for n, linha in enumerate(arquivo.read_text(encoding="utf-8").splitlines(), 1):
            if PADRAO.search(linha):
                achados.append(f"{rel}:{n}: {linha.strip()}")
    assert not achados, (
        "Use `sigilo.filtro_visivel(niveis)` — o `in_` não enxerga o restrito por "
        "vínculo:\n" + "\n".join(achados)
    )


def test_a_guarda_acha_o_padrao():
    """Guarda verde só vale depois de invertida (CLAUDE.md §F3)."""
    assert PADRAO.search("stmt.where(Processo.nivel_sigilo.in_(niveis))")
    assert PADRAO.search("Processo.nivel_sigilo .in_( x)")
    assert not PADRAO.search("filtro_visivel(niveis)")
