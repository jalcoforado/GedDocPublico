"""Tela "Usuários e acessos" — perfis, níveis por área e pessoas.

Camada de tradução sobre o RBAC legado; o vocabulário está em
`acessos_catalogo.py`. As regras de quem pode o quê vêm do SI-94
(`papeis.py`) e valem igual aqui:

- só SU (o "Administrador" da tela) cria, edita, exclui ou aponta perfil para
  nível 0, e só SU põe ou tira alguém de perfil de nível 0;
- ninguém altera os próprios perfis, nem SU;

e esta tela acrescenta uma:

- **a prefeitura nunca fica sem Administrador.** Desligar o "Administrador" de
  um perfil, ou excluí-lo, é recusado (409) se ninguém mais ativo continuar
  SU. Pelos outros caminhos isso já não acontece: quem tira alguém de nível 0
  é SU e continua SU, e ninguém mexe nos próprios perfis.

Nada aqui comita: o router controla a transação, e a auditoria vai junto.
"""
from __future__ import annotations

import re
from datetime import datetime

from fastapi import HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..models import (
    Grupo,
    GrupoTransacao,
    Nivel,
    Sistema,
    TokenConta,
    Transacao,
    UnidadeTrabalho,
    Usuario,
    UsuarioGrupo,
)
from ..utils.relogio import agora_utc
from .acessos_catalogo import (
    AREA_DA_TRANSACAO,
    AREA_POR_CHAVE,
    AREAS,
    FLAGS_DO_NIVEL,
    NOME_MODULO,
    ROTULO_NIVEL,
    Area,
    aplicar_dependencias,
    nivel_da_area,
    normalizar_nivel,
)
from .audit import log as audit_log
from .foto_usuario import url_da_foto
from .modulos import slugs_contratados
from .papeis import MSG_PROPRIOS_GRUPOS, exigir_super_usuario, valor_do_nivel

COR_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
MSG_ULTIMO_ADMIN = (
    "Não é possível: a prefeitura ficaria sem nenhum Administrador ativo."
)


# ----------------------------------------------------------------------
# Último acesso
# ----------------------------------------------------------------------


async def registrar_acesso(db: AsyncSession, user: Usuario) -> None:
    """Marca o login. Chamado por todo caminho que emite sessão; comita
    porque o login não tem outra escrita depois dele."""
    user.ultimo_acesso_em = agora_utc()
    await db.commit()


# ----------------------------------------------------------------------
# Leitura de perfis
# ----------------------------------------------------------------------


async def _niveis_valor(db: AsyncSession) -> dict[int, int]:
    return dict((await db.execute(select(Nivel.id, Nivel.valor))).all())


async def id_do_nivel(db: AsyncSession, valor: int) -> int:
    nid = (
        await db.execute(
            select(Nivel.id)
            .where(Nivel.valor == valor, Nivel.excluido.is_(False))
            .order_by(Nivel.id)
            .limit(1)
        )
    ).scalar_one_or_none()
    if nid is None:  # banco sem a 0167 nem o seed — erro de implantação
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Nível {valor} não cadastrado em utils.nivel.",
        )
    return nid


async def id_do_sistema(db: AsyncSession) -> int:
    sid = (
        await db.execute(
            select(Sistema.id)
            .where(Sistema.app == get_settings().app_name, Sistema.excluido.is_(False))
            .order_by(Sistema.id)
            .limit(1)
        )
    ).scalar_one_or_none()
    if sid is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Sistema do app não cadastrado em utils.sistema.",
        )
    return sid


