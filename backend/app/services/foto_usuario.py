"""Foto de perfil do usuário (SI-93).

O navegador recorta e reduz a foto (256 px, WebP) antes de enviar; aqui só se
confere o que chega e se grava. A conferência é pelo CONTEÚDO (assinatura do
arquivo), não pela extensão nem pelo `Content-Type`, que o cliente escolhe à
vontade. Mesmo limite das imagens do editor (5 MB).

O nome gravado é gerado (uuid4 hex + extensão) e é o que vai na coluna
`utils.usuario.foto_arquivo`. Isolamento de tenant vem do caminho
(`tenant_fotos_usuario_dir`), resolvido sempre a partir do tenant autenticado
da request; quem serve a foto confere também o `tenant_id` do usuário.
"""
from __future__ import annotations

import re
from pathlib import Path
from uuid import uuid4

from ..config import tenant_fotos_usuario_dir

MAX_FOTO_MB = 5
_NOME_RE = re.compile(r"^[a-f0-9]{32}\.(png|jpg|webp)$")
_MEDIA = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}


class FotoUsuarioError(Exception):
    pass


def tipo_da_imagem(conteudo: bytes) -> str | None:
    """Extensão pela assinatura do arquivo: png, jpg ou webp; senão None."""
    if conteudo.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if conteudo.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if len(conteudo) >= 12 and conteudo[:4] == b"RIFF" and conteudo[8:12] == b"WEBP":
        return "webp"
    return None


def salvar_foto(conteudo: bytes, *, tenant_slug: str) -> str:
    """Valida e grava; devolve o nome do arquivo gerado."""
    if not conteudo:
        raise FotoUsuarioError("Arquivo vazio")
    if len(conteudo) > MAX_FOTO_MB * 1024 * 1024:
        raise FotoUsuarioError(f"A imagem passa de {MAX_FOTO_MB} MB")
    ext = tipo_da_imagem(conteudo)
    if ext is None:
        raise FotoUsuarioError("Use uma imagem JPG, PNG ou WebP")
    nome = f"{uuid4().hex}.{ext}"
    (tenant_fotos_usuario_dir(tenant_slug) / nome).write_bytes(conteudo)
    return nome


def caminho_da_foto(tenant_slug: str, nome: str | None) -> tuple[Path, str] | None:
    """Arquivo + media type, ou None se o nome for inválido ou o arquivo sumiu.
    O regex é a defesa contra path traversal: só o formato que `salvar_foto` gera."""
    if not nome or not _NOME_RE.match(nome):
        return None
    caminho = tenant_fotos_usuario_dir(tenant_slug) / nome
    if not caminho.is_file():
        return None
    return caminho, _MEDIA[nome.rsplit(".", 1)[1]]


def apagar_foto(tenant_slug: str, nome: str | None) -> None:
    """Apaga o arquivo antigo; nome inválido ou arquivo ausente não é erro."""
    achado = caminho_da_foto(tenant_slug, nome)
    if achado:
        achado[0].unlink(missing_ok=True)


def url_da_foto(usuario_id: int, nome: str | None) -> str | None:
    """URL para o `<img>`. O começo do nome vai na query: foto nova, URL nova,
    e o navegador não mostra a antiga do cache."""
    if not nome:
        return None
    return f"/api/v2/usuarios/{usuario_id}/foto?v={nome[:8]}"
