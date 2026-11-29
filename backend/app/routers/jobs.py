"""Endpoints de jobs assíncronos."""
from __future__ import annotations

import os

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import get_current_user, require_tenant_id, require_tenant_slug
from ..auth.modulos import require_modulo
from ..auth.perms import require_permission
from ..config import get_settings
from ..database import get_db
from ..models import Processo, Usuario
from ..schemas.job import (
    AgendaItem,
    DispararCarimbarAnexosRequest,
    DispararLimpezaRequest,
    DispararProcessoCompletoRequest,
    DispararRelatorioTramitacaoRequest,
    JobOut,
)
from ..services.jobs import (
    criar_job_carimbar_anexos,
    criar_job_limpeza,
    criar_job_processo_completo,
    criar_job_relatorio_tramitacao,
    get_job,
    listar_jobs,
)
from ..services.sigilo import SigiloAcessoError, assert_acesso_processo, niveis_acesso_usuario

settings = get_settings()
router = APIRouter(prefix="/jobs", tags=["jobs"])


async def _exigir_processo_acessivel(
    db: AsyncSession, processo_id: int, tenant_id: int, usuario
) -> None:
    """404 se o processo não existe na prefeitura ou está acima da credencial
    de sigilo de quem pede (SI-72). Antes, disparar o PDF completo ou o
    carimbo de um processo sigiloso não olhava sigilo nenhum."""
    existe = (
        await db.execute(
            select(Processo.id).where(
                Processo.id == processo_id,
                Processo.tenant_id == tenant_id,
                Processo.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if existe is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    try:
        await assert_acesso_processo(
            db, tenant_id=tenant_id, processo_id=processo_id, usuario=usuario
        )
    except SigiloAcessoError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")


async def _job_autorizado(db: AsyncSession, job_id: int, tenant_id: int, usuario):
    """O job, se quem pede pode vê-lo; senão 404 (não confirma a existência).

    Até o SI-72 bastava ser do mesmo tenant: qualquer servidor com acesso ao
    protocolo baixava o resultado de job alheio trocando o id na URL —
    inclusive o PDF completo de processo sigiloso. Regra agora:
    1. só quem criou o job, ou super-usuário;
    2. job ligado a processo reconfere o sigilo na hora de ler (a credencial
       pode ter baixado depois de criar).
    """
    from ..services.permissoes import load_permissions

    nao_achou = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job não encontrado")
    row = await get_job(db, job_id, tenant_id=tenant_id)
    if row is None:
        raise nao_achou
    job, nome = row
    if job.id_usuario != usuario.id:
        perms = await load_permissions(db, usuario.id, tenant_id=tenant_id)
        if not perms.is_super_usuario:
            raise nao_achou
    processo_id = (job.parametros or {}).get("id_processo")
    if processo_id is not None:
        try:
            await assert_acesso_processo(
                db, tenant_id=tenant_id, processo_id=int(processo_id), usuario=usuario
            )
        except SigiloAcessoError:
            raise nao_achou
    return job, nome


@router.get(
    "",
    response_model=list[JobOut],
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def list_jobs_endpoint(
    todos: bool = Query(False, description="Se True, retorna jobs de todos os usuários do tenant"),
    limit: int = Query(50, ge=1, le=500),
    current: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[JobOut]:
    return await listar_jobs(
        db, tenant_id=tenant_id, usuario_id=current.id, todos=todos, limit=limit
    )


# Efeito colateral aceito (achado no review final, 2026-07-30): este é o caso
# mais forte dos oito endpoints afetados no repo (ver o comentário equivalente
# em `routers/catalogo.py` e `routers/localizacao.py`). Antes da branch, esta
# rota não tocava banco nem tenant algum — só lia `celery_app.conf.beat_schedule`
# in-process. Agora `require_modulo("protocolo")` injeta `require_tenant_id`
# (400 possível fora do nginx, com `STRICT_TENANT_RESOLUTION=true` e Host sem
# subdomínio resolvível) E abre uma sessão de banco para dois SELECTs
# (`slugs_contratados`, que resolve contratados + módulos não-contratáveis).
# Aceito por ora; atrás do nginx (produção) o tenant sempre resolve.
@router.get(
    "/agenda",
    response_model=list[AgendaItem],
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def listar_agenda_endpoint(
    _: Usuario = Depends(get_current_user),
) -> list[AgendaItem]:
    from ..tasks.celery_app import celery_app

    items: list[AgendaItem] = []
    for nome, cfg in (celery_app.conf.beat_schedule or {}).items():
        items.append(
            AgendaItem(
                nome=nome,
                task=cfg.get("task", ""),
                schedule=str(cfg.get("schedule")),
                kwargs=cfg.get("kwargs"),
            )
        )
    return items


@router.get(
    "/{job_id}",
    response_model=JobOut,
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def get_job_endpoint(
    job_id: int,
    current: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> JobOut:
    job, nome = await _job_autorizado(db, job_id, tenant_id, current)
    out = JobOut.model_validate(job)
    out.nome_usuario = nome
    return out


@router.post(
    "/processo-completo",
    response_model=JobOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def disparar_processo_completo(
    payload: DispararProcessoCompletoRequest,
    # Monta o PDF integral de um processo: exige acesso ao próprio processo,
    # o mesmo código que os endpoints síncronos de protocolo exigem.
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> JobOut:
    from ..tasks.processo_completo import run as run_task

    await _exigir_processo_acessivel(db, payload.id_processo, tenant_id, current)
    # E3 — rascunho não tem numero_processo; a task quebraria em
    # `.replace('/', '_')` bem mais adiante (worker), sem contexto de HTTP
    # pra devolver erro claro. Recusa aqui, antes de enfileirar.
    situacao = (
        await db.execute(
            select(Processo.situacao).where(
                Processo.id == payload.id_processo, Processo.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if situacao == "rascunho":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Processo ainda é rascunho — tramite para gerar o número antes de emitir este documento.",
        )

    job = await criar_job_processo_completo(
        db, tenant_id=tenant_id, processo_id=payload.id_processo, usuario_id=current.id
    )
    run_task.delay(job.id, payload.id_processo, tenant_id, tenant_slug)
    out = JobOut.model_validate(job)
    out.nome_usuario = current.nome
    return out


@router.post(
    "/carimbar-anexos",
    response_model=JobOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def disparar_carimbar_anexos(
    payload: DispararCarimbarAnexosRequest,
    # Reescreve os anexos do processo (carimbo) — é alteração, não leitura.
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> JobOut:
    from ..tasks.carimbar_anexos import run as run_task

    await _exigir_processo_acessivel(db, payload.id_processo, tenant_id, current)
    # E3 — mesmo risco do processo-completo acima: pdf_carimbo.py carimba
    # numero_processo em cada página, e rascunho não tem um.
    situacao = (
        await db.execute(
            select(Processo.situacao).where(
                Processo.id == payload.id_processo, Processo.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if situacao == "rascunho":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Processo ainda é rascunho — tramite para gerar o número antes de emitir este documento.",
        )

    job = await criar_job_carimbar_anexos(
        db, tenant_id=tenant_id, processo_id=payload.id_processo, usuario_id=current.id
    )
    run_task.delay(job.id, payload.id_processo, tenant_id, tenant_slug)
    out = JobOut.model_validate(job)
    out.nome_usuario = current.nome
    return out


@router.post(
    "/relatorio-tramitacao",
    response_model=JobOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def disparar_relatorio_tramitacao(
    payload: DispararRelatorioTramitacaoRequest,
    # Relatório sobre processos do tenant — leitura de protocolo.
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> JobOut:
    from ..tasks.relatorio_tramitacao_bg import run as run_task

    filtros = {
        "id_unidade": payload.id_unidade,
        "modo_unidade": payload.modo_unidade,
        "id_assunto": payload.id_assunto,
        "id_tipo_processo": payload.id_tipo_processo,
        "id_servico": payload.id_servico,
        "desde": payload.desde.isoformat() if payload.desde else None,
        "ate": payload.ate.isoformat() if payload.ate else None,
        "data_base": payload.data_base,
        "com_atraso": payload.com_atraso,
    }
    # SI-34 — o worker não tem usuário: os níveis de sigilo são decididos
    # aqui, por quem pediu, e viajam com a task.
    niveis = await niveis_acesso_usuario(db, current, tenant_id=tenant_id)
    job = await criar_job_relatorio_tramitacao(
        db,
        tenant_id=tenant_id,
        filtros=filtros,
        max_processos=payload.max_processos,
        usuario_id=current.id,
    )
    run_task.delay(
        job.id, filtros, payload.max_processos, tenant_id, tenant_slug,
        # AlcanceSigilo não atravessa o JSON do Celery com o vínculo (SI-64).
        niveis_permitidos=niveis.para_task() if hasattr(niveis, "para_task") else niveis,
    )
    out = JobOut.model_validate(job)
    out.nome_usuario = current.nome
    return out


@router.post(
    "/limpar-antigos",
    response_model=JobOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def disparar_limpeza(
    payload: DispararLimpezaRequest,
    # Apaga artefatos de jobs antigos — e todo job deste router é de protocolo
    # (PDF de processo, carimbo, relatório de tramitação). Por isso `processo`,
    # como os vizinhos, e não `configuracao`: esse código mora no módulo
    # `administracao`, e um tenant que contratou só `protocolo` levaria 403 ao
    # limpar artefatos do próprio protocolo — sem escapatória, já que o gate
    # de módulo roda antes do bypass de super-usuário.
    #
    # A inconsistência que estava registrada aqui — os 4 GETs exigindo
    # `require_modulo("administracao")` enquanto as escritas exigiam a
    # transação `processo` — foi RESOLVIDA em 2026-08-11 (item 1.0.8, decisão
    # do Jorge): os GETs passaram a exigir `require_modulo("protocolo")`.
    #
    # O que forçou a decisão: enquanto só o módulo era cobrado na leitura, a
    # incoerência era invisível. Ao cobrar também a transação, ela produziria
    # a vítima inversa — tenant com `administracao` e sem `protocolo` deixaria
    # de LER jobs que já não podia disparar nem limpar. Os dois eixos agora
    # dizem a mesma coisa, e o argumento é o desta linha logo acima: todo job
    # deste router é de protocolo.
    current: Usuario = Depends(require_permission("processo", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> JobOut:
    from ..tasks.limpar_jobs_antigos import run as run_task

    job = await criar_job_limpeza(
        db, tenant_id=tenant_id, dias=payload.dias, usuario_id=current.id
    )
    run_task.delay(job.id, payload.dias, tenant_id, tenant_slug)
    out = JobOut.model_validate(job)
    out.nome_usuario = current.nome
    return out


@router.get(
    "/{job_id}/resultado",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def baixar_resultado(
    job_id: int,
    current: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    job, _ = await _job_autorizado(db, job_id, tenant_id, current)
    if job.status != "concluido" or not job.resultado_path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Job ainda não concluído (status={job.status})",
        )
    # Resolve em ambos os roots: novo (tenants_storage_root) e legacy (jobs_results_dir).
    full_new = os.path.join(settings.tenants_storage_root, job.resultado_path)
    full_legacy = os.path.join(settings.jobs_results_dir, job.resultado_path)
    full = full_new if os.path.exists(full_new) else full_legacy
    if not os.path.exists(full):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Arquivo de resultado não está mais disponível",
        )
    fname = os.path.basename(full)
    media = (
        "application/pdf" if fname.lower().endswith(".pdf")
        else "application/zip" if fname.lower().endswith(".zip")  # SI-72: PDFs carimbados
        else "text/plain"
    )
    return FileResponse(full, filename=fname, media_type=media)
