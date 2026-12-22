"""Engine de placeholders para templates de documento.

Resolve tokens `{{chave}}` de um template contra dados do processo, UMA ÚNICA VEZ
ao instanciar a minuta (snapshot "mail-merge", não live-binding). Substituição por
WHITELIST — nunca `eval`. Cada valor passa por `html.escape()` porque é injetado em
HTML que depois vira PDF (evita injeção de markup vinda de campos de dados).

Token desconhecido é deixado LITERAL (o admin/usuário percebe que o template tem um
placeholder inválido), nunca levanta erro.
"""
from __future__ import annotations

import html
import re
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    Anexo,
    AnexoProcesso,
    Assunto,
    Manifestante,
    Processo,
    Servico,
    Tenant,
    UnidadeTrabalho,
    Usuario,
)
from ..schemas.manifestante import telefone_para_exibir
from ..utils.relogio import agora_utc

_TOKEN_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}")

# Catálogo de placeholders disponíveis (para a UI do admin exibir como chips).
# Nota PR-E: {{PAGE_COUNT}} e {{PAGE_NUMBER}} não são suportados (bug no WeasyPrint).
# Será implementado em PR-F.
PLACEHOLDERS_DISPONIVEIS: list[dict[str, str]] = [
    {"chave": "processo.numero", "descricao": "Número do processo"},
    {"chave": "processo.data_abertura", "descricao": "Data de abertura (dd/mm/aaaa)"},
    {"chave": "processo.assunto", "descricao": "Assunto do processo"},
    {"chave": "processo.observacao", "descricao": "Observação do processo"},
    {"chave": "requerente.nome", "descricao": "Nome do requerente/manifestante"},
    {"chave": "requerente.cpf_cnpj", "descricao": "CPF/CNPJ do requerente"},
    {"chave": "requerente.email", "descricao": "E-mail do requerente"},
    {"chave": "requerente.telefone", "descricao": "Telefone do requerente"},
    {"chave": "unidade.nome", "descricao": "Unidade proprietária do processo"},
    {"chave": "unidade.sigla", "descricao": "Sigla da unidade"},
    {"chave": "servico.nome", "descricao": "Serviço que originou o processo"},
    {"chave": "data_hoje", "descricao": "Data de hoje (dd/mm/aaaa)"},
    {"chave": "usuario.nome", "descricao": "Nome do redator (usuário atual)"},
    {"chave": "tenant.nome", "descricao": "Nome da prefeitura/tenant"},
    # F10 (benchmark SUiTE) — TO-CAPACITY e NUM-CI.
    {"chave": "destinatario.nome", "descricao": "Destinatário do documento (digitado ao redigir)"},
    {
        "chave": "documento.numero",
        "descricao": "Posição estimada deste documento entre os anexos do processo "
        "(pode mudar se outro anexo entrar antes da finalização)",
    },
]


def _fmt_data(dt: datetime | None) -> str:
    """Dia em Brasília (SI-41): o documento redigido às 22h não pode sair
    datado do dia seguinte, que é o dia em UTC."""
    if dt is None:
        return ""
    from .relatorios_comum import hora_local  # lazy: evita ciclo de import

    return hora_local(dt).strftime("%d/%m/%Y")


async def build_context(
    db: AsyncSession,
    *,
    tenant_id: int,
    processo: Processo,
    usuario: Usuario,
    destinatario: str | None = None,
) -> dict[str, str]:
    """Monta o dicionário de valores dos placeholders a partir do processo.

    Faz as cargas relacionadas (assunto, requerente, unidade, serviço, tenant)
    filtrando por `tenant_id` — coerência de tenant garantida.

    `destinatario` (F10) não tem fonte no processo — vem de quem chama
    (digitado na criação da minuta). `documento.numero` é a contagem de
    anexos ATIVOS do processo + 1: uma ESTIMATIVA de posição no momento da
    redação, não recalculada na finalização — mesmo espírito do
    `pagina_processo` do F8 (estimativa sobre cache, não uma nova leitura).
    """

    async def _scalar(model, pk):  # type: ignore[no-untyped-def]
        if pk is None:
            return None
        return (
            await db.execute(
                select(model).where(model.id == pk, model.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()

    assunto = await _scalar(Assunto, processo.id_assunto)
    manifestante = await _scalar(Manifestante, processo.id_manifestante)
    unidade = await _scalar(UnidadeTrabalho, processo.id_unidade_proprietaria)
    servico = await _scalar(Servico, processo.id_servico)
    tenant = (
        await db.execute(select(Tenant).where(Tenant.id == tenant_id))
    ).scalar_one_or_none()
    qtd_anexos_ativos = (
        await db.execute(
            select(func.count(AnexoProcesso.id))
            .select_from(AnexoProcesso)
            .join(Anexo, Anexo.id == AnexoProcesso.id_anexo)
            .where(
                AnexoProcesso.id_processo == processo.id,
                AnexoProcesso.tenant_id == tenant_id,
                AnexoProcesso.desentranhado_em.is_(None),
                Anexo.excluido.is_(False),
                Anexo.ativo.is_(True),
            )
        )
    ).scalar_one()

    telefone = ""
    if manifestante is not None:
        # Gravado só com dígitos desde 2026-11-04: o documento mostra formatado.
        telefone = telefone_para_exibir(
            manifestante.telefone_celular
            or manifestante.telefone_residencial
            or manifestante.telefone_comercial
        )

    return {
        "processo.numero": processo.numero_processo or "",
        "processo.data_abertura": _fmt_data(processo.data_hora_abertura),
        "processo.assunto": (assunto.assunto if assunto else ""),
        "processo.observacao": processo.observacao or "",
        "requerente.nome": (manifestante.nome if manifestante else "") or "",
        "requerente.cpf_cnpj": (manifestante.cpf_cnpj if manifestante else "") or "",
        "requerente.email": (manifestante.email if manifestante else "") or "",
        "requerente.telefone": telefone,
        "unidade.nome": (unidade.unidade_trabalho if unidade else "") or "",
        "unidade.sigla": (unidade.sigla if unidade else "") or "",
        "servico.nome": (servico.nome if servico else "") or "",
        "data_hoje": _fmt_data(agora_utc()),
        "usuario.nome": usuario.nome or "",
        "tenant.nome": (tenant.nome if tenant else "") or "",
        "destinatario.nome": destinatario or "",
        "documento.numero": str(qtd_anexos_ativos + 1),
    }


def resolve(corpo_html: str, contexto: dict[str, str]) -> str:
    """Substitui `{{chave}}` por `html.escape(valor)`. Token fora da whitelist fica literal."""

    def _sub(m: re.Match[str]) -> str:
        chave = m.group(1)
        if chave in contexto:
            return html.escape(contexto[chave])
        return m.group(0)  # literal — placeholder desconhecido

    return _TOKEN_RE.sub(_sub, corpo_html)
