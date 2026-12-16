"""Sigilo gradual — classificação de acesso à informação (LAI, Lei 12.527/2011).

Seis níveis ordenados por sensibilidade crescente:
  0. ostensivo     — público, sem restrição (espelhado em `processo.publico`).
  1. interno       — não-público; visível só a servidores. Sem prazo legal.
  2. restrito      — dado pessoal (LAI art. 31). Visível só a quem tem vínculo
                     com o processo (ver abaixo). Sem TCI e sem prazo; guarda a
                     hipótese legal em `sigilo_fundamento_legal`. (SI-64)
  3. reservado     — sigilo legal, prazo máximo 5 anos.
  4. secreto       — sigilo legal, prazo máximo 15 anos.
  5. ultrassecreto — sigilo legal, prazo máximo 25 anos.

`interno` não consta da LAI (que tem só ostensivo + 3 graus de sigilo); foi
adicionado pra cobrir documentos administrativos não-públicos que não exigem
TCI formal. Os três graus de sigilo exigem Termo de Classificação da Informação:
fundamento legal + autoridade classificadora + prazo de desclassificação
(LAI art. 24 §1º e art. 28).

Controle de acesso: o usuário tem credencial `nivel_acesso_sigilo`. Pode
acessar processo cujo nível seja <= sua credencial (need-to-know por grau).
Super-usuário ignora a checagem.

**Restrito é a exceção à escada (SI-64, decisão de 2026-11-29).** Além de quem
tem credencial `restrito` ou acima, o processo restrito é visto por quem tem
VÍNCULO com ele: quem o abriu, o responsável, os corresponsáveis (SI-76), quem está em
cópia (pessoa, ou lotado na unidade em cópia — SI-96), e as lotações (principal e
secundárias) do usuário que forem a unidade dona, a unidade onde ele está ou
uma unidade para onde ele foi enviado (recebido, ou ainda a receber — senão o
destino não conseguiria recebê-lo). É o "restrito" do SEI: segue as unidades
por onde o processo passa. A regra mora em DOIS lugares que não podem
divergir: `filtro_visivel` (SQL, listagens) e `assert_acesso_processo` (um id).

O rank de `restrito` fica entre `interno` e `reservado`. Inserir no meio é
seguro porque nada persiste o rank: banco e credencial guardam a string, e a
comparação é sempre relativa (quem tinha `reservado` continua alcançando tudo
que alcançava, e agora também o restrito).
"""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import and_, exists, false, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import tenant_filter
from ..models import Encaminhamento, Processo
from ..models.corresponsavel import PAPEL_COPIA, PAPEL_CORRESPONSAVEL

# Ordem == rank (índice). NÃO reordenar — o rank é a base da comparação de
# acesso. (Inserir no meio é seguro só se o novo nível for, de fato, mais
# sensível que os de baixo e menos que os de cima: ver o docstring.)
NIVEIS: tuple[str, ...] = (
    "ostensivo",
    "interno",
    "restrito",
    "reservado",
    "secreto",
    "ultrassecreto",
)

NIVEL_RANK: dict[str, int] = {n: i for i, n in enumerate(NIVEIS)}

NIVEL_LABEL: dict[str, str] = {
    "ostensivo": "Ostensivo",
    "interno": "Interno",
    "restrito": "Restrito",
    "reservado": "Reservado",
    "secreto": "Secreto",
    "ultrassecreto": "Ultrassecreto",
}

# Graus de sigilo legal (LAI art. 24) que exigem TCI. ostensivo/interno/restrito não.
GRAUS_SIGILO_LEGAL: frozenset[str] = frozenset(
    {"reservado", "secreto", "ultrassecreto"}
)

# Prazo máximo de restrição por grau (LAI art. 24 §1º). None = sem prazo legal.
PRAZO_MAX_ANOS: dict[str, int | None] = {
    "ostensivo": None,
    "interno": None,
    "restrito": None,
    "reservado": 5,
    "secreto": 15,
    "ultrassecreto": 25,
}