async def _flags_por_grupo(
    db: AsyncSession, grupo_ids: list[int], tenant_id: int
) -> dict[int, dict[str, tuple[bool, bool, bool]]]:
    rows = (
        await db.execute(
            select(
                GrupoTransacao.id_grupo,
                Transacao.codigo,
                GrupoTransacao.inserir,
                GrupoTransacao.atualizar,
                GrupoTransacao.excluir,
            )
            .join(Transacao, Transacao.id == GrupoTransacao.id_transacao)
            .where(
                GrupoTransacao.id_grupo.in_(grupo_ids),
                GrupoTransacao.tenant_id == tenant_id,
                GrupoTransacao.excluido.is_(False),
            )
        )
    ).all()
    out: dict[int, dict[str, tuple[bool, bool, bool]]] = {g: {} for g in grupo_ids}
    for gid, codigo, ins, atu, exc in rows:
        out[gid][codigo] = (bool(ins), bool(atu), bool(exc))
    return out


def niveis_do_perfil(flags: dict[str, tuple[bool, bool, bool]]) -> dict[str, str]:
    """{chave da área: nível} de todas as áreas do catálogo."""
    return {a.chave: nivel_da_area(a, flags) for a in AREAS}


def areas_visiveis(modulos: set[str]) -> list[Area]:
    return [a for a in AREAS if a.modulo in modulos]


def resumo(*, administrador: bool, niveis: dict[str, str], modulos: set[str]) -> str:
    """Frase que a tela mostra no perfil e na pessoa. Só fala dos módulos
    contratados — o que a prefeitura não tem não é "não vê"."""
    if administrador:
        return (
            "Administrador: vê e faz tudo nos módulos contratados, "
            "inclusive gerir pessoas e acessos."
        )
    por = {"total": [], "operar": [], "consultar": [], "poder": [], "personalizado": []}
    sem_modulo = []
    for modulo in NOME_MODULO:
        if modulo not in modulos:
            continue
        algum = False
        for a in AREAS:
            if a.modulo != modulo:
                continue
            nivel = niveis.get(a.chave, "sem_acesso")
            if nivel == "sem_acesso":
                continue
            algum = True
            if a.tipo == "poder" and nivel != "personalizado":
                por["poder"].append(a.nome[0].lower() + a.nome[1:])
            else:
                por[nivel].append(a.nome)
        if not algum and modulo != "comum":
            sem_modulo.append(NOME_MODULO[modulo])
    partes = []
    if por["total"]:
        partes.append("tudo em " + ", ".join(por["total"]))
    if por["operar"]:
        partes.append("opera " + ", ".join(por["operar"]))
    if por["consultar"]:
        partes.append("consulta " + ", ".join(por["consultar"]))
    if por["poder"]:
        partes.append("pode " + ", ".join(por["poder"]))
    if por["personalizado"]:
        partes.append("acesso personalizado em " + ", ".join(por["personalizado"]))
    frase = "; ".join(partes)
    frase = (frase[0].upper() + frase[1:]) if frase else "Não vê nenhuma área"
    if sem_modulo:
        frase += ". Não vê " + _lista(sem_modulo)
    return frase + "."


def _lista(itens: list[str]) -> str:
    return itens[0] if len(itens) == 1 else ", ".join(itens[:-1]) + " nem " + itens[-1]


async def listar_perfis(db: AsyncSession, tenant_id: int) -> list[dict]:
    grupos = list(
        (
            await db.execute(
                select(Grupo)
                .where(Grupo.tenant_id == tenant_id, Grupo.excluido.is_(False))
                .order_by(Grupo.grupo)
            )
        ).scalars().all()
    )
    if not grupos:
        return []
    valores = await _niveis_valor(db)
    flags = await _flags_por_grupo(db, [g.id for g in grupos], tenant_id)
    modulos = await slugs_contratados(db, tenant_id)
    contagem = dict(
        (
            await db.execute(
                select(UsuarioGrupo.id_grupo, func.count(func.distinct(UsuarioGrupo.id_usuario)))
                .join(Usuario, Usuario.id == UsuarioGrupo.id_usuario)
                .where(
                    UsuarioGrupo.tenant_id == tenant_id,
                    UsuarioGrupo.excluido.is_(False),
                    Usuario.excluido.is_(False),
                )
                .group_by(UsuarioGrupo.id_grupo)
            )
        ).all()
    )
    saida = []
    for g in grupos:
        admin = valores.get(g.id_nivel) == 0
        niveis = {} if admin else niveis_do_perfil(flags[g.id])
        saida.append(
            {
                "id": g.id,
                "nome": g.grupo,
                "descricao": g.descricao,
                "cor": g.cor,
                "administrador": admin,
                "pessoas": int(contagem.get(g.id, 0)),
                "acessos": niveis,
                "resumo": resumo(administrador=admin, niveis=niveis, modulos=modulos),
            }
        )
    return saida


