"""Schemas de Template de Documento e Minuta.

`*Update` são whitelist: `tenant_id`/`id`/`status`/`excluido`/timestamps nunca
aceitos do cliente. `MinutaUpdate.versao` é usado para lock otimista (o cliente
envia a versão que estava editando; divergência → 409 no serviço).
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

MinutaOrigem = Literal["interno", "google"]
MinutaStatus = Literal["rascunho", "finalizada", "cancelada"]
# SI-62: "despacho" = rascunho de despacho avulso (só o autor vê; conclui com
# senha em `POST /minutas/{id}/concluir-despacho`).
MinutaFinalidade = Literal["documento", "despacho"]


# ============================ Template de documento =========================
class TemplateDocumentoCreate(BaseModel):
    nome: str = Field(min_length=1, max_length=150)
    descricao: str | None = Field(default=None, max_length=300)
    id_especie_documental: int | None = None
    id_unidade_trabalho: int | None = None
    corpo_html: str = Field(min_length=1)
    ativo: bool = True
    # SI-53 — marcar desmarca o padrão anterior da prefeitura.
    padrao: bool = False
    # SI-87 — só o dono vê e usa. Falso (de todos) exige `minuta_template.inserir`.
    so_para_mim: bool = False


class TemplateDocumentoUpdate(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=150)
    descricao: str | None = Field(default=None, max_length=300)
    id_especie_documental: int | None = None
    id_unidade_trabalho: int | None = None
    corpo_html: str | None = Field(default=None, min_length=1)
    ativo: bool | None = None
    padrao: bool | None = None
    so_para_mim: bool | None = None


class TemplateDocumentoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nome: str
    descricao: str | None
    id_especie_documental: int | None
    id_unidade_trabalho: int | None
    corpo_html: str
    placeholders_utilizados: list | None
    ativo: bool
    padrao: bool
    so_para_mim: bool = False
    id_usuario_criacao: int | None
    criado_em: datetime
    atualizado_em: datetime | None
    # SI-87 — calculados para quem pede: o padrão que ESTA pessoa escolheu, e
    # se ela é a dona (pode editar o "só para mim").
    meu_padrao: bool = False
    eh_meu: bool = False


class PlaceholderInfo(BaseModel):
    chave: str
    descricao: str


# ==================================== Minuta ================================
class MinutaCreate(BaseModel):
    titulo: str = Field(min_length=1, max_length=255)
    origem: MinutaOrigem = "interno"
    id_template_origem: int | None = None
    # corpo_html só para origem="interno" sem template (documento em branco). Quando
    # um template é informado, o corpo é gerado pela resolução de placeholders.
    corpo_html: str | None = None
    # F10 — alimenta {{destinatario.nome}} ANTES de resolver o template (mail-merge
    # é no instante da criação, não há como preencher depois e re-resolver).
    destinatario: str | None = Field(default=None, max_length=300)
    finalidade: MinutaFinalidade = "documento"
    # SI-72 — redigir a VERSÃO NOVA de um anexo do processo: ao finalizar, o PDF
    # entra como versão seguinte dele. Sem template nem corpo, e com o anterior
    # também redigido, o rascunho já nasce com o texto do anterior.
    id_anexo_substitui: int | None = None
    motivo_versao: str | None = Field(default=None, max_length=1000)


class MinutaUpdate(BaseModel):
    titulo: str | None = Field(default=None, min_length=1, max_length=255)
    corpo_html: str | None = None
    destinatario: str | None = Field(default=None, max_length=300)
    # Lock otimista: versão que o cliente carregou. Se divergir da atual → 409.
    versao: int | None = None


class MinutaAplicarModelo(BaseModel):
    """SI-67 — trocar o modelo de um rascunho já aberto no editor.

    `id_template` nulo = documento em branco. O texto atual é SUBSTITUÍDO (a
    tela avisa antes); a versão anterior continua no histórico da minuta.
    """

    id_template: int | None = None
    # Alimenta {{destinatario.nome}} na resolução e fica gravado na minuta: a
    # pessoa pode ter mudado o destinatário na tela sem salvar.
    destinatario: str | None = Field(default=None, max_length=300)
    # Lock otimista, como no salvar.
    versao: int | None = None


class MinutaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    id_processo: int
    id_template_origem: int | None
    titulo: str
    destinatario: str | None
    origem: MinutaOrigem
    finalidade: MinutaFinalidade
    status: MinutaStatus
    versao: int
    corpo_html: str | None
    google_doc_id: str | None
    google_doc_url: str | None
    id_anexo_final: int | None
    id_usuario_criacao: int
    id_usuario_finalizacao: int | None
    finalizada_em: datetime | None
    criado_em: datetime
    atualizado_em: datetime | None
    id_anexo_substitui: int | None = None
    motivo_versao: str | None = None


class MinutaListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    id_processo: int
    titulo: str
    origem: MinutaOrigem
    finalidade: MinutaFinalidade
    status: MinutaStatus
    versao: int
    id_anexo_final: int | None
    id_usuario_criacao: int
    criado_em: datetime
    atualizado_em: datetime | None
    id_anexo_substitui: int | None = None


class DespachoConcluidoOut(BaseModel):
    """Resposta de `POST /minutas/{id}/concluir-despacho` (SI-62)."""
    id: int
    id_movimentacao: int | None
    id_anexo: int | None


class MinutaHistoricoItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    versao: int
    corpo_html: str
    id_usuario: int
    criado_em: datetime


class MinutaHistoricoListResponse(BaseModel):
    versoes: list[MinutaHistoricoItem]