NIVEL_DEFAULT = "ostensivo"
CREDENCIAL_DEFAULT = "interno"
NIVEL_RESTRITO = "restrito"

# Níveis que a ABERTURA aceita. Sigilo legal (reservado+) só em "Classificar
# sigilo", com TCI (SI-64, decisão 5).
NIVEIS_ABERTURA: tuple[str, ...] = ("ostensivo", "interno", "restrito")

# Níveis que podem ser o MÍNIMO de um tipo/assunto (SI-64). Ostensivo é a
# ausência de mínimo (NULL); reservado+ não, porque a abertura não os aceita.
NIVEIS_MINIMO: tuple[str, ...] = ("interno", "restrito")

# Hipótese legal quando ninguém escreveu outra: o restrito é, por definição,
# informação pessoal.
HIPOTESE_LEGAL_PADRAO = "Informação pessoal (Lei nº 12.527/2011, art. 31)"

# A partir deste nível, abrir o processo ou baixar um anexo dele fica
# registrado na auditoria (SI-64, decisão 6).
RANK_REGISTRA_ACESSO = 2  # == NIVEL_RANK["restrito"]


class AlcanceSigilo(list):
    """Os níveis que um usuário alcança MAIS o que ele precisa para alcançar o
    restrito por vínculo (id e lotações).

    É uma `list[str]` de propósito: os ~25 consumidores que recebem
    `niveis_permitidos: list[str] | None` continuam recebendo uma lista, e só o
    ponto que monta o SQL (`filtro_visivel`) olha os campos a mais. Uma lista
    simples (sem vínculo) também é aceita em todo lugar e simplesmente não vê o
    restrito alheio — falha fechada.

    Não atravessa o Celery sozinha (o JSON perde os atributos): use
    `para_task()` / `de_task()`.
    """

    def __init__(self, niveis, *, id_usuario: int | None, ids_unidade: list[int]):
        super().__init__(niveis)
        self.id_usuario = id_usuario
        self.ids_unidade = list(ids_unidade)

    def para_task(self) -> dict:
        return {
            "niveis": list(self),
            "id_usuario": self.id_usuario,
            "ids_unidade": self.ids_unidade,
        }

    @classmethod
    def de_task(cls, valor):
        """Inverso de `para_task`. Lista simples ou None passam como vieram."""
        if isinstance(valor, dict):
            return cls(
                valor.get("niveis") or [],
                id_usuario=valor.get("id_usuario"),
                ids_unidade=valor.get("ids_unidade") or [],
            )
        return valor


class SigiloError(Exception):
    """Erro de validação/autorização na classificação de sigilo."""


class SigiloAcessoError(SigiloError):
    """Acesso negado pelo nível de sigilo. Mapear para 404 — não vaza a
    existência do processo/anexo sigiloso para quem não tem credencial."""


def is_nivel_valido(nivel: str) -> bool:
    return nivel in NIVEL_RANK


def exige_tci(nivel: str) -> bool:
    """Se o nível é grau de sigilo legal (exige fundamento + autoridade + prazo)."""
    return nivel in GRAUS_SIGILO_LEGAL


def niveis_permitidos(credencial: str) -> list[str]:
    """Níveis que uma credencial pode acessar (do ostensivo até a credencial)."""
    rank = NIVEL_RANK.get(credencial, NIVEL_RANK[CREDENCIAL_DEFAULT])
    return list(NIVEIS[: rank + 1])


def pode_acessar(
    credencial: str, nivel_processo: str, *, is_super: bool = False
) -> bool:
    """True se a credencial alcança o nível do processo. Super-usuário sempre."""
    if is_super:
        return True
    cred_rank = NIVEL_RANK.get(credencial, NIVEL_RANK[CREDENCIAL_DEFAULT])
    proc_rank = NIVEL_RANK.get(nivel_processo, 0)
    return proc_rank <= cred_rank