async def carregar_perfil(db: AsyncSession, perfil_id: int, tenant_id: int) -> Grupo:
    g = (
        await db.execute(
            select(Grupo).where(
                Grupo.id == perfil_id,
                Grupo.tenant_id == tenant_id,
                Grupo.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if g is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Perfil não encontrado")
    return g


async def perfil_out(db: AsyncSession, perfil_id: int, tenant_id: int) -> dict:
    for p in await listar_perfis(db, tenant_id):
        if p["id"] == perfil_id:
            return p
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Perfil não encontrado")


# ----------------------------------------------------------------------
# Escrita de perfis
# ----------------------------------------------------------------------


def _foto_transacoes(rows: list[GrupoTransacao]) -> list[dict]:
    return sorted(
        (
            {
                "id_transacao": gt.id_transacao,
                "inserir": gt.inserir,
                "atualizar": gt.atualizar,
                "excluir": gt.excluir,
            }
            for gt in rows
            if not gt.excluido
        ),
        key=lambda d: d["id_transacao"],
    )


async def gravar_transacoes_do_grupo(
    db: AsyncSession,
    *,
    grupo_id: int,
    tenant_id: int,
    pedidas: dict[int, tuple[bool, bool, bool]],
    manter: set[int] | None = None,
    ator_id: int,
    request: Request | None,
    via: str,
) -> bool:
    """Grava o CONJUNTO de transações do grupo. Não comita; devolve se mudou.

    SI-94: atualiza no lugar (a unique `uk_grupo_transacao` é por
    grupo+transação), marca `excluido` no que saiu e audita antes/depois.
    `manter` são ids que o chamador não está decidindo (área personalizada,
    transação fora da tela): ficam exatamente como estão.
    """
    manter = manter or set()
    existentes = {
        gt.id_transacao: gt
        for gt in (
            await db.execute(
                select(GrupoTransacao).where(
                    GrupoTransacao.id_grupo == grupo_id,
                    GrupoTransacao.tenant_id == tenant_id,
                )
            )
        ).scalars().all()
    }
    antes = _foto_transacoes(list(existentes.values()))
    for id_transacao, gt in existentes.items():
        if id_transacao not in pedidas and id_transacao not in manter:
            gt.excluido = True
    for id_transacao, (ins, atu, exc) in pedidas.items():
        gt = existentes.get(id_transacao)
        if gt is None:
            gt = GrupoTransacao(id_grupo=grupo_id, id_transacao=id_transacao, tenant_id=tenant_id)
            db.add(gt)
            existentes[id_transacao] = gt
        gt.inserir, gt.atualizar, gt.excluir = ins, atu, exc
        gt.excluido = False
    depois = _foto_transacoes(list(existentes.values()))
    if depois == antes:
        return False
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=ator_id,
        acao="grupo.permissoes_alteradas",
        entidade="grupo",
        id_entidade=grupo_id,
        payload={"antes": antes, "depois": depois, "via": via},
        request=request,
    )
    return True


async def _ids_de_transacao(db: AsyncSession) -> dict[str, int]:
    return dict(
        (
            await db.execute(
                select(Transacao.codigo, Transacao.id).where(Transacao.excluido.is_(False))
            )
        ).all()
    )


async def gravar_niveis(
    db: AsyncSession,
    *,
    grupo: Grupo,
    niveis: dict[str, str],
    tenant_id: int,
    ator_id: int,
    request: Request | None,
) -> bool:
    """Níveis por área → linhas de `grupo_transacao`.

    Área ausente de `niveis` vira `sem_acesso`, salvo se estiver num módulo
    não contratado (a tela nem a mostra — fica como está) ou for
    `personalizado` (idem). Dependências entram como Consultar.
    """
    modulos = await slugs_contratados(db, tenant_id)
    desconhecidas = sorted(set(niveis) - AREA_POR_CHAVE.keys())
    if desconhecidas:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Área desconhecida: {', '.join(desconhecidas)}.",
        )
    atuais = niveis_do_perfil((await _flags_por_grupo(db, [grupo.id], tenant_id))[grupo.id])
    pedidos: dict[str, str] = {}
    for a in AREAS:
        if a.modulo not in modulos:
            pedidos[a.chave] = "personalizado"  # fora da tela: não mexe
            continue
        n = normalizar_nivel(a, niveis.get(a.chave, "sem_acesso"))
        if n == "personalizado" and atuais[a.chave] != "personalizado":
            # "personalizado" só faz sentido para manter o que já é.
            n = atuais[a.chave]
        pedidos[a.chave] = n
    efetivos, _ = aplicar_dependencias(pedidos)

    ids = await _ids_de_transacao(db)
    linhas: dict[int, tuple[bool, bool, bool]] = {}
    manter: set[int] = set()
    for a in AREAS:
        nivel = efetivos[a.chave]
        for codigo in a.transacoes:
            tid = ids.get(codigo)
            if tid is None:
                continue
            if nivel == "personalizado":
                manter.add(tid)
            elif FLAGS_DO_NIVEL[nivel] is not None:
                linhas[tid] = FLAGS_DO_NIVEL[nivel]  # type: ignore[assignment]
    # Transação que não tem área (órfã do legado) nunca é tocada pela tela.
    manter |= {tid for codigo, tid in ids.items() if codigo not in AREA_DA_TRANSACAO}
    return await gravar_transacoes_do_grupo(
        db,
        grupo_id=grupo.id,
        tenant_id=tenant_id,
        pedidas=linhas,
        manter=manter,
        ator_id=ator_id,
        request=request,
        via="acessos",
    )


async def _administradores_ativos(
    db: AsyncSession, tenant_id: int, *, exceto_grupo: int | None = None
) -> int:
    """Pessoas ativas que o `load_permissions` trata como SU: vínculo ativo e
    GLOBAL (sem lotação) com grupo de nível 0."""
    stmt = (
        select(func.count(func.distinct(UsuarioGrupo.id_usuario)))
        .join(Grupo, Grupo.id == UsuarioGrupo.id_grupo)
        .join(Nivel, Nivel.id == Grupo.id_nivel)
        .join(Usuario, Usuario.id == UsuarioGrupo.id_usuario)
        .where(
            UsuarioGrupo.tenant_id == tenant_id,
            UsuarioGrupo.excluido.is_(False),
            UsuarioGrupo.ativo.is_(True),
            UsuarioGrupo.id_unidade_trabalho.is_(None),
            Grupo.excluido.is_(False),
            Nivel.valor == 0,
            Usuario.ativo.is_(True),
            Usuario.excluido.is_(False),
        )
    )
    if exceto_grupo is not None:
        stmt = stmt.where(Grupo.id != exceto_grupo)
    return int((await db.execute(stmt)).scalar_one())


async def _exigir_que_reste_administrador(db: AsyncSession, tenant_id: int, grupo_id: int) -> None:
    if await _administradores_ativos(db, tenant_id, exceto_grupo=grupo_id) == 0:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=MSG_ULTIMO_ADMIN)


