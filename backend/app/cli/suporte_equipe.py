"""Equipe de suporte do Atendimento (migration 0167): quem atende os chamados.

    docker exec aprimora-py-backend python -m app.cli.suporte_equipe listar
    docker exec aprimora-py-backend python -m app.cli.suporte_equipe adicionar <email> [<email> ...]
    docker exec aprimora-py-backend python -m app.cli.suporte_equipe remover <email>

`--tenant <slug>` muda o município (padrão: `DEFAULT_TENANT_SLUG`, `sobral`).

**Por que CLI e não tela.** A equipe vê todos os chamados e baixa o pacote com
nota interna e dado do município. Se fosse uma rota, qualquer super-usuário do
município (hoje, todo grupo) poderia se pôr na equipe. O runtime municipal
(`aprimora_app`) só tem SELECT em `suporte_equipe`; quem escreve é esta CLI,
pelo papel administrativo (`AdminSessionLocal`).
"""
from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy import delete, func, select

from ..config import get_settings
from ..database_admin import AdminSessionLocal, descartar_engine_admin
from ..models import SuporteEquipe, Tenant, Usuario
from ..utils.relogio import agora_utc


async def _tenant_id(slug: str) -> int | None:
    async with AdminSessionLocal() as db:
        return (await db.execute(select(Tenant.id).where(Tenant.slug == slug))).scalar_one_or_none()


async def _usuario(db, tenant_id: int, email: str) -> Usuario | None:
    return (
        await db.execute(
            select(Usuario).where(
                Usuario.tenant_id == tenant_id,
                func.lower(Usuario.email) == email.strip().lower(),
                Usuario.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()


async def listar(tenant_id: int) -> int:
    async with AdminSessionLocal(tenant_id) as db:
        rows = (
            await db.execute(
                select(Usuario.email, Usuario.nome, SuporteEquipe.adicionado_em)
                .join(Usuario, Usuario.id == SuporteEquipe.id_usuario)
                .where(SuporteEquipe.tenant_id == tenant_id)
                .order_by(Usuario.email)
            )
        ).all()
    if not rows:
        print("Equipe de suporte vazia.")
    for email, nome, quando in rows:
        print(f"{email}\t{nome}\tdesde {quando:%d/%m/%Y}")
    return 0


async def adicionar(tenant_id: int, emails: list[str]) -> int:
    erros = 0
    async with AdminSessionLocal(tenant_id) as db:
        for email in emails:
            u = await _usuario(db, tenant_id, email)
            if u is None:
                print(f"[ERRO] {email}: não há usuário ativo com esse e-mail neste município")
                erros += 1
                continue
            ja = (
                await db.execute(
                    select(SuporteEquipe.id).where(
                        SuporteEquipe.tenant_id == tenant_id, SuporteEquipe.id_usuario == u.id
                    )
                )
            ).first()
            if ja:
                print(f"{email}: já está na equipe")
                continue
            db.add(SuporteEquipe(tenant_id=tenant_id, id_usuario=u.id, adicionado_em=agora_utc()))
            print(f"{email}: adicionado")
        await db.commit()
    return 1 if erros else 0


async def remover(tenant_id: int, email: str) -> int:
    async with AdminSessionLocal(tenant_id) as db:
        u = await _usuario(db, tenant_id, email)
        if u is None:
            print(f"[ERRO] {email}: não há usuário ativo com esse e-mail neste município")
            return 1
        r = await db.execute(
            delete(SuporteEquipe).where(
                SuporteEquipe.tenant_id == tenant_id, SuporteEquipe.id_usuario == u.id
            )
        )
        await db.commit()
    print(f"{email}: removido" if r.rowcount else f"{email}: não estava na equipe")
    return 0


async def _main(argv: list[str]) -> int:
    p = argparse.ArgumentParser(prog="python -m app.cli.suporte_equipe")
    p.add_argument("--tenant", default=get_settings().default_tenant_slug)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("listar")
    a = sub.add_parser("adicionar")
    a.add_argument("emails", nargs="+")
    r = sub.add_parser("remover")
    r.add_argument("email")
    args = p.parse_args(argv)
    try:
        tenant_id = await _tenant_id(args.tenant)
        if tenant_id is None:
            print(f"[ERRO] município '{args.tenant}' não existe")
            return 1
        if args.cmd == "listar":
            return await listar(tenant_id)
        if args.cmd == "adicionar":
            return await adicionar(tenant_id, args.emails)
        return await remover(tenant_id, args.email)
    finally:
        await descartar_engine_admin()


if __name__ == "__main__":
    sys.exit(asyncio.run(_main(sys.argv[1:])))