def pode_classificar_em(credencial: str, nivel: str, *, is_super: bool = False) -> bool:
    """Quem pode pôr um processo NESTE nível. Restrito é a exceção: qualquer
    servidor (credencial interno ou acima) pode restringir — restringir só
    fecha o acesso, e quem restringe é justamente quem tem vínculo."""
    if is_super:
        return True
    if nivel == NIVEL_RESTRITO:
        return NIVEL_RANK.get(credencial, NIVEL_RANK[CREDENCIAL_DEFAULT]) >= NIVEL_RANK["interno"]
    return pode_acessar(credencial, nivel)


async def ids_lotacao(db: AsyncSession, *, tenant_id: int, id_usuario: int) -> list[int]:
    """Lotação principal + secundárias (as mesmas de `permissoes.listar_lotacoes`,
    sem o nome). TODAS contam para o vínculo, não só a lotação ativa: trocar de
    setor no seletor não pode esconder o processo que a pessoa recebeu no outro."""
    from ..models import Usuario, UsuarioUnidadeTrabalho

    principal = (
        await db.execute(
            select(Usuario.id_unidade_trabalho).where(Usuario.id == id_usuario)
        )
    ).scalar_one_or_none()
    secundarias = (
        await db.execute(
            select(UsuarioUnidadeTrabalho.id_unidade_trabalho).where(
                UsuarioUnidadeTrabalho.id_usuario == id_usuario,
                UsuarioUnidadeTrabalho.tenant_id == tenant_id,
                UsuarioUnidadeTrabalho.excluido.is_(False),
            )
        )
    ).scalars().all()
    ids = {u for u in [principal, *secundarias] if u is not None}
    return sorted(ids)


def corresponsavel_ativo_sql(id_usuario: int):
    """Predicado "o usuário é corresponsável ATIVO do processo" (SI-76).
    Correlacionado com `Processo`. Serve ao vínculo do restrito e ao "Meus"
    (`services/processos.py`): uma regra só para os dois."""
    from ..models import ProcessoCorresponsavel as PC

    return exists().where(
        PC.id_processo == Processo.id,
        PC.tenant_id == Processo.tenant_id,
        PC.id_usuario == id_usuario,
        PC.papel == PAPEL_CORRESPONSAVEL,
        PC.removido_em.is_(None),
    )


def _acompanha_sql(*, id_usuario: int | None, ids_unidade: list[int], papel: str | None):
    """Predicado "o usuário acompanha o processo" (SI-96): uma linha ATIVA de
    quem acompanha para ele ou para uma das suas lotações. `papel=None` =
    qualquer papel. Correlacionado com `Processo`."""
    from ..models import ProcessoCorresponsavel as PC

    alvos = []
    if id_usuario is not None:
        alvos.append(PC.id_usuario == id_usuario)
    if ids_unidade:
        alvos.append(PC.id_unidade.in_(ids_unidade))
    if not alvos:
        return false()
    conds = [
        PC.id_processo == Processo.id,
        PC.tenant_id == Processo.tenant_id,
        PC.removido_em.is_(None),
        or_(*alvos),
    ]
    if papel is not None:
        conds.append(PC.papel == papel)
    return exists().where(*conds)


def em_copia_sql(*, id_usuario: int | None, ids_unidade: list[int]):
    """Predicado "o processo está EM CÓPIA para o usuário" (SI-96): para ele ou
    para uma das suas lotações. Alimenta o selo "Em cópia" da lista."""
    return _acompanha_sql(id_usuario=id_usuario, ids_unidade=ids_unidade, papel=PAPEL_COPIA)