async def _nome_livre(db: AsyncSession, tenant_id: int, nome: str, exceto: int | None) -> None:
    stmt = select(Grupo.id).where(
        Grupo.tenant_id == tenant_id,
        Grupo.excluido.is_(False),
        func.lower(func.trim(Grupo.grupo)) == nome.strip().lower(),
    )
    if exceto is not None:
        stmt = stmt.where(Grupo.id != exceto)
    if (await db.execute(stmt.limit(1))).first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Já existe um perfil com esse nome."
        )


def _validar_cor(cor: str | None) -> None:
    if cor is not None and not COR_HEX.match(cor):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Cor inválida: use o formato #RRGGBB.",
        )


def _foto_perfil(g: Grupo, administrador: bool) -> dict:
    return {
        "grupo": g.grupo,
        "descricao": g.descricao,
        "cor": g.cor,
        "administrador": administrador,
    }


async def criar_perfil(
    db: AsyncSession,
    *,
    nome: str,
    descricao: str | None,
    cor: str | None,
    administrador: bool,
    acessos: dict[str, str],
    tenant_id: int,
    ator_id: int,
    request: Request | None,
) -> Grupo:
    _validar_cor(cor)
    await _nome_livre(db, tenant_id, nome, None)
    if administrador:
        await exigir_super_usuario(db, ator_id, tenant_id=tenant_id)
    g = Grupo(
        tenant_id=tenant_id,
        grupo=nome.strip(),
        descricao=descricao,
        cor=cor,
        id_nivel=await id_do_nivel(db, 0 if administrador else 1),
        id_sistema=await id_do_sistema(db),
        excluido=False,
    )
    db.add(g)
    await db.flush()
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=ator_id,
        acao="grupo.criado",
        entidade="grupo",
        id_entidade=g.id,
        payload={"antes": None, "depois": _foto_perfil(g, administrador), "via": "acessos"},
        request=request,
    )
    if not administrador:
        await gravar_niveis(
            db, grupo=g, niveis=acessos, tenant_id=tenant_id, ator_id=ator_id, request=request
        )
    return g


