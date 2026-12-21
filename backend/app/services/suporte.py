"""Atendimento — chamados de suporte do servidor para a equipe Aprimora.

Versão enxuta do "Atendimento" do IAnalisys (migration 0167): um município só,
sem laudo de IA, sem cópias, sem prazos automáticos, sem editar mensagem.

QUEM VÊ O QUÊ (regra única, `pode_ver`):
  · Equipe (`aprimora_py.suporte_equipe`, mantida pela CLI
    `app.cli.suporte_equipe`) — todos os chamados do município.
  · Demais — só os chamados que abriram.
  Quem não vê recebe **404**, não 403: 403 confirmaria que o chamado existe.
  A equipe NÃO é `require_permission`: com todo grupo super-usuário, o SU
  passaria pelo gate e todo mundo seria equipe.

ABRIR: qualquer servidor autenticado. Pedir ajuda não depende de permissão
nem de módulo contratado.

NOTA INTERNA (`interna=True`): só a equipe escreve e só a equipe lê — nem o
texto nem os anexos dela saem para o servidor. Não muda status nem a vez.

STATUS: aberto → em_atendimento → resolvido.
  · Equipe responde chamado `aberto` → `em_atendimento` (e assume, se ninguém).
  · Servidor responde chamado `resolvido` → volta a `em_atendimento`.
  · A equipe muda o status à mão; não há prazo automático.
  · Toda mudança vira linha de evento na conversa.

EXCLUIR: só a equipe, e é soft-delete (`excluido=True`), para chamado de
teste ou duplicado — não é a forma de encerrar um atendimento.

ANEXOS: storage do tenant (`services/storage.py`), `e_doc` = `suporte-<uuid>.<ext>`.
O tipo vem da extensão permitida, não do que o navegador declarou, e o
download é sempre `attachment` + `nosniff`.

AVISOS (só no sino): resposta da equipe → quem abriu; chamado novo ou
mensagem do servidor → cada pessoa da equipe.

Travado por `tests/test_suporte_chamados.py`.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime
from typing import Any

from fastapi import HTTPException, Request, UploadFile, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import SuporteAnexo, SuporteChamado, SuporteEquipe, SuporteMensagem, Usuario
from ..schemas.common import Paginated
from ..schemas.suporte import (
    SuporteAcoes,
    SuporteAnexoOut,
    SuporteChamadoDetalhe,
    SuporteChamadoLinha,
    SuporteContextoOut,
    SuporteMensagemOut,
)
from ..utils.relogio import agora_utc
from . import audit, notificacoes
from .storage import obter_storage

log = logging.getLogger(__name__)

TIPOS: dict[str, str] = {
    "duvida": "Dúvida",
    "erro": "Erro / tela não funciona",
    "acesso": "Acesso e usuários",
    "melhoria": "Sugestão de melhoria",
}
STATUS: dict[str, str] = {
    "aberto": "Aberto",
    "em_atendimento": "Em atendimento",
    "resolvido": "Resolvido",
}
ESCOPOS = ("meus", "fila", "comigo", "todos")

# Extensão → tipo servido. O tipo NÃO vem do navegador (seria falsificável).
EXT_PERMITIDAS: dict[str, str] = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
    "pdf": "application/pdf",
    "txt": "text/plain",
    "csv": "text/csv",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
MAX_ANEXO_BYTES = 10 * 1024 * 1024
MAX_ANEXOS_POR_ENVIO = 5
MAX_CORPO = 10_000
# Chaves do contexto técnico que a tela pode mandar — o resto é descartado.
CONTEXTO_CHAVES = ("url", "rota", "titulo", "build", "navegador", "tela", "modulo")


def link(chamado_id: int) -> str:
    return f"/suporte/{chamado_id}"


def _404() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Chamado não encontrado")


# ── regras puras ─────────────────────────────────────────────────────────────

def pode_ver(*, equipe: bool, eh_solicitante: bool) -> bool:
    return equipe or eh_solicitante


def acoes(*, equipe: bool, status_atual: str, sou_responsavel: bool = False) -> SuporteAcoes:
    return SuporteAcoes(
        responder=True,
        mudar_status=equipe,
        assumir=equipe and status_atual != "resolvido" and not sou_responsavel,
        excluir=equipe,
        nota_interna=equipe,
        pacote_claude=equipe,
    )


def proximo_status(*, atual: str, lado: str, interna: bool) -> str:
    """Status depois de uma mensagem. Nota interna não mexe em nada."""
    if interna:
        return atual
    if lado == "equipe" and atual == "aberto":
        return "em_atendimento"
    if lado == "usuario" and atual == "resolvido":
        return "em_atendimento"
    return atual


def texto_evento(*, de: str, para: str, lado: str) -> str:
    if lado == "usuario" and de == "resolvido":
        return "Chamado reaberto pelo servidor"
    return f"Status: {STATUS.get(de, de)} → {STATUS.get(para, para)}"


def rota_interna(bruto: str | None) -> str | None:
    """Só caminho interno ("/m/..."): a tela vira link no detalhe do chamado,
    e o valor vem do navegador — `javascript:` ou `//outro.site` não passam."""
    r = (bruto or "").strip()[:255]
    if not r.startswith("/") or r.startswith("//") or "\\" in r:
        return None
    return r


def limpar_contexto(bruto: Any) -> dict[str, str] | None:
    if not isinstance(bruto, dict):
        return None
    limpo = {k: str(bruto[k])[:300] for k in CONTEXTO_CHAVES if bruto.get(k)}
    return limpo or None


def validar_campos(*, assunto: str, descricao: str, tipo: str) -> tuple[str, str]:
    assunto = (assunto or "").strip()
    descricao = (descricao or "").strip()
    if not assunto:
        raise HTTPException(422, "Informe o assunto")
    if len(assunto) > 160:
        raise HTTPException(422, "Assunto com mais de 160 caracteres")
    if not descricao:
        raise HTTPException(422, "Descreva o que aconteceu")
    if len(descricao) > MAX_CORPO:
        raise HTTPException(422, f"Descrição com mais de {MAX_CORPO} caracteres")
    if tipo not in TIPOS:
        raise HTTPException(422, "Tipo de chamado inválido")
    return assunto, descricao


def extensao_permitida(nome: str | None) -> str:
    nome = (nome or "").strip()
    if not nome or "." not in nome:
        raise HTTPException(422, "Arquivo sem nome ou sem extensão")
    ext = nome.rsplit(".", 1)[1].lower()
    if ext not in EXT_PERMITIDAS:
        raise HTTPException(
            422, f"Tipo de arquivo não aceito (.{ext}). Use imagem, PDF, TXT, CSV ou XLSX."
        )
    return ext


# ── leitura ──────────────────────────────────────────────────────────────────

async def eh_equipe(db: AsyncSession, tenant_id: int, usuario_id: int) -> bool:
    return (
        await db.execute(
            select(SuporteEquipe.id).where(
                SuporteEquipe.tenant_id == tenant_id, SuporteEquipe.id_usuario == usuario_id
            )
        )
    ).first() is not None


async def _ids_equipe(db: AsyncSession, tenant_id: int) -> list[int]:
    return list(
        (
            await db.execute(
                select(SuporteEquipe.id_usuario).where(SuporteEquipe.tenant_id == tenant_id)
            )
        ).scalars()
    )


async def _nomes(db: AsyncSession, tenant_id: int, ids: set[int]) -> dict[int, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = await db.execute(
        select(Usuario.id, Usuario.nome).where(Usuario.tenant_id == tenant_id, Usuario.id.in_(ids))
    )
    return {r.id: r.nome for r in rows}


async def _chamado(db: AsyncSession, tenant_id: int, chamado_id: int) -> SuporteChamado:
    c = (
        await db.execute(
            select(SuporteChamado).where(
                SuporteChamado.id == chamado_id,
                SuporteChamado.tenant_id == tenant_id,
                SuporteChamado.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if c is None:
        raise _404()
    return c


async def _chamado_visivel(
    db: AsyncSession, tenant_id: int, usuario: Usuario, chamado_id: int
) -> tuple[SuporteChamado, bool]:
    """Autoriza antes de revelar: inexistente e alheio dão o mesmo 404."""
    equipe = await eh_equipe(db, tenant_id, usuario.id)
    c = await _chamado(db, tenant_id, chamado_id)
    if not pode_ver(equipe=equipe, eh_solicitante=c.id_usuario_solicitante == usuario.id):
        raise _404()
    return c, equipe


def _sua_vez(c: SuporteChamado, *, equipe: bool, uid: int) -> bool:
    if c.status == "resolvido":
        return False
    if equipe and c.id_usuario_solicitante != uid:
        return c.ultima_msg_lado == "usuario"
    return c.ultima_msg_lado == "equipe"


def _linha(c: SuporteChamado, nomes: dict[int, str], *, equipe: bool, uid: int) -> dict[str, Any]:
    return {
        "id": c.id,
        "assunto": c.assunto,
        "tipo": c.tipo,
        "status": c.status,
        "solicitante_nome": nomes.get(c.id_usuario_solicitante),
        "responsavel_nome": nomes.get(c.id_usuario_responsavel or 0),
        "tela_rotulo": c.tela_rotulo,
        "ultima_msg_em": c.ultima_msg_em,
        "ultima_msg_lado": c.ultima_msg_lado,
        "criado_em": c.criado_em,
        "sua_vez": _sua_vez(c, equipe=equipe, uid=uid),
    }


async def contexto(db: AsyncSession, tenant_id: int, usuario: Usuario) -> SuporteContextoOut:
    equipe = await eh_equipe(db, tenant_id, usuario.id)
    base = select(func.count(SuporteChamado.id)).where(
        SuporteChamado.tenant_id == tenant_id,
        SuporteChamado.excluido.is_(False),
        SuporteChamado.status != "resolvido",
    )
    if equipe:
        stmt = base.where(SuporteChamado.ultima_msg_lado == "usuario")
    else:
        stmt = base.where(
            SuporteChamado.id_usuario_solicitante == usuario.id,
            SuporteChamado.ultima_msg_lado == "equipe",
        )
    return SuporteContextoOut(equipe=equipe, badge=int((await db.execute(stmt)).scalar_one()))


async def listar(
    db: AsyncSession,
    tenant_id: int,
    usuario: Usuario,
    *,
    escopo: str,
    status_filtro: str | None,
    q: str | None,
    page: int,
    page_size: int,
) -> Paginated[SuporteChamadoLinha]:
    equipe = await eh_equipe(db, tenant_id, usuario.id)
    if escopo not in ESCOPOS:
        raise HTTPException(422, "Escopo inválido")
    if not equipe:
        escopo = "meus"  # fila/comigo/todos são da equipe; para os demais, os seus
    stmt = select(SuporteChamado).where(
        SuporteChamado.tenant_id == tenant_id, SuporteChamado.excluido.is_(False)
    )
    if escopo == "meus":
        stmt = stmt.where(SuporteChamado.id_usuario_solicitante == usuario.id)
    elif escopo == "fila":
        stmt = stmt.where(SuporteChamado.status != "resolvido")
    elif escopo == "comigo":
        stmt = stmt.where(SuporteChamado.id_usuario_responsavel == usuario.id)
    if status_filtro:
        if status_filtro not in STATUS:
            raise HTTPException(422, "Status inválido")
        stmt = stmt.where(SuporteChamado.status == status_filtro)
    if q and q.strip():
        termo = f"%{q.strip()}%"
        filtros = [SuporteChamado.assunto.ilike(termo), SuporteChamado.tela_rotulo.ilike(termo)]
        if q.strip().lstrip("#").isdigit():
            filtros.append(SuporteChamado.id == int(q.strip().lstrip("#")))
        stmt = stmt.where(or_(*filtros))

    total = int((await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one())
    rows = list(
        (
            await db.execute(
                stmt.order_by(SuporteChamado.ultima_msg_em.desc(), SuporteChamado.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).scalars()
    )
    nomes = await _nomes(
        db,
        tenant_id,
        {r.id_usuario_solicitante for r in rows} | {r.id_usuario_responsavel or 0 for r in rows},
    )
    return Paginated[SuporteChamadoLinha](
        items=[
            SuporteChamadoLinha(**_linha(r, nomes, equipe=equipe, uid=usuario.id)) for r in rows
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


async def detalhe(
    db: AsyncSession, tenant_id: int, usuario: Usuario, chamado_id: int
) -> SuporteChamadoDetalhe:
    c, equipe = await _chamado_visivel(db, tenant_id, usuario, chamado_id)
    msgs_stmt = select(SuporteMensagem).where(
        SuporteMensagem.tenant_id == tenant_id, SuporteMensagem.id_chamado == c.id
    )
    if not equipe:
        msgs_stmt = msgs_stmt.where(SuporteMensagem.interna.is_(False))
    mensagens = list(
        (await db.execute(msgs_stmt.order_by(SuporteMensagem.criado_em, SuporteMensagem.id))).scalars()
    )
    visiveis = {m.id for m in mensagens}
    anexos = [
        a
        for a in (
            await db.execute(
                select(SuporteAnexo)
                .where(SuporteAnexo.tenant_id == tenant_id, SuporteAnexo.id_chamado == c.id)
                .order_by(SuporteAnexo.id)
            )
        ).scalars()
        if a.id_mensagem is None or a.id_mensagem in visiveis
    ]
    por_msg: dict[int, list[SuporteAnexoOut]] = {}
    for a in anexos:
        por_msg.setdefault(a.id_mensagem or 0, []).append(
            SuporteAnexoOut(id=a.id, nome=a.nome_original, mime=a.mime, bytes=a.bytes)
        )
    nomes = await _nomes(
        db,
        tenant_id,
        {c.id_usuario_solicitante, c.id_usuario_responsavel or 0}
        | {m.id_usuario_autor or 0 for m in mensagens},
    )
    return SuporteChamadoDetalhe(
        **_linha(c, nomes, equipe=equipe, uid=usuario.id),
        tela_rota=c.tela_rota,
        contexto=c.contexto_json if equipe else None,
        resolvido_em=c.resolvido_em,
        equipe=equipe,
        acoes=acoes(
            equipe=equipe,
            status_atual=c.status,
            sou_responsavel=c.id_usuario_responsavel == usuario.id,
        ),
        mensagens=[
            SuporteMensagemOut(
                id=m.id,
                lado=m.lado,
                tipo=m.tipo,
                corpo=m.corpo,
                interna=m.interna,
                autor_nome=nomes.get(m.id_usuario_autor or 0),
                minha=m.id_usuario_autor == usuario.id,
                criado_em=m.criado_em,
                anexos=por_msg.get(m.id, []),
            )
            for m in mensagens
        ],
    )


# ── escrita ──────────────────────────────────────────────────────────────────

async def _ler_arquivos(arquivos: list[UploadFile]) -> list[tuple[str, str, bytes]]:
    """Valida TUDO antes de gravar qualquer coisa: (nome, ext, bytes)."""
    arquivos = [a for a in arquivos if a is not None and (a.filename or "").strip()]
    if len(arquivos) > MAX_ANEXOS_POR_ENVIO:
        raise HTTPException(422, f"No máximo {MAX_ANEXOS_POR_ENVIO} arquivos por envio")
    lidos = []
    for a in arquivos:
        ext = extensao_permitida(a.filename)
        conteudo = await a.read(MAX_ANEXO_BYTES + 1)
        if len(conteudo) > MAX_ANEXO_BYTES:
            raise HTTPException(422, f"'{a.filename}' passa de 10 MB")
        if not conteudo:
            raise HTTPException(422, f"'{a.filename}' está vazio")
        lidos.append((a.filename.strip()[-200:], ext, conteudo))
    return lidos


async def _gravar_anexos(
    db: AsyncSession,
    lidos: list[tuple[str, str, bytes]],
    *,
    tenant_id: int,
    tenant_slug: str,
    chamado_id: int,
    mensagem_id: int,
    usuario_id: int,
    agora: datetime,
) -> list[str]:
    gravados: list[str] = []
    storage = obter_storage()
    for nome, ext, conteudo in lidos:
        e_doc = f"suporte-{uuid.uuid4().hex}.{ext}"
        await storage.put(tenant_slug, e_doc, conteudo)
        gravados.append(e_doc)
        db.add(
            SuporteAnexo(
                tenant_id=tenant_id,
                id_chamado=chamado_id,
                id_mensagem=mensagem_id,
                nome_original=nome,
                e_doc=e_doc,
                mime=EXT_PERMITIDAS[ext],
                bytes=len(conteudo),
                id_usuario=usuario_id,
                criado_em=agora,
            )
        )
    return gravados


async def _desfazer_arquivos(tenant_slug: str, gravados: list[str]) -> None:
    storage = obter_storage()
    for e_doc in gravados:
        try:
            await storage.delete(tenant_slug, e_doc)
        except Exception:  # noqa: BLE001 — limpeza de melhor esforço
            log.warning("suporte: não apagou %s após falha", e_doc)


def _evento(c: SuporteChamado, *, tenant_id: int, uid: int, lado: str, texto: str, agora: datetime):
    return SuporteMensagem(
        tenant_id=tenant_id,
        id_chamado=c.id,
        id_usuario_autor=uid,
        lado=lado,
        tipo="evento",
        corpo=texto,
        interna=False,
        criado_em=agora,
    )


async def _avisar(
    db: AsyncSession, *, tenant_id: int, ids: list[int], tipo: str, titulo: str,
    mensagem: str, chamado_id: int,
) -> None:
    """Aviso no sino, depois do commit. `notificacoes.enviar` comita sozinho;
    falha de aviso não desfaz o chamado."""
    ids = sorted(set(ids))
    if not ids:
        return
    try:
        await notificacoes.enviar(
            db,
            tenant_id=tenant_id,
            destinatarios=[notificacoes.Destinatario(id_usuario=i) for i in ids],
            canais=("in_app",),
            tipo=tipo,
            titulo=titulo,
            mensagem=mensagem[:500],
            link_url=f"/suporte/{chamado_id}",
            payload={"id_chamado": chamado_id},
        )
    except Exception:  # noqa: BLE001 — notificação é cortesia
        await db.rollback()
        log.exception("suporte: falha ao avisar sobre o chamado %s", chamado_id)


def _resumo(texto: str, n: int = 160) -> str:
    t = " ".join((texto or "").split())
    return t if len(t) <= n else t[: n - 1] + "…"


async def criar(
    db: AsyncSession,
    *,
    tenant_id: int,
    tenant_slug: str,
    usuario: Usuario,
    assunto: str,
    descricao: str,
    tipo: str,
    tela_rotulo: str | None,
    tela_rota: str | None,
    contexto_bruto: dict[str, Any] | None,
    arquivos: list[UploadFile],
    request: Request | None = None,
) -> SuporteChamadoDetalhe:
    assunto, descricao = validar_campos(assunto=assunto, descricao=descricao, tipo=tipo)
    lidos = await _ler_arquivos(arquivos)
    agora = agora_utc()
    c = SuporteChamado(
        tenant_id=tenant_id,
        id_usuario_solicitante=usuario.id,
        assunto=assunto,
        tipo=tipo,
        status="aberto",
        tela_rotulo=(tela_rotulo or "").strip()[:160] or None,
        tela_rota=rota_interna(tela_rota),
        contexto_json=limpar_contexto(contexto_bruto),
        ultima_msg_em=agora,
        ultima_msg_lado="usuario",
        criado_em=agora,
        atualizado_em=agora,
        excluido=False,
    )
    db.add(c)
    await db.flush()
    m = SuporteMensagem(
        tenant_id=tenant_id, id_chamado=c.id, id_usuario_autor=usuario.id, lado="usuario",
        tipo="mensagem", corpo=descricao, interna=False, criado_em=agora,
    )
    db.add(m)
    await db.flush()
    gravados: list[str] = []
    try:
        gravados = await _gravar_anexos(
            db, lidos, tenant_id=tenant_id, tenant_slug=tenant_slug, chamado_id=c.id,
            mensagem_id=m.id, usuario_id=usuario.id, agora=agora,
        )
        await audit.log(
            db, tenant_id=tenant_id, id_usuario=usuario.id, acao="suporte_chamado.aberto",
            entidade="suporte_chamado", id_entidade=c.id,
            payload={"tipo": tipo, "anexos": len(lidos)}, request=request,
        )
        await db.commit()
    except Exception:
        await db.rollback()
        await _desfazer_arquivos(tenant_slug, gravados)
        raise
    chamado_id = c.id
    equipe = [i for i in await _ids_equipe(db, tenant_id) if i != usuario.id]
    await _avisar(
        db, tenant_id=tenant_id, ids=equipe, tipo="suporte_fila",
        titulo=f"Chamado novo #{chamado_id}", mensagem=f"{usuario.nome}: {assunto}",
        chamado_id=chamado_id,
    )
    return await detalhe(db, tenant_id, usuario, chamado_id)


async def responder(
    db: AsyncSession,
    *,
    tenant_id: int,
    tenant_slug: str,
    usuario: Usuario,
    chamado_id: int,
    corpo: str,
    interna: bool,
    arquivos: list[UploadFile],
) -> SuporteChamadoDetalhe:
    c, equipe = await _chamado_visivel(db, tenant_id, usuario, chamado_id)
    if interna and not equipe:
        raise HTTPException(403, "Só a equipe escreve nota interna")
    corpo = (corpo or "").strip()
    lidos = await _ler_arquivos(arquivos)
    if not corpo and not lidos:
        raise HTTPException(422, "Escreva uma mensagem ou anexe um arquivo")
    if len(corpo) > MAX_CORPO:
        raise HTTPException(422, f"Mensagem com mais de {MAX_CORPO} caracteres")

    # Quem é da equipe e abriu o próprio chamado fala como servidor nele.
    lado = "equipe" if equipe and c.id_usuario_solicitante != usuario.id else "usuario"
    agora = agora_utc()
    # O evento entra ANTES da mensagem: mesmo instante, e a conversa ordena por id.
    novo = proximo_status(atual=c.status, lado=lado, interna=interna)
    if novo != c.status:
        db.add(_evento(c, tenant_id=tenant_id, uid=usuario.id, lado=lado,
                       texto=texto_evento(de=c.status, para=novo, lado=lado), agora=agora))
        await db.flush()
        c.status = novo
        c.resolvido_em = None
    m = SuporteMensagem(
        tenant_id=tenant_id, id_chamado=c.id, id_usuario_autor=usuario.id, lado=lado,
        tipo="mensagem", corpo=corpo, interna=interna, criado_em=agora,
    )
    db.add(m)
    await db.flush()
    if lado == "equipe" and not interna and c.id_usuario_responsavel is None:
        c.id_usuario_responsavel = usuario.id
    if not interna:
        c.ultima_msg_em = agora
        c.ultima_msg_lado = lado
    c.atualizado_em = agora

    gravados: list[str] = []
    try:
        gravados = await _gravar_anexos(
            db, lidos, tenant_id=tenant_id, tenant_slug=tenant_slug, chamado_id=c.id,
            mensagem_id=m.id, usuario_id=usuario.id, agora=agora,
        )
        await db.commit()
    except Exception:
        await db.rollback()
        await _desfazer_arquivos(tenant_slug, gravados)
        raise

    if not interna:
        if lado == "equipe":
            await _avisar(
                db, tenant_id=tenant_id, ids=[c.id_usuario_solicitante], tipo="suporte_resposta",
                titulo=f"Resposta no chamado #{chamado_id}",
                mensagem=_resumo(corpo) or "A equipe enviou um arquivo.", chamado_id=chamado_id,
            )
        else:
            ids = [i for i in await _ids_equipe(db, tenant_id) if i != usuario.id]
            await _avisar(
                db, tenant_id=tenant_id, ids=ids, tipo="suporte_fila",
                titulo=f"Mensagem no chamado #{chamado_id}",
                mensagem=f"{usuario.nome}: {_resumo(corpo) or 'enviou um arquivo'}",
                chamado_id=chamado_id,
            )
    return await detalhe(db, tenant_id, usuario, chamado_id)


async def alterar(
    db: AsyncSession,
    *,
    tenant_id: int,
    usuario: Usuario,
    chamado_id: int,
    novo_status: str | None,
    assumir: bool,
    excluir: bool,
    request: Request | None = None,
) -> SuporteChamadoDetalhe | None:
    c, equipe = await _chamado_visivel(db, tenant_id, usuario, chamado_id)
    if not equipe:
        raise HTTPException(403, "Só a equipe de suporte altera o chamado")
    agora = agora_utc()

    if excluir:
        c.excluido = True
        c.atualizado_em = agora
        await audit.log(
            db, tenant_id=tenant_id, id_usuario=usuario.id, acao="suporte_chamado.excluido",
            entidade="suporte_chamado", id_entidade=c.id,
            payload={"assunto": c.assunto, "status": c.status}, request=request,
        )
        await db.commit()
        return None

    if novo_status is not None:
        if novo_status not in STATUS:
            raise HTTPException(422, "Status inválido")
        if novo_status == c.status:
            raise HTTPException(409, f"O chamado já está {STATUS[novo_status].lower()}")
        db.add(_evento(c, tenant_id=tenant_id, uid=usuario.id, lado="equipe",
                       texto=texto_evento(de=c.status, para=novo_status, lado="equipe"),
                       agora=agora))
        await audit.log(
            db, tenant_id=tenant_id, id_usuario=usuario.id, acao="suporte_chamado.status",
            entidade="suporte_chamado", id_entidade=c.id,
            payload={"de": c.status, "para": novo_status}, request=request,
        )
        c.status = novo_status
        c.resolvido_em = agora if novo_status == "resolvido" else None
        if novo_status == "resolvido":
            # A última palavra passa a ser da equipe: o servidor confirma ou reabre.
            c.ultima_msg_em = agora
            c.ultima_msg_lado = "equipe"

    if assumir and c.id_usuario_responsavel != usuario.id:
        db.add(_evento(c, tenant_id=tenant_id, uid=usuario.id, lado="equipe",
                       texto=f"{usuario.nome} assumiu o chamado", agora=agora))
        c.id_usuario_responsavel = usuario.id

    c.atualizado_em = agora
    await db.commit()
    if novo_status == "resolvido":
        await _avisar(
            db, tenant_id=tenant_id, ids=[c.id_usuario_solicitante], tipo="suporte_resposta",
            titulo=f"Chamado #{chamado_id} resolvido",
            mensagem="A equipe marcou como resolvido. Se não resolveu, é só responder.",
            chamado_id=chamado_id,
        )
    return await detalhe(db, tenant_id, usuario, chamado_id)


async def anexo_para_baixar(
    db: AsyncSession, tenant_id: int, usuario: Usuario, anexo_id: int
) -> SuporteAnexo:
    """Mesmo 404 para anexo inexistente, de chamado alheio ou de nota interna."""
    a = (
        await db.execute(
            select(SuporteAnexo).where(
                SuporteAnexo.id == anexo_id, SuporteAnexo.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if a is None:
        raise HTTPException(404, "Arquivo não encontrado")
    try:
        _, equipe = await _chamado_visivel(db, tenant_id, usuario, a.id_chamado)
    except HTTPException:
        raise HTTPException(404, "Arquivo não encontrado") from None
    if a.id_mensagem is not None and not equipe:
        interna = (
            await db.execute(
                select(SuporteMensagem.interna).where(
                    SuporteMensagem.id == a.id_mensagem, SuporteMensagem.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if interna:
            raise HTTPException(404, "Arquivo não encontrado")
    return a