def vinculo_sql(*, id_usuario: int | None, ids_unidade: list[int]):
    """Predicado SQL "o usuário tem vínculo com o processo" (ver o docstring do
    módulo). Correlacionado com `Processo`. Sem id e sem lotação = falso."""
    partes = []
    if id_usuario is not None:
        partes.append(Processo.id_usuario == id_usuario)
        partes.append(Processo.id_usuario_responsavel == id_usuario)
    # SI-76/SI-96 — corresponsável ou em cópia (pessoa ou lotação) é vínculo.
    if id_usuario is not None or ids_unidade:
        partes.append(_acompanha_sql(id_usuario=id_usuario, ids_unidade=ids_unidade, papel=None))
    if ids_unidade:
        partes.append(Processo.id_unidade_proprietaria.in_(ids_unidade))
        partes.append(Processo.id_local_atual.in_(ids_unidade))
        partes.append(
            exists().where(
                Encaminhamento.id_processo == Processo.id,
                Encaminhamento.tenant_id == Processo.tenant_id,
                Encaminhamento.id_unidade_destino.in_(ids_unidade),
                Encaminhamento.excluido.is_(False),
                # Recebido conta; a caminho também (o destino precisa ver para
                # receber). Cancelado/recusado sem ter sido recebido não conta.
                or_(Encaminhamento.recebido.is_(True), Encaminhamento.cancelado.is_(False)),
            )
        )
    return or_(*partes) if partes else false()


def filtro_visivel(niveis: list[str]):
    """O ÚNICO predicado SQL de sigilo para listagens. Substitui o antigo
    `Processo.nivel_sigilo.in_(niveis)`, que não sabe do restrito por vínculo
    (`tests/test_guarda_sigilo_restrito.py` reprova quem voltar a usá-lo).

    `niveis` é a lista de `niveis_acesso_usuario` (um `AlcanceSigilo`). Lista
    simples funciona, só não enxerga restrito alheio. Para super-usuário o
    caller não filtra (recebe None), como antes.
    """
    por_grau = Processo.nivel_sigilo.in_(list(niveis))
    if NIVEL_RESTRITO in niveis or not isinstance(niveis, AlcanceSigilo):
        return por_grau
    return or_(
        por_grau,
        and_(
            Processo.nivel_sigilo == NIVEL_RESTRITO,
            vinculo_sql(id_usuario=niveis.id_usuario, ids_unidade=niveis.ids_unidade),
        ),
    )


async def tem_vinculo(
    db: AsyncSession, *, tenant_id: int, processo_id: int, id_usuario: int
) -> bool:
    """Versão de um id só de `vinculo_sql` (mesmo predicado, não uma cópia)."""
    lotacoes = await ids_lotacao(db, tenant_id=tenant_id, id_usuario=id_usuario)
    achou = (
        await db.execute(
            select(Processo.id).where(
                Processo.id == processo_id,
                Processo.tenant_id == tenant_id,
                vinculo_sql(id_usuario=id_usuario, ids_unidade=lotacoes),
            )
        )
    ).first()
    return achou is not None


