"""Tela inicial por perfil (SI-111): para onde o login leva cada pessoa.

Ordem do destino: troca obrigatória de senha (SEC-1) → `?next=` → tela que a
PRÓPRIA pessoa escolheu em Meu perfil (`utils.usuario.tela_inicial`) → tela
inicial do perfil → `/home`. A escolha da pessoa só vale se ela alcança a
tela; se não alcança (perdeu a permissão, módulo descontratado), cai para a do
perfil, como se não tivesse escolhido.

Com mais de um perfil, vale a tela do perfil de MAIOR nível (menor
`nivel.valor`) entre os que têm tela definida; empate, o perfil mais antigo.
Se a pessoa não alcança essa tela (módulo não contratado ou sem permissão de
leitura), vai para `/home`; não se tenta o perfil seguinte.
"""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Usuario
from .permissoes import UserPermissions, load_permissions


@dataclass(frozen=True)
class Tela:
    chave: str
    rotulo: str
    href: str
    # Basta UMA destas transações para ler a tela, como no menu do frontend.
    codigos: frozenset[str]


# Chave gravada em `utils.grupo.tela_inicial`: não renomear. Tirar uma daqui é
# seguro, o perfil que a usava passa a cair em `/home`.
TELAS: tuple[Tela, ...] = (
    Tela(
        "despesa_visao_geral",
        "Visão geral da Despesa",
        "/m/pagamentos",
        # `PERMS_LEITURA` de `routers/pagamentos_debitos.py`.
        frozenset({
            "pagamento_solicitar", "pagamento_gerir", "pagamento_validar",
            "pagamento_autorizar", "pagamento_pagar", "pagamento_auditar",
            "pagamento_cadastro",
        }),
    ),
    Tela(
        "despesa_autorizacoes", "Autorizações da Despesa",
        "/m/pagamentos/autorizacao", frozenset({"pagamento_autorizar"}),
    ),
    Tela(
        "despesa_tesouraria", "Tesouraria",
        "/m/pagamentos/tesouraria", frozenset({"pagamento_pagar"}),
    ),
    Tela(
        "processos_caixas", "Caixas de processos",
        "/m/protocolo/processos", frozenset({"processo"}),
    ),
    Tela(
        "processos_painel", "Painel de processos",
        "/m/protocolo/painel", frozenset({"processo"}),
    ),
    Tela("frota_visao_geral", "Visão geral da Frota", "/m/frota", frozenset({"frota"})),
    Tela(
        "transporte_visao_geral", "Visão geral do Transporte",
        "/m/transporte", frozenset({"transporte_regulado"}),
    ),
)
TELA_POR_CHAVE = {t.chave: t for t in TELAS}


def alcanca(tela: Tela, perms: UserPermissions) -> bool:
    """A pessoa consegue ler a tela: módulo contratado e (sem ser SU) uma das
    transações de leitura."""
    if perms.is_super_usuario:
        return bool(tela.codigos - perms.codigos_bloqueados)
    return any(p.codigo in tela.codigos for p in perms.items)


def telas_alcancaveis(perms: UserPermissions) -> list[Tela]:
    """O cardápio de Meu perfil: só as telas que a pessoa abre hoje."""
    return [t for t in TELAS if alcanca(t, perms)]


def href_da_tela_inicial(perms: UserPermissions, escolhida: str | None = None) -> str | None:
    """Caminho da tela inicial, ou `None` (o chamador usa `/home`).

    `escolhida` é a chave gravada na própria pessoa; vence a do perfil quando
    ela alcança a tela."""
    pessoal = TELA_POR_CHAVE.get(escolhida or "")
    if pessoal is not None and alcanca(pessoal, perms):
        return pessoal.href
    tela = TELA_POR_CHAVE.get(perms.tela_inicial or "")
    if tela is None:
        return None
    return tela.href if alcanca(tela, perms) else None


async def tela_inicial_do_login(db: AsyncSession, user: Usuario) -> str | None:
    """A mesma regra para quem está entrando: a sessão nasce na lotação principal."""
    return href_da_tela_inicial(
        await load_permissions(
            db, user.id, tenant_id=user.tenant_id, id_unidade_contexto=user.id_unidade_trabalho
        ),
        escolhida=user.tela_inicial,
    )