async def alterar_perfil(
    db: AsyncSession,
    *,
    grupo: Grupo,
    dados: dict,
    tenant_id: int,
    ator_id: int,
    request: Request | None,
) -> None:
    """`dados` traz só o que veio no payload (`exclude_unset`)."""
    era_admin = await valor_do_nivel(db, grupo.id_nivel) == 0
    sera_admin = dados.get("administrador", era_admin)
    if era_admin or sera_admin:
        # SI-94: grupo de nível 0, ou que vai virar, só SU mexe.
        await exigir_super_usuario(db, ator_id, tenant_id=tenant_id)
    if era_admin and not sera_admin:
        await _exigir_que_reste_administrador(db, tenant_id, grupo.id)

    if "cor" in dados:
        _validar_cor(dados["cor"])
    if dados.get("nome") is not None:
        await _nome_livre(db, tenant_id, dados["nome"], grupo.id)

    antes = _foto_perfil(grupo, era_admin)
    if dados.get("nome") is not None:
        grupo.grupo = dados["nome"].strip()
    if "descricao" in dados:
        grupo.descricao = dados["descricao"]
    if "cor" in dados:
        grupo.cor = dados["cor"]
    if sera_admin != era_admin:
        grupo.id_nivel = await id_do_nivel(db, 0 if sera_admin else 1)
    depois = _foto_perfil(grupo, sera_admin)
    if depois != antes:
        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=ator_id,
            acao="grupo.alterado",
            entidade="grupo",
            id_entidade=grupo.id,
            payload={"antes": antes, "depois": depois, "via": "acessos"},
            request=request,
        )
    if not sera_admin and "acessos" in dados:
        await gravar_niveis(
            db,
            grupo=grupo,
            niveis=dados["acessos"] or {},
            tenant_id=tenant_id,
            ator_id=ator_id,
            request=request,
        )