async def registrar_acesso(
    db: AsyncSession,
    *,
    tenant_id: int,
    id_usuario: int,
    processo_id: int,
    acao: str,
    nivel_sigilo: str | None = None,
    payload: dict | None = None,
) -> bool:
    """Grava na auditoria que o usuário VIU conteúdo de um processo restrito ou
    acima (SI-64, decisão 6) e comita. Abaixo disso não grava nada (devolve
    False): registrar todo acesso a processo ostensivo só faria barulho.

    Chamar DEPOIS de autorizar — o que se registra é o acesso concedido.
    `nivel_sigilo` evita uma consulta quando o caller já o tem.
    """
    if nivel_sigilo is None:
        nivel_sigilo = (
            await db.execute(
                select(Processo.nivel_sigilo).where(
                    Processo.id == processo_id, Processo.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
    if nivel_sigilo is None or NIVEL_RANK.get(nivel_sigilo, 0) < RANK_REGISTRA_ACESSO:
        return False
    from .audit import log as audit_log  # lazy: evita ciclo de import

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=id_usuario,
        acao=acao,
        entidade="processo",
        id_entidade=processo_id,
        payload={"nivel_sigilo": nivel_sigilo, **(payload or {})},
    )
    await db.commit()
    return True


async def assert_acesso_processo(
    db: AsyncSession,
    *,
    tenant_id: int,
    processo_id: int | None,
    usuario,
) -> None:
    """Guard reaproveitável de acesso a um processo.

    Duas regras, as duas com `SigiloAcessoError` (→ 404, que não confirma a
    existência). `processo_id=None` = nada a checar.

    1. **Rascunho é de quem o criou** (SI-16, decisão de produto de
       2026-11-05). Vale também para super-usuário: não é grau de acesso, é
       autoria — como o rascunho de um e-mail. Fica aqui, e não em cada rota,
       porque este guard já está em todo caminho que serve conteúdo ligado a
       processo (anexo, assinatura, marcador, IA, lote): uma regra por rota
       esqueceria uma, como o download de anexo esqueceu o sigilo.
    2. **Sigilo:** super-usuário passa; senão a credencial do usuário precisa
       alcançar o nível do processo — ou, se ele for restrito, o usuário
       precisa ter vínculo com ele (SI-64).
    """
    if processo_id is None:
        return
    from .permissoes import load_permissions  # lazy: evita ciclo de import

    row = (
        await db.execute(
            select(Processo.nivel_sigilo, Processo.situacao, Processo.id_usuario).where(
                Processo.id == processo_id,
                Processo.tenant_id == tenant_id,
            )
        )
    ).first()
    if row is None:
        return
    if row.situacao == "rascunho" and row.id_usuario != usuario.id:
        raise SigiloAcessoError("Processo não encontrado")

    perms = await load_permissions(db, usuario.id, tenant_id=tenant_id)
    if perms.is_super_usuario:
        return
    credencial = getattr(usuario, "nivel_acesso_sigilo", CREDENCIAL_DEFAULT)
    if row.nivel_sigilo in niveis_permitidos(credencial):
        return
    if row.nivel_sigilo == NIVEL_RESTRITO and await tem_vinculo(
        db, tenant_id=tenant_id, processo_id=processo_id, id_usuario=usuario.id
    ):
        return
    raise SigiloAcessoError("Processo não encontrado")


async def niveis_acesso_usuario(
    db: AsyncSession, usuario, *, tenant_id: int
) -> list[str] | None:
    """Níveis que o usuário alcança numa LISTAGEM. `None` = super-usuário (tudo).

    Irmã de `assert_acesso_processo`, para o caso de muitos processos: aquela
    decide um id, esta devolve o filtro para `list_processos(niveis_permitidos=)`.
    Super-usuário é o de `load_permissions` (`nível.valor == 0` no grupo), não
    um atributo do `Usuario` — o modelo não tem `is_super`, e um
    `getattr(usuario, "is_super", False)` responderia `False` para todo mundo.

    Mora aqui, e não no router de processos, porque há dois consumidores que
    NÃO podem divergir: `GET /processos` e o assistente global (IA-2). Se o
    assistente decidisse sigilo por conta própria, a primeira mudança na regra
    abriria uma diferença entre o que a tela mostra e o que o bot conta.
    """
    from .permissoes import load_permissions  # lazy: evita ciclo de import

    perms = await load_permissions(db, usuario.id, tenant_id=tenant_id)
    if perms.is_super_usuario:
        return None
    return AlcanceSigilo(
        niveis_permitidos(getattr(usuario, "nivel_acesso_sigilo", CREDENCIAL_DEFAULT)),
        id_usuario=usuario.id,
        ids_unidade=await ids_lotacao(db, tenant_id=tenant_id, id_usuario=usuario.id),
    )


def resolver_nivel_criacao(nivel_sigilo: str, publico: bool) -> str:
    """Resolve o nível na ABERTURA a partir das duas entradas possíveis.

    `nivel_sigilo` tem precedência quando != 'ostensivo' (cliente novo);
    senão deriva do booleano legado `publico`. Só ostensivo/interno/restrito
    são aceitos na abertura — sigilo legal exige TCI (endpoint de
    classificação). O mínimo do assunto é conferido por `aplicar_minimo`.
    """
    nivel = nivel_sigilo if nivel_sigilo != NIVEL_DEFAULT else (
        "ostensivo" if publico else "interno"
    )
    if not is_nivel_valido(nivel):
        raise SigiloError(f"Nível de sigilo inválido: {nivel!r}")
    if exige_tci(nivel):
        raise SigiloError(
            "Na abertura use público, interno ou restrito. "
            "Sigilo legal (reservado/secreto/ultrassecreto) exige classificação com TCI."
        )
    return nivel


async def nivel_minimo_do_assunto(
    db: AsyncSession, *, tenant_id: int, id_assunto: int
) -> str | None:
    """O mínimo de sigilo que vale para o assunto: o do próprio assunto; se
    ele não tiver, o do tipo de processo (SI-64, decisão 3). None = sem mínimo."""
    from ..models import Assunto, TipoProcesso

    row = (
        await db.execute(
            select(Assunto.nivel_sigilo_minimo, TipoProcesso.nivel_sigilo_minimo)
            .select_from(Assunto)
            .join(TipoProcesso, TipoProcesso.id == Assunto.id_tipo_processo, isouter=True)
            .where(Assunto.id == id_assunto, Assunto.tenant_id == tenant_id)
        )
    ).first()
    if row is None:
        return None
    return row[0] or row[1]


async def aplicar_minimo(
    db: AsyncSession,
    *,
    tenant_id: int,
    id_assunto: int,
    nivel: str,
    elevar: bool = False,
) -> str:
    """Confere o nível pedido contra o mínimo do assunto (SI-64, decisão 4).

    Abaixo do mínimo: `SigiloError` (o servidor escolheu errado e a tela já
    mostrava o mínimo), ou, com `elevar=True`, sobe até o mínimo — é o caso do
    portal do cidadão, que não escolhe nível nenhum. Acima: vale o pedido.
    """
    minimo = await nivel_minimo_do_assunto(db, tenant_id=tenant_id, id_assunto=id_assunto)
    if minimo is None or NIVEL_RANK[nivel] >= NIVEL_RANK[minimo]:
        return nivel
    if elevar:
        return minimo
    raise SigiloError(
        f"Este assunto exige no mínimo o nível {NIVEL_LABEL[minimo]}."
    )


def hipotese_legal_para(nivel: str, hipotese: str | None) -> str | None:
    """Hipótese legal gravada em `sigilo_fundamento_legal`: só para restrito
    (os graus legais usam o TCI; ostensivo/interno não têm)."""
    if nivel != NIVEL_RESTRITO:
        return None
    return (hipotese or "").strip() or HIPOTESE_LEGAL_PADRAO


def _add_anos(d: date, anos: int) -> date:
    """d + N anos, com fallback de 29/fev → 28/fev em ano não-bissexto."""
    try:
        return d.replace(year=d.year + anos)
    except ValueError:
        return d.replace(year=d.year + anos, day=28)


async def classificar_processo(
    db: AsyncSession,
    *,
    tenant_id: int,
    processo_id: int,
    nivel: str,
    usuario_id: int,
    credencial_usuario: str,
    is_super: bool,
    fundamento_legal: str | None = None,
    autoridade: str | None = None,
    prazo_anos: int | None = None,
) -> Processo:
    """Reclassifica o sigilo de um processo, gravando o TCI quando aplicável.

    Regras:
    - O usuário precisa alcançar TANTO o nível atual quanto o alvo (não se
      classifica acima da própria credencial; não se mexe no que não se vê).
    - Graus de sigilo legal exigem fundamento + autoridade; prazo default =
      máximo legal, limitado ao máximo legal.
    - ostensivo/interno limpam os campos de TCI.
    `processo.publico` é coluna gerada (= nivel == 'ostensivo'); não é setada
    aqui — o banco a deriva.
    """
    if not is_nivel_valido(nivel):
        raise SigiloError(f"Nível de sigilo inválido: {nivel!r}")
    if not pode_classificar_em(credencial_usuario, nivel, is_super=is_super):
        raise SigiloError(
            "Sem credencial para classificar nesse nível de sigilo."
        )

    processo = (
        await db.execute(
            tenant_filter(
                select(Processo).where(
                    Processo.id == processo_id,
                    Processo.excluido.is_(False),
                ),
                Processo,
                tenant_id,
            )
        )
    ).scalar_one_or_none()
    if processo is None:
        raise SigiloError("Processo não encontrado.")
    # Não se reclassifica o que não se pode sequer ver. Restrito se vê também
    # por vínculo (SI-64).
    if not pode_acessar(credencial_usuario, processo.nivel_sigilo, is_super=is_super) and not (
        processo.nivel_sigilo == NIVEL_RESTRITO
        and await tem_vinculo(
            db, tenant_id=tenant_id, processo_id=processo.id, id_usuario=usuario_id
        )
    ):
        raise SigiloError("Sem credencial para acessar o sigilo atual do processo.")
    # O mínimo do assunto vale também depois da abertura (SI-64, decisão 4).
    await aplicar_minimo(db, tenant_id=tenant_id, id_assunto=processo.id_assunto, nivel=nivel)

    nivel_anterior = processo.nivel_sigilo
    now = datetime.now()

    if exige_tci(nivel):
        fundamento_legal = (fundamento_legal or "").strip()
        autoridade = (autoridade or "").strip()
        if not fundamento_legal:
            raise SigiloError("Fundamento legal é obrigatório para sigilo legal.")
        if not autoridade:
            raise SigiloError("Autoridade classificadora é obrigatória.")
        max_anos = PRAZO_MAX_ANOS[nivel]
        if prazo_anos is None:
            prazo_anos = max_anos
        if prazo_anos < 1 or (max_anos is not None and prazo_anos > max_anos):
            raise SigiloError(
                f"Prazo para {NIVEL_LABEL[nivel]} deve ser de 1 a {max_anos} anos."
            )
        processo.sigilo_fundamento_legal = fundamento_legal
        processo.sigilo_autoridade = autoridade
        processo.sigilo_prazo_anos = prazo_anos
        processo.sigilo_data_classificacao = now
        processo.sigilo_data_desclassificacao = _add_anos(now.date(), prazo_anos)
        processo.sigilo_classificado_por = usuario_id
    else:
        # ostensivo / interno / restrito — sem TCI. Limpa metadados de
        # classificação; restrito guarda só a hipótese legal (SI-64).
        processo.sigilo_fundamento_legal = hipotese_legal_para(nivel, fundamento_legal)
        processo.sigilo_autoridade = None
        processo.sigilo_prazo_anos = None
        processo.sigilo_data_desclassificacao = None
        # Mantém quem mexeu + quando, pra trilha (interno também é decisão).
        processo.sigilo_data_classificacao = now
        processo.sigilo_classificado_por = usuario_id

    processo.nivel_sigilo = nivel

    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.classificado_sigilo",
        entidade="processo",
        id_entidade=processo.id,
        payload={
            "nivel_anterior": nivel_anterior,
            "nivel_novo": nivel,
            "fundamento_legal": processo.sigilo_fundamento_legal,
            "autoridade": processo.sigilo_autoridade,
            "prazo_anos": processo.sigilo_prazo_anos,
        },
    )

    await db.commit()
    await db.refresh(processo)
    return processo
