"""Documentos obrigatórios do assunto — SI-65.

O cadastro do assunto diz quais tipos de anexo ele exige
(`protocolos.assunto_tipo_processo_tipo_anexo`, `obrigatorio=True`). Até o
SI-65 nada conferia isso: quem cadastrava achava que estava garantido.

Decisão de produto (2026-12-14): **avisar, não bloquear.** A abertura não tem
campo de anexo — o processo nasce (ou o rascunho é salvo) e os documentos são
anexados depois, na tela do processo. Bloquear a abertura impediria de abrir
qualquer processo do assunto; o Balcão e o portal do cidadão também não
classificam o anexo. Então o que existe aqui é uma **conta**, não uma barreira:
quais tipos exigidos ainda não têm anexo daquele tipo no processo. O detalhe do
processo a devolve, e a tela mostra o aviso enquanto ela não zerar.

Casamento da regra: a tabela legada guarda a regra **ou** do assunto **ou** do
tipo de processo inteiro — nunca as duas (`CHECK chk_ou_exclusivo`). Um processo
é cobrado pelas regras do seu assunto somadas às do tipo de processo dele.
"""
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Anexo, AnexoProcesso, AssuntoTipoProcessoTipoAnexo, TipoAnexo
from ..schemas.processo import DocumentoObrigatorioPendente


async def tipos_obrigatorios(
    db: AsyncSession,
    *,
    id_assunto: int | None,
    id_tipo_processo: int | None,
    tenant_id: int,
) -> list[tuple[int, str | None]]:
    """Tipos de anexo exigidos, `(id, nome)`, em ordem de nome: os do assunto
    mais os do tipo de processo, sem repetir.

    Ignora regra excluída e tipo de anexo excluído — tipo apagado do cadastro
    não pode continuar sendo cobrado de quem abre o processo.
    """
    alvos = []
    if id_assunto is not None:
        alvos.append(AssuntoTipoProcessoTipoAnexo.id_assunto == id_assunto)
    if id_tipo_processo is not None:
        alvos.append(AssuntoTipoProcessoTipoAnexo.id_tipo_processo == id_tipo_processo)
    if not alvos:
        return []
    stmt = (
        select(TipoAnexo.id, TipoAnexo.tipo_anexo)
        .join(
            AssuntoTipoProcessoTipoAnexo,
            AssuntoTipoProcessoTipoAnexo.id_tipo_anexo == TipoAnexo.id,
        )
        .where(
            AssuntoTipoProcessoTipoAnexo.tenant_id == tenant_id,
            or_(*alvos),
            AssuntoTipoProcessoTipoAnexo.obrigatorio.is_(True),
            AssuntoTipoProcessoTipoAnexo.excluido.is_not(True),
            TipoAnexo.tenant_id == tenant_id,
            TipoAnexo.excluido.is_not(True),
        )
        .distinct()
        .order_by(TipoAnexo.tipo_anexo, TipoAnexo.id)
    )
    return [(i, nome) for i, nome in (await db.execute(stmt)).all()]


async def pendentes_do_processo(
    db: AsyncSession,
    *,
    processo_id: int,
    id_assunto: int | None,
    id_tipo_processo: int | None,
    tenant_id: int,
) -> list[DocumentoObrigatorioPendente]:
    """Tipos exigidos pelo assunto que o processo ainda não tem anexados.

    Conta o anexo que a tela do processo mostra: vínculo ativo, não excluído,
    não desentranhado, e o próprio anexo ativo. Anexo desentranhado deixou de
    instruir o processo, então volta a faltar.
    """
    exigidos = await tipos_obrigatorios(
        db, id_assunto=id_assunto, id_tipo_processo=id_tipo_processo, tenant_id=tenant_id
    )
    if not exigidos:
        return []
    presentes = set(
        (
            await db.execute(
                select(Anexo.id_tipo_anexo)
                .join(AnexoProcesso, AnexoProcesso.id_anexo == Anexo.id)
                .where(
                    AnexoProcesso.id_processo == processo_id,
                    AnexoProcesso.tenant_id == tenant_id,
                    AnexoProcesso.excluido.is_(False),
                    AnexoProcesso.desentranhado_em.is_(None),
                    and_(Anexo.excluido.is_(False), Anexo.ativo.is_(True)),
                    Anexo.id_tipo_anexo.in_([i for i, _ in exigidos]),
                )
            )
        ).scalars()
    )
    return [
        DocumentoObrigatorioPendente(id_tipo_anexo=i, tipo_anexo=nome)
        for i, nome in exigidos
        if i not in presentes
    ]