async def excluir_perfil(
    db: AsyncSession,
    *,
    grupo: Grupo,
    mover_para: int | None,
    tenant_id: int,
    ator_id: int,
    request: Request | None,
) -> None:
    """Soft delete. Quem está no perfil vai para `mover_para` (obrigatório se
    houver alguém), para ninguém ficar sem perfil sem que o admin decida."""
    admin = await valor_do_nivel(db, grupo.id_nivel) == 0
    if admin:
        await exigir_super_usuario(db, ator_id, tenant_id=tenant_id)
        await _exigir_que_reste_administrador(db, tenant_id, grupo.id)

    vinculos = list(
        (
            await db.execute(
                select(UsuarioGrupo).where(
                    UsuarioGrupo.id_grupo == grupo.id,
                    UsuarioGrupo.tenant_id == tenant_id,
                    UsuarioGrupo.excluido.is_(False),
                )
            )
        ).scalars().all()
    )
    destino: Grupo | None = None
    if vinculos:
        if mover_para is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Este perfil tem pessoas: escolha para qual perfil elas vão.",
            )
        if mover_para == grupo.id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="O perfil de destino tem de ser outro.",
            )
        destino = await carregar_perfil(db, mover_para, tenant_id)
        if any(v.id_usuario == ator_id for v in vinculos):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=MSG_PROPRIOS_GRUPOS)
        if await valor_do_nivel(db, destino.id_nivel) == 0:
            await exigir_super_usuario(db, ator_id, tenant_id=tenant_id)

    ja_no_destino: set[int] = set()
    if destino is not None:
        ja_no_destino = set(
            (
                await db.execute(
                    select(UsuarioGrupo.id_usuario).where(
                        UsuarioGrupo.id_grupo == destino.id,
                        UsuarioGrupo.tenant_id == tenant_id,
                        UsuarioGrupo.excluido.is_(False),
                    )
                )
            ).scalars().all()
        )
    movidos = []
    for v in vinculos:
        v.excluido = True
        v.id_usuario_auditoria = ator_id
        if destino is not None and v.id_usuario not in ja_no_destino:
            # Mantém a lotação do vínculo: o papel muda, o setor não.
            db.add(
                UsuarioGrupo(
                    id_usuario=v.id_usuario,
                    id_grupo=destino.id,
                    tenant_id=tenant_id,
                    ativo=v.ativo,
                    excluido=False,
                    app=v.app or get_settings().app_name,
                    id_unidade_trabalho=v.id_unidade_trabalho,
                    id_usuario_auditoria=ator_id,
                )
            )
            ja_no_destino.add(v.id_usuario)
            movidos.append(v.id_usuario)
    grupo.excluido = True
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=ator_id,
        acao="grupo.excluido",
        entidade="grupo",
        id_entidade=grupo.id,
        payload={
            "antes": _foto_perfil(grupo, admin),
            "mover_para": destino.id if destino else None,
            "pessoas": sorted({v.id_usuario for v in vinculos}),
            "via": "acessos",
        },
        request=request,
    )


async def previa(
    db: AsyncSession,
    *,
    grupo: Grupo,
    administrador: bool | None,
    acessos: dict[str, str] | None,
    tenant_id: int,
) -> dict:
    """O que muda se o perfil for salvo assim — sem gravar nada."""
    modulos = await slugs_contratados(db, tenant_id)
    era_admin = await valor_do_nivel(db, grupo.id_nivel) == 0
    sera_admin = era_admin if administrador is None else administrador
    antes = niveis_do_perfil((await _flags_por_grupo(db, [grupo.id], tenant_id))[grupo.id])
    if acessos is None:
        depois = dict(antes)
    else:
        depois = {}
        for a in AREAS:
            if a.modulo not in modulos:
                depois[a.chave] = antes[a.chave]
                continue
            n = normalizar_nivel(a, acessos.get(a.chave, "sem_acesso"))
            depois[a.chave] = antes[a.chave] if n == "personalizado" else n
        depois, _ = aplicar_dependencias(depois)
    ordem = {"sem_acesso": 0, "consultar": 1, "operar": 2, "total": 3, "personalizado": 1}
    ganha, perde = [], []
    if era_admin != sera_admin:
        (ganha if sera_admin else perde).append("Administrador")
    if not (era_admin or sera_admin):
        for a in areas_visiveis(modulos):
            x, y = antes[a.chave], depois[a.chave]
            if x == y:
                continue
            # Poder é sim/não: o nome basta. Nas outras, o degrau diz o
            # tamanho da mudança ("Processos: Operar → Consultar").
            texto = a.nome if a.tipo == "poder" else f"{a.nome}: {ROTULO_NIVEL[x]} → {ROTULO_NIVEL[y]}"
            (ganha if ordem[y] > ordem[x] else perde).append(texto)
    pessoas = int(
        (
            await db.execute(
                select(func.count(func.distinct(UsuarioGrupo.id_usuario))).where(
                    UsuarioGrupo.id_grupo == grupo.id,
                    UsuarioGrupo.tenant_id == tenant_id,
                    UsuarioGrupo.excluido.is_(False),
                )
            )
        ).scalar_one()
    )
    return {
        "ganha": ganha,
        "perde": perde,
        "pessoas": pessoas,
        "resumo": resumo(administrador=sera_admin, niveis=depois, modulos=modulos),
    }


