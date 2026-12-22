"""Quem acompanha o processo: corresponsáveis (SI-76, RF-09, migration 0150),
cópias para unidades e pessoas (SI-96, RF-08, migration 0164) e ofício
circular (SI-97, RF-07, migration 0165)."""
from datetime import datetime

from sqlalchemy import ARRAY, Boolean, DateTime, ForeignKey, Integer, String, false
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base

PAPEL_CORRESPONSAVEL = "corresponsavel"
PAPEL_COPIA = "copia"


class ProcessoCorresponsavel(Base):
    """Pessoa ou unidade que ACOMPANHA o processo, com um papel (estilo
    "compartilhar" do Google):

    - `corresponsavel` (só pessoa): o processo aparece no "Meus" dela;
    - `copia` (pessoa ou unidade): só acompanha; selo "Em cópia" na lista.

    Os dois contam como vínculo do sigilo restrito (SI-64) e nenhum dá poder
    de encaminhar, despachar, arquivar nem nada mais.

    Remover não apaga a linha: `removido_em`/`id_usuario_removeu` guardam o
    histórico de quem tirou. Ativo = `removido_em IS NULL` (índices únicos
    parciais: uma linha ativa por alvo e processo; readicionar ou trocar o
    papel cria outra).
    """

    __tablename__ = "processo_corresponsavel"
    __table_args__ = {"schema": "aprimora_py"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("aprimora_py.tenant.id"), nullable=False
    )
    id_processo: Mapped[int] = mapped_column(
        ForeignKey("protocolos.processo.id"), nullable=False
    )
    # Alvo: UMA pessoa OU UMA unidade (CHECK na 0164).
    id_usuario: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True
    )
    id_unidade: Mapped[int | None] = mapped_column(
        ForeignKey("utils.unidade_trabalho.id"), nullable=True
    )
    papel: Mapped[str] = mapped_column(
        String(20), nullable=False, default=PAPEL_CORRESPONSAVEL,
        server_default=PAPEL_CORRESPONSAVEL,
    )
    id_usuario_adicionou: Mapped[int] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=False
    )
    adicionado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    id_usuario_removeu: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True
    )
    removido_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # SI-97 — ofício circular: a UNIDADE em cópia tem de dar ciência (uma
    # por unidade, por qualquer lotado) e pode responder num processo novo.
    circular: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    ciencia_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    id_usuario_ciencia: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True
    )
    id_processo_resposta: Mapped[int | None] = mapped_column(
        ForeignKey("protocolos.processo.id"), nullable=True
    )


class ListaUnidades(Base):
    """Grupo de unidades salvo por um usuário para reaproveitar no envio
    circular (SI-97). Só o dono vê e mexe. `ids_unidade` não tem FK (array):
    quem usa a lista filtra o que ainda existe no município."""

    __tablename__ = "lista_unidades"
    __table_args__ = {"schema": "aprimora_py"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("aprimora_py.tenant.id"), nullable=False
    )
    id_usuario: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    nome: Mapped[str] = mapped_column(String(80), nullable=False)
    ids_unidade: Mapped[list[int]] = mapped_column(ARRAY(Integer), nullable=False)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