# ----------------------------------------------------------------------
# Pessoas
# ----------------------------------------------------------------------


async def listar_pessoas(db: AsyncSession, tenant_id: int) -> list[dict]:
    usuarios = list(
        (
            await db.execute(
                select(Usuario, UnidadeTrabalho.unidade_trabalho)
                .outerjoin(UnidadeTrabalho, UnidadeTrabalho.id == Usuario.id_unidade_trabalho)
                .where(Usuario.tenant_id == tenant_id, Usuario.excluido.is_(False))
                .order_by(Usuario.nome)
            )
        ).all()
    )
    vinculos = (
        await db.execute(
            select(UsuarioGrupo.id_usuario, UsuarioGrupo.id_grupo, Nivel.valor)
            .join(Grupo, Grupo.id == UsuarioGrupo.id_grupo)
            .join(Nivel, Nivel.id == Grupo.id_nivel)
            .where(
                UsuarioGrupo.tenant_id == tenant_id,
                UsuarioGrupo.excluido.is_(False),
                Grupo.excluido.is_(False),
            )
        )
    ).all()
    perfis: dict[int, set[int]] = {}
    admins: set[int] = set()
    for uid, gid, valor in vinculos:
        perfis.setdefault(uid, set()).add(gid)
        if valor == 0:
            admins.add(uid)

    # Convite: vale o mais recente emitido. Expirado = não aceito e o último
    # link passou da validade (`conta_tokens.VALIDADE`, 7 dias).
    pendentes = [u.id for u, _ in usuarios if u.email_verificado_em is None]
    ultimo_convite: dict[int, datetime] = {}
    if pendentes:
        ultimo_convite = dict(
            (
                await db.execute(
                    select(TokenConta.id_usuario, func.max(TokenConta.expira_em))
                    .where(
                        TokenConta.tenant_id == tenant_id,
                        TokenConta.finalidade == "convite",
                        TokenConta.id_usuario.in_(pendentes),
                    )
                    .group_by(TokenConta.id_usuario)
                )
            ).all()
        )
    agora = agora_utc()

    saida = []
    for u, lotacao in usuarios:
        if not u.ativo:
            situacao = "inativo"
        elif u.email_verificado_em is None:
            expira = ultimo_convite.get(u.id)
            situacao = "convite_expirado" if expira is not None and expira <= agora else "convite_pendente"
        else:
            situacao = "ativo"
        saida.append(
            {
                "id": u.id,
                "nome": u.nome,
                "email": u.email,
                "cargo": u.cargo,
                "lotacao": lotacao,
                "perfis": sorted(perfis.get(u.id, set())),
                "administrador": u.id in admins,
                "situacao": situacao,
                "ultimo_acesso_em": u.ultimo_acesso_em,
                "foto_url": url_da_foto(u.id, u.foto_arquivo),
            }
        )
    return saida
