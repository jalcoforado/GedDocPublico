"""CLI de seed demonstrativo dos módulos operacionais — pagamentos, frota e
transporte regulado.

Complementa o `seed_demo`, que cobre protocolo/processos/serviços/anexos. Os
três módulos aqui não tinham seeder nenhum, e por isso a homologação ficava
vazia justamente na parte mais recente do produto (a conciliação bancária da
Onda B, por exemplo, subiu sem um único dado para exercitar).

Uso:
    docker exec aprimora-py-backend python -m app.cli.seed_demo_operacional \\
        status --tenant sobral --allow-non-demo
    ... apply --tenant sobral --allow-non-demo [--modulo pagamentos|frota|transporte|protocolo|todos]
    ... reset --tenant sobral --allow-non-demo [--modulo ...]

Decisões de projeto:
    - **Passa pelos serviços, não por INSERT cru.** Os débitos percorrem o rito
      de verdade (enviar→validar→encaminhar→autorizar→liberar→pagar), então a
      máquina de 16 status, a segregação de funções, a alçada e o saldo saem
      coerentes — e os pagamentos geram movimentação de conta, que é o que
      alimenta a conciliação.
    - **`session.info["tenant_id"]`, não `SET LOCAL` manual.** Os serviços
      commitam internamente e `SET LOCAL` morre no commit; o listener
      `after_begin` de `database.py` reaplica a cada transação.
    - **Usuários em `@ops.demo.test`.** O `reset` do `seed_demo` apaga
      `utils.usuario` com e-mail `%@demo.test`; se os usuários operacionais
      caíssem nesse filtro, sumiriam levando junto as FKs dos débitos.
    - Marcadores para o `reset` limpar só o que é demo: prefixo `DEMO` em
      códigos/números, CPF/CNPJ nas faixas 99*/998*/997* e placas `DMO*`/`DMR*`,
      e grupo de permissão com nome `Demo — ...`.
"""
from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.password import hash_password
from ..config import get_settings
# SEC-RLS-00B: operação ADMINISTRATIVA, não de runtime. A conexão vem de
# `MIGRATOR_DATABASE_URL` (papel `aprimora_migrator`) quando definida, e de
# `DATABASE_URL` enquanto não estiver — ver `app/database_admin.py`.
from ..database_admin import AdminSessionLocal as SessionLocal
from ..models import (
    Grupo,
    GrupoTransacao,
    Nivel,
    Sistema,
    Tenant,
    Transacao,
    UnidadeTrabalho,
    Usuario,
    UsuarioGrupo,
)

OPS_EMAIL_DOMAIN = "ops.demo.test"
OPS_PASSWORD = "Demo@12345"
DEMO_PREFIX = "DEMO"
MODULOS = ("pagamentos", "frota", "transporte", "protocolo")


# ---------------------------------------------------------------------------
# Catálogo de dados — fonte única
# ---------------------------------------------------------------------------

# (chave, nome, email_local, cargo)
USUARIOS_PAGAMENTOS = [
    ("solicitante", "Rita Nogueira", "pag.solicitante", "Solicitante de Despesa"),
    ("validador", "Paulo Meireles", "pag.validador", "Validador Setorial"),
    ("secretario", "Sônia Bastos", "pag.secretario", "Secretária de Pasta"),
    ("autorizador", "Otávio Prado", "pag.autorizador", "Ordenador de Despesa"),
    ("tesoureiro", "Teresa Cordeiro", "pag.tesoureiro", "Tesoureira"),
    # Não pratica ato nenhum do rito: existe para a demonstração ter quem abra
    # a Trilha de auditoria e o relatório de Exceções só com a leitura.
    ("auditor", "Carla Vasconcelos", "pag.auditor", "Controladora Interna"),
]

# chave (de USUARIOS_PAGAMENTOS) -> codigo de utils.transacao que o papel
# precisa pra enxergar sua fila. Sem isso o usuario e criado mas fica sem
# nenhum grupo de permissao — loga e nao ve nada gateado por
# require_permission/require_any_permission (ex.: a fila da tesouraria
# some pra pag.tesoureiro mesmo com o debito autorizado esperando).
TRANSACAO_POR_PAPEL_PAGAMENTOS = {
    "solicitante": "pagamento_solicitar",
    "validador": "pagamento_validar",
    "secretario": "pagamento_gerir",
    "autorizador": "pagamento_autorizar",
    "tesoureiro": "pagamento_pagar",
    "auditor": "pagamento_auditar",
}

# Protocolo: um USUÁRIO COMUM, para mostrar a tela de quem não é
# administrador (pedido da reunião de 2026-10-20, item 2.3). Até aqui todo
# login da demonstração era super-usuário, e as telas de administrador e de
# usuário saíam iguais. Este opera processos — abre, tramita, despacha,
# arquiva — e só lê o resto: sem Administração, sem cadastros.
USUARIOS_PROTOCOLO = [
    ("protocolo_servidor", "Bruno Teixeira", "prot.servidor", "Agente Administrativo"),
]
TRANSACAO_POR_PAPEL_PROTOCOLO = {"protocolo_servidor": "processo"}

USUARIOS_OPERACAO = [
    ("frota_gestor", "Marcos Aurélio Pinto", "frota.gestor", "Gestor de Frota"),
    ("frota_solicitante", "Luciana Prates", "frota.solicitante", "Assistente Administrativa"),
]

# (codigo, descricao, criticidade)
NATUREZAS = [
    ("3390.30", "Material de Consumo", "MEDIA"),
    ("3390.39", "Outros Serviços de Terceiros — Pessoa Jurídica", "MEDIA"),
    ("4490.52", "Equipamentos e Material Permanente", "ALTA"),
    ("3190.11", "Vencimentos e Vantagens Fixas — Pessoal Civil", "URGENTE"),
]

# (codigo, descricao, grupos, esfera, tipo_vinculacao)
FONTES = [
    ("1500", "Recursos Ordinários (não vinculados)",
     ["CUSTEIO", "INVESTIMENTO", "OUTRAS"], "municipal", "livre"),
    ("1540", "Transferências do FUNDEB",
     ["PESSOAL", "CUSTEIO"], "federal", "vinculada"),
    ("1600", "Transferências Fundo a Fundo — Saúde",
     ["CUSTEIO", "INVESTIMENTO"], "federal", "vinculada"),
    # SI-114/SI-115: recurso PRÓPRIO aplicado em Saúde e em Educação — é o que
    # conta para os índices constitucionais (o SUS e o Fundeb acima, não).
    ("1500.1002", "Recursos Próprios — Saúde (ASPS, mínimo 15%)",
     ["CUSTEIO"], "municipal", "vinculada"),
    ("1500.1001", "Recursos Próprios — Educação (MDE, mínimo 25%)",
     ["CUSTEIO"], "municipal", "vinculada"),
]
# Para qual índice constitucional conta a despesa paga com a fonte (SI-114).
INDICE_POR_FONTE = {"1500.1002": "SAUDE", "1500.1001": "EDUCACAO"}

# Receitas da base dos índices (SI-115), valor BRUTO por mês, lançadas de
# janeiro até o mês corrente. Ordem de grandeza da demonstração, não de um
# município real: com as duas despesas pagas abaixo, a Saúde fica acima do
# mínimo e a Educação um pouco abaixo — os dois estados do card.
RECEITAS_INDICES_POR_MES = {
    "fpm": Decimal("60000.00"), "icms": Decimal("30000.00"), "ipva": Decimal("6000.00"),
    "itr": Decimal("500.00"), "ipi_exportacao": Decimal("400.00"), "iss": Decimal("9000.00"),
    "iptu": Decimal("3000.00"), "itbi": Decimal("1500.00"), "irrf": Decimal("4000.00"),
}

# (nome, banco, agencia, conta, digito, fonte_codigo, grupo, saldo_inicial, aporte)
CONTAS = [
    ("Conta Movimento — Recursos Ordinários", "Banco do Brasil", "1234-5", "10045", "7",
     "1500", "CUSTEIO", Decimal("120000.00"), Decimal("380000.00")),
    ("Conta Investimentos — Obras", "Banco do Brasil", "1234-5", "10046", "5",
     "1500", "INVESTIMENTO", Decimal("50000.00"), Decimal("450000.00")),
    ("Conta FUNDEB", "Caixa Econômica", "0987", "22310", "1",
     "1540", "PESSOAL", Decimal("200000.00"), Decimal("300000.00")),
    ("Conta Saúde — Fundo Municipal", "Caixa Econômica", "0987", "22311", "9",
     "1600", "CUSTEIO", Decimal("80000.00"), Decimal("220000.00")),
    ("Conta Saúde — Recursos Próprios", "Banco do Brasil", "1234-5", "10047", "3",
     "1500.1002", "CUSTEIO", Decimal("100000.00"), Decimal("300000.00")),
    ("Conta Educação — MDE", "Banco do Brasil", "1234-5", "10048", "1",
     "1500.1001", "CUSTEIO", Decimal("50000.00"), Decimal("150000.00")),
]

# (tipo_pessoa, cnpj_cpf, nome, situacao, motivo)
FORNECEDORES = [
    ("JURIDICA", "99.111.222/0001-05", "Construtora Ipê Amarelo Ltda", "REGULAR", None),
    ("JURIDICA", "99.333.444/0001-16", "Papelaria Central Comércio Ltda", "REGULAR", None),
    ("JURIDICA", "99.555.666/0001-27", "TecnoServiços Informática Ltda", "REGULAR", None),
    ("JURIDICA", "99.777.888/0001-38", "Alimentos Bom Prato Distribuidora", "PENDENTE",
     "Certidão negativa municipal vencida"),
    ("JURIDICA", "99.999.000/0001-49", "Transportes Rio Verde Ltda", "IRREGULAR",
     "Pendência no CADIN municipal"),
    ("FISICA", "99911122233", "José Antônio Ribeiro (MEI)", "REGULAR", None),
]

# (numero, fornecedor_idx, objeto, meses_vigencia, valor_total)
CONTRATOS = [
    ("012/2026", 0, "Reforma da Escola Municipal Vila Nova", 12, Decimal("480000.00")),
    ("027/2026", 1, "Fornecimento de material de expediente", 12, Decimal("96000.00")),
    ("035/2026", 2, "Suporte técnico e manutenção de equipamentos de TI", 24, Decimal("144000.00")),
]

# (nome, obrigatorio, natureza_codigo|None = aplica a todas)
CHECKLIST = [
    ("Nota fiscal ou documento equivalente", True, None),
    ("Atesto de recebimento do bem/serviço", True, None),
    ("Certidões de regularidade fiscal", False, None),
]

# Débitos: (descricao, fornecedor_idx, natureza_idx, fonte_idx, conta_idx,
#           contrato_idx|None, valor, n_parcelas, ate_onde)
# `ate_onde` diz até que ponto do rito o débito é levado.
DEBITOS = [
    ("Aquisição de material de expediente — lote 1", 1, 0, 0, 0, 1,
     Decimal("18400.00"), 2, "rascunho"),
    ("Serviço de dedetização das creches", 2, 1, 0, 0, None,
     Decimal("9600.00"), 1, "rascunho"),
    ("Reforma da quadra poliesportiva — 1ª medição", 0, 2, 0, 1, 0,
     Decimal("87500.00"), 1, "em_validacao"),
    ("Gêneros alimentícios para merenda — março", 3, 0, 1, 2, None,
     Decimal("42300.00"), 2, "em_validacao"),
    ("Locação de veículos para a Secretaria de Saúde", 4, 1, 2, 3, None,
     Decimal("15800.00"), 1, "devolvido"),
    ("Manutenção preventiva dos equipamentos de TI", 2, 1, 0, 0, 2,
     Decimal("12000.00"), 1, "validado"),
    ("Material de limpeza — unidades de saúde", 1, 0, 2, 3, None,
     Decimal("7350.00"), 1, "validado"),
    ("Reforma da Escola Vila Nova — 2ª medição", 0, 2, 0, 1, 0,
     Decimal("124000.00"), 1, "encaminhado"),
    ("Aquisição de mobiliário escolar", 1, 2, 1, 2, None,
     Decimal("63200.00"), 2, "encaminhado"),
    # Parado na validação financeira COM o checklist por conferir: é o único
    # estado em que a seção "Conferência de documentos" do detalhe é editável.
    # Sem ele a demonstração não tinha onde mostrar a validação acontecendo.
    ("Limpeza de fossas — unidades rurais de saúde", 5, 1, 1, 2, None,
     Decimal("6400.00"), 1, "aguardando_validacao"),
    # F3 (ordem cronológica): os débitos que vão até "pago" precisam ser
    # liquidados ANTES dos que param em "autorizado" — senão o autorizado fica
    # elegível à frente na fila e a guarda de preterição barra a liberação com
    # 409. O marco vem da liquidação, que aqui é a ordem desta lista.
    ("Material de expediente — reposição", 1, 0, 0, 0, 1,
     Decimal("11250.00"), 1, "pago"),
    ("Manutenção elétrica do prédio da Prefeitura", 2, 1, 0, 0, None,
     Decimal("16480.00"), 1, "pago"),
    # SI-114/SI-115: despesa paga com recurso próprio de Saúde e de Educação,
    # o "aplicado" dos índices constitucionais.
    ("Material de consumo para as unidades básicas de saúde", 1, 0, 3, 4, None,
     Decimal("230000.00"), 1, "pago"),
    ("Transporte escolar — 2º semestre", 2, 1, 4, 5, None,
     Decimal("70000.00"), 1, "pago"),
    # Liberado e ainda não pago: é o que a tesouraria tem na fila ao abrir a
    # tela, e o que mostra "Revogar liberação" e "Recolher" no detalhe. Fica na
    # fonte de índice 1, onde nenhum outro débito chega a ELEGIVEL — na mesma
    # chave de um "autorizado" a guarda de preterição barraria a liberação.
    ("Recarga de extintores — prédios públicos", 5, 1, 1, 2, None,
     Decimal("4800.00"), 2, "liberado"),
    ("Serviços gráficos — campanha de vacinação", 5, 1, 2, 3, None,
     Decimal("8900.00"), 1, "autorizado"),
    ("Suprimentos de informática — 1º trimestre", 2, 0, 0, 0, 2,
     Decimal("21700.00"), 1, "autorizado"),
    ("Aquisição de equipamentos de refrigeração", 0, 2, 2, 3, None,
     Decimal("34900.00"), 1, "suspenso"),
]

# Frota — (placa, marca, modelo, ano, cor, tipo, combustivel, situacao, km)
VEICULOS_FROTA = [
    ("DMO1A01", "Volkswagen", "Gol 1.6", 2021, "Branco", "automovel", "flex", "disponivel", 48230),
    ("DMO1A02", "Chevrolet", "Onix Plus", 2022, "Prata", "automovel", "flex", "disponivel", 31740),
    ("DMO1A03", "Fiat", "Strada Endurance", 2020, "Branco", "caminhonete", "flex", "disponivel", 76510),
    ("DMO1A04", "Renault", "Master 16 lugares", 2019, "Branco", "van", "diesel", "disponivel", 132480),
    ("DMO1A05", "Mercedes-Benz", "Sprinter Ambulância", 2023, "Branco", "ambulancia", "diesel", "disponivel", 18960),
    ("DMO1A06", "Volkswagen", "Constellation Caçamba", 2018, "Amarelo", "caminhao", "diesel", "manutencao", 214300),
    ("DMO1A07", "Toyota", "Hilux CD 4x4", 2022, "Prata", "caminhonete", "diesel", "disponivel", 42115),
    ("DMO1A08", "Iveco", "Daily Escolar", 2017, "Amarelo", "onibus", "diesel", "inativo", 298740),
]

# (nome, cpf, cnh, categoria, anos_validade, situacao)
MOTORISTAS = [
    ("Antônio Carlos Ferreira", "99811122233", "01234567890", "D", 2, "ativo"),
    ("Marli dos Santos Rocha", "99822233344", "01234567891", "AB", 3, "ativo"),
    ("Wagner Ribeiro Alves", "99833344455", "01234567892", "E", 1, "ativo"),
    ("Cleide Nunes Barbosa", "99844455566", "01234567893", "B", 4, "ativo"),
    ("Domingos Sávio Teixeira", "99855566677", "01234567894", "D", 2, "afastado"),
]

# (finalidade, destino, passageiros, precisa_motorista, dias_offset, ate_onde)
SOLICITACOES = [
    ("DEMO Transporte de equipe para vistoria de obra", "Distrito de Aprazível", 4, True, 3, "solicitada"),
    ("DEMO Entrega de merenda nas escolas rurais", "Zona rural — rota norte", 2, True, 2, "solicitada"),
    ("DEMO Deslocamento para capacitação SEDUC", "Fortaleza — CE", 6, True, 5, "aprovada"),
    ("DEMO Remoção de paciente para hospital regional", "Sobral — Santa Casa", 2, True, 0, "em_uso"),
    ("DEMO Visita técnica da equipe de meio ambiente", "Açude Jaibaras", 3, False, -4, "concluida"),
    ("DEMO Transporte de mobiliário entre secretarias", "Centro administrativo", 2, True, 1, "rejeitada"),
]

# Transporte regulado — (nome, cpf, tipo_servico, situacao, categoria_cnh)
PERMISSIONARIOS = [
    ("Raimundo Nonato da Silva", "99711122233", "taxi", "ativo", "B"),
    ("Francisca Edileuza Sousa", "99722233344", "taxi", "ativo", "B"),
    ("Genivaldo Pereira Lima", "99733344455", "mototaxi", "ativo", "A"),
    ("Antônia Célia Vasconcelos", "99744455566", "transporte_escolar", "ativo", "D"),
    ("Josué Martins Cavalcante", "99755566677", "mototaxi", "suspenso", "A"),
    ("Maria do Socorro Freitas", "99766677788", "transporte_escolar", "pendente", "D"),
]

# (placa, marca, modelo, ano, categoria, permissionario_idx, capacidade)
VEICULOS_REGULADOS = [
    ("DMR2B01", "Chevrolet", "Spin", 2021, "automovel", 0, 5),
    ("DMR2B02", "Fiat", "Cronos", 2022, "automovel", 1, 5),
    ("DMR2B03", "Honda", "CG 160 Fan", 2023, "motocicleta", 2, 2),
    ("DMR2B04", "Mercedes-Benz", "Sprinter Escolar", 2019, "van", 3, 20),
    ("DMR2B05", "Yamaha", "Factor 150", 2020, "motocicleta", 4, 2),
    ("DMR2B06", "Volkswagen", "Kombi Escolar", 2015, "van", 5, 12),
]

# (sufixo, permissionario_idx, tipo_servico, dias_ate_validade|None)
# Cobre os quatro estados de KPI: ativo, a_renovar_30d, vencido e indefinido.
ALVARAS = [
    ("001", 0, "taxi", 320),
    ("002", 1, "taxi", 210),
    ("003", 2, "mototaxi", 18),
    ("004", 3, "transporte_escolar", 25),
    ("005", 4, "mototaxi", -45),
    ("006", 5, "transporte_escolar", -12),
    ("007", 0, "taxi", None),
    ("008", 1, "taxi", 95),
]


# ---------------------------------------------------------------------------
# Infra
# ---------------------------------------------------------------------------


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _guard_tenant_slug(slug: str, allow_non_demo: bool) -> None:
    """Mesmo guard do `seed_demo`: escreve dados fictícios, então exige o flag
    explícito fora de um tenant `demo*`."""
    if not slug.startswith("demo") and not allow_non_demo:
        print(
            f"[seed_demo_operacional] RECUSADO: tenant '{slug}' não começa com 'demo'.\n"
            f"  Use --allow-non-demo se a intenção é mesmo semear neste tenant.",
            file=sys.stderr,
        )
        sys.exit(2)


async def _tenant_id(db: AsyncSession, slug: str) -> int:
    tid = (
        await db.execute(select(Tenant.id).where(Tenant.slug == slug))
    ).scalar_one_or_none()
    if tid is None:
        print(f"[seed_demo_operacional] Tenant '{slug}' não existe.", file=sys.stderr)
        sys.exit(3)
    return tid


def _sessao(tenant_id: int) -> AsyncSession:
    """Sessão com o tenant fixado em `info` — o listener `after_begin` reaplica
    `SET LOCAL app.tenant_id` a cada transação, inclusive depois dos commits
    que os serviços fazem por conta própria."""
    db = SessionLocal()
    db.info["tenant_id"] = int(tenant_id)
    return db


async def _unidade_padrao(db: AsyncSession, tenant_id: int) -> int:
    """Primeira unidade do tenant — os contratos e as solicitações precisam de
    uma, e qualquer uma serve para fins de demonstração."""
    uid = (
        await db.execute(
            select(UnidadeTrabalho.id)
            .where(
                UnidadeTrabalho.tenant_id == tenant_id,
                UnidadeTrabalho.excluido.is_(False),
            )
            .order_by(UnidadeTrabalho.id)
            .limit(1)
        )
    ).scalar_one_or_none()
    if uid is None:
        print(
            "[seed_demo_operacional] Tenant sem unidade de trabalho. "
            "Rode antes: python -m app.cli.seed_demo apply --tenant <slug> --allow-non-demo",
            file=sys.stderr,
        )
        sys.exit(4)
    return uid


async def _get_or_create_usuario(
    db: AsyncSession, *, tenant_id: int, nome: str, email_local: str, cargo: str,
    cpf: str, id_unidade: int,
) -> tuple[int, bool]:
    email = f"{email_local}@{OPS_EMAIL_DOMAIN}"
    row = (
        await db.execute(
            select(Usuario.id).where(
                Usuario.tenant_id == tenant_id,
                Usuario.email == email,
                Usuario.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if row:
        return row, False
    u = Usuario(
        tenant_id=tenant_id,
        nome=nome,
        email=email,
        cpf=cpf,
        senha="",
        senha_bcrypt=hash_password(OPS_PASSWORD),
        id_unidade_trabalho=id_unidade,
        ativo=True,
        excluido=False,
        cargo=cargo,
        app=get_settings().app_name,
        must_change_password=False,
    )
    db.add(u)
    await db.flush()
    return u.id, True


async def _garantir_leitura_transversal(
    db: AsyncSession, *, tenant_id: int, grupo_id: int,
) -> None:
    """Concede LEITURA (sem inserir/atualizar/excluir) das 9 transações da
    migration 0074 a um grupo demo — item 1.0.7 do backlog.

    Sem isso, qualquer grupo Operacional criado por este seed toma 403 em
    telas transversais gateadas nessas 9 (ex.: organograma/`unidadeTrabalho`,
    lista de usuários) mesmo sem nunca ter tentado nada fora do próprio
    domínio de pagamentos — o sintoma que o item 1.0.7 descreve como "a tela
    sumiu para o pessoal do setor X". Só leitura, de propósito: dar
    inserir/atualizar/excluir num Operacional lhe daria poder (ex.: excluir
    processo) que ele nunca teve — a mesma ressalva que a CLI
    `diagnostico_permissoes` registra para não conceder isso em bloco fora de
    um contexto de demonstração.
    """
    from .diagnostico_permissoes import TRANSACOES_0074

    transacoes = {
        t.codigo: t.id
        for t in (
            await db.execute(
                select(Transacao).where(Transacao.codigo.in_(TRANSACOES_0074))
            )
        ).scalars().all()
    }
    ja_concedidas = set(
        (
            await db.execute(
                select(GrupoTransacao.id_transacao).where(
                    GrupoTransacao.id_grupo == grupo_id,
                    GrupoTransacao.excluido.is_(False),
                )
            )
        ).scalars().all()
    )
    for codigo in TRANSACOES_0074:
        id_transacao = transacoes.get(codigo)
        if id_transacao is None or id_transacao in ja_concedidas:
            continue
        db.add(GrupoTransacao(
            tenant_id=tenant_id, id_grupo=grupo_id, id_transacao=id_transacao,
            inserir=False, atualizar=False, excluir=False, excluido=False,
        ))
    await db.flush()


async def _garantir_grupo_demo(
    db: AsyncSession, *, tenant_id: int, app_name: str, codigo_transacao: str,
) -> int:
    """Get-or-create um grupo Operacional (nível valor=1) com grant total na
    transação informada, e devolve o id do grupo. Idempotente — seguro de
    rodar em toda chamada de `apply`, inclusive sobre usuário já existente
    de uma rodada anterior do seed.
    """
    transacao = (
        await db.execute(select(Transacao).where(Transacao.codigo == codigo_transacao))
    ).scalar_one()
    nome_grupo = f"Demo — {transacao.transacao}"

    grupo = (
        await db.execute(
            select(Grupo).where(
                Grupo.tenant_id == tenant_id,
                Grupo.grupo == nome_grupo,
                Grupo.excluido.is_(False),
            )
        )
    ).scalars().first()
    if grupo is None:
        # nivel valor=1 ("Operacional") não é garantido pelo seed_bootstrap
        # (que só cria valor=0, Super Usuário) nem por nenhuma migration —
        # cria on-demand se faltar, em vez de assumir que já existe.
        nivel_operacional = (
            await db.execute(select(Nivel).where(Nivel.valor == 1).limit(1))
        ).scalars().first()
        if nivel_operacional is None:
            nivel_operacional = Nivel(nivel="Operacional", valor=1, excluido=False)
            db.add(nivel_operacional)
            await db.flush()
        sistema_app = (
            await db.execute(select(Sistema).where(Sistema.app == app_name).limit(1))
        ).scalar_one()
        grupo = Grupo(
            tenant_id=tenant_id, id_nivel=nivel_operacional.id,
            id_sistema=sistema_app.id, grupo=nome_grupo, excluido=False,
        )
        db.add(grupo)
        await db.flush()

    tem_grant = (
        await db.execute(
            select(GrupoTransacao.id).where(
                GrupoTransacao.id_grupo == grupo.id,
                GrupoTransacao.id_transacao == transacao.id,
                GrupoTransacao.excluido.is_(False),
            )
        )
    ).scalars().first()
    if tem_grant is None:
        db.add(GrupoTransacao(
            tenant_id=tenant_id, id_grupo=grupo.id, id_transacao=transacao.id,
            inserir=True, atualizar=True, excluir=True, excluido=False,
        ))
        await db.flush()

    await _garantir_leitura_transversal(db, tenant_id=tenant_id, grupo_id=grupo.id)

    return grupo.id


async def _vincular_usuario_grupo(
    db: AsyncSession, *, tenant_id: int, usuario_id: int, grupo_id: int, app_name: str,
) -> None:
    tem_vinculo = (
        await db.execute(
            select(UsuarioGrupo.id).where(
                UsuarioGrupo.tenant_id == tenant_id,
                UsuarioGrupo.id_usuario == usuario_id,
                UsuarioGrupo.id_grupo == grupo_id,
            )
        )
    ).scalars().first()
    if tem_vinculo is None:
        db.add(UsuarioGrupo(
            tenant_id=tenant_id, id_usuario=usuario_id, id_grupo=grupo_id,
            ativo=True, excluido=False, app=app_name,
        ))


async def _criar_usuarios(
    db: AsyncSession, *, tenant_id: int, id_unidade: int, especificacao: list[tuple],
    cpf_base: int, contagens: dict[str, int],
    transacao_por_chave: dict[str, str] | None = None,
) -> dict[str, int]:
    ids: dict[str, int] = {}
    app_name = get_settings().app_name
    for i, (chave, nome, email_local, cargo) in enumerate(especificacao):
        uid, criou = await _get_or_create_usuario(
            db, tenant_id=tenant_id, nome=nome, email_local=email_local,
            cargo=cargo, cpf=str(cpf_base + i)[:11], id_unidade=id_unidade,
        )
        ids[chave] = uid
        if criou:
            contagens["usuarios_criados"] += 1
        if transacao_por_chave and chave in transacao_por_chave:
            grupo_id = await _garantir_grupo_demo(
                db, tenant_id=tenant_id, app_name=app_name,
                codigo_transacao=transacao_por_chave[chave],
            )
            await _vincular_usuario_grupo(
                db, tenant_id=tenant_id, usuario_id=uid, grupo_id=grupo_id,
                app_name=app_name,
            )
    await db.commit()
    return ids


# ---------------------------------------------------------------------------
# Protocolo
# ---------------------------------------------------------------------------


async def _apply_protocolo(tenant_id: int, contagens: dict[str, int]) -> None:
    """O servidor de setor fica na MESMA unidade do administrador: é ela que
    tem os processos de demonstração nas caixas (`seed_demo_caixas`), e assim
    os dois logins mostram a mesma mesa vista por perfis diferentes."""
    from .seed_demo import _resolver_admin_id

    async with _sessao(tenant_id) as db:
        admin = (
            await db.execute(
                select(Usuario).where(Usuario.id == await _resolver_admin_id(db, tenant_id))
            )
        ).scalar_one()
        id_unidade = admin.id_unidade_trabalho or await _unidade_padrao(db, tenant_id)
        await _criar_usuarios(
            db, tenant_id=tenant_id, id_unidade=id_unidade,
            especificacao=USUARIOS_PROTOCOLO, cpf_base=99730000000,
            contagens=contagens, transacao_por_chave=TRANSACAO_POR_PAPEL_PROTOCOLO,
        )


# ---------------------------------------------------------------------------
# Pagamentos
# ---------------------------------------------------------------------------


async def _apply_pagamentos(tenant_id: int, contagens: dict[str, int]) -> None:
    from ..schemas.pagamentos import (
        AlcadaCreate, ChecklistItemCreate, ContaCreate, ContratoCreate,
        DebitoCreate, FonteCreate, FonteUpdate, FornecedorCreate, ImportarExtratoIn,
        MovimentacaoCreate, NaturezaCreate, ParcelaCreate,
    )
    from ..services import pagamentos_autorizacao as aut_svc
    from ..services import pagamentos_cadastros as cad_svc
    from ..services import pagamentos_caixa as caixa_svc
    from ..services import pagamentos_checklist as chk_svc
    from ..services import pagamentos_conciliacao as conc_svc
    from ..services import pagamentos_debitos as deb_svc

    hoje = date.today()

    async with _sessao(tenant_id) as db:
        id_unidade = await _unidade_padrao(db, tenant_id)
        usuarios = await _criar_usuarios(
            db, tenant_id=tenant_id, id_unidade=id_unidade,
            especificacao=USUARIOS_PAGAMENTOS, cpf_base=99700000000,
            contagens=contagens,
            transacao_por_chave=TRANSACAO_POR_PAPEL_PAGAMENTOS,
        )

        # --- catálogos ---------------------------------------------------
        naturezas: list[int] = []
        existentes = {n.codigo: n.id for n in await cad_svc.listar_naturezas(db, tenant_id=tenant_id)}
        for codigo, descricao, crit in NATUREZAS:
            cod = f"{DEMO_PREFIX}-{codigo}"
            if cod in existentes:
                naturezas.append(existentes[cod])
                continue
            n = await cad_svc.criar_natureza(
                db, tenant_id=tenant_id,
                payload=NaturezaCreate(codigo=cod, descricao=descricao, criticidade_padrao=crit),
            )
            naturezas.append(n.id)
            contagens["naturezas"] += 1

        fontes: list[int] = []
        existentes = {f.codigo: f.id for f in await cad_svc.listar_fontes(db, tenant_id=tenant_id)}
        for codigo, descricao, grupos, esfera, vinc in FONTES:
            cod = f"{DEMO_PREFIX}-{codigo}"
            if cod in existentes:
                fontes.append(existentes[cod])
                # SI-114: fonte criada antes da marcação ganha o índice agora.
                if codigo in INDICE_POR_FONTE:
                    await cad_svc.atualizar_fonte(
                        db, tenant_id=tenant_id, fonte_id=existentes[cod],
                        payload=FonteUpdate(indice_aplicacao=INDICE_POR_FONTE[codigo]),
                    )
                continue
            f = await cad_svc.criar_fonte(
                db, tenant_id=tenant_id,
                payload=FonteCreate(
                    codigo=cod, descricao=descricao, grupos_despesa_permitidos=grupos,
                    exercicio=hoje.year, esfera_origem=esfera, tipo_vinculacao=vinc,
                    indice_aplicacao=INDICE_POR_FONTE.get(codigo),
                    situacao="ATIVA", vigencia_inicio=date(hoje.year, 1, 1),
                    vigencia_fim=date(hoje.year, 12, 31),
                ),
            )
            fontes.append(f.id)
            contagens["fontes"] += 1

        contas: list[int] = []
        existentes = {c.nome: c.id for c in await cad_svc.listar_contas(db, tenant_id=tenant_id)}
        for nome, banco, ag, num, dig, fonte_cod, grupo, saldo_ini, _aporte in CONTAS:
            nome_demo = f"{DEMO_PREFIX} {nome}"
            if nome_demo in existentes:
                contas.append(existentes[nome_demo])
                continue
            idx_fonte = [c for c, *_ in FONTES].index(fonte_cod)
            c = await cad_svc.criar_conta(
                db, tenant_id=tenant_id,
                payload=ContaCreate(
                    nome=nome_demo, banco=banco, agencia=ag, conta=num, digito=dig,
                    id_fonte_recursos=fontes[idx_fonte], grupo_despesa=grupo,
                    saldo_inicial=saldo_ini, saldo_minimo_alerta=Decimal("10000.00"),
                    modo_movimentacao="PAGA", titularidade="Prefeitura Municipal",
                    data_abertura=date(hoje.year - 2, 1, 15),
                ),
            )
            contas.append(c.id)
            contagens["contas"] += 1

        fornecedores: list[int] = []
        existentes = {f.cnpj_cpf: f.id for f in await cad_svc.listar_fornecedores(db, tenant_id=tenant_id)}
        for tipo, doc, nome, situacao, motivo in FORNECEDORES:
            if doc in existentes:
                fornecedores.append(existentes[doc])
                continue
            f = await cad_svc.criar_fornecedor(
                db, tenant_id=tenant_id,
                payload=FornecedorCreate(
                    tipo_pessoa=tipo, cnpj_cpf=doc, nome=nome,
                    situacao_cadastral=situacao, motivo_pendencia=motivo,
                ),
                usuario_id=usuarios["solicitante"],
            )
            fornecedores.append(f.id)
            contagens["fornecedores"] += 1

        contratos: list[int] = []
        existentes = {c.numero: c.id for c in await cad_svc.listar_contratos(db, tenant_id=tenant_id)}
        for numero, forn_idx, objeto, meses, valor in CONTRATOS:
            num = f"{DEMO_PREFIX}-{numero}"
            if num in existentes:
                contratos.append(existentes[num])
                continue
            c = await cad_svc.criar_contrato(
                db, tenant_id=tenant_id,
                payload=ContratoCreate(
                    numero=num, id_fornecedor=fornecedores[forn_idx], id_unidade=id_unidade,
                    objeto=objeto, vigencia_inicio=hoje - timedelta(days=60),
                    vigencia_fim=hoje + timedelta(days=30 * meses), valor_total=valor,
                    categoria="SERVICOS",
                ),
            )
            contratos.append(c.id)
            contagens["contratos"] += 1

        # Alçada geral do ordenador — sem ela `autorizar_lote` recusa tudo.
        alcadas = await cad_svc.listar_alcadas(db, tenant_id=tenant_id)
        if not any(a.id_usuario == usuarios["autorizador"] and a.id_natureza is None
                   for a in alcadas):
            await cad_svc.criar_alcada(
                db, tenant_id=tenant_id,
                payload=AlcadaCreate(
                    id_usuario=usuarios["autorizador"], valor_maximo=Decimal("500000.00")
                ),
            )
            contagens["alcadas"] += 1

        itens_chk = {i.descricao: i.id for i in await chk_svc.listar_itens(db, tenant_id=tenant_id)}
        ids_checklist_obrigatorios: list[int] = []
        for ordem, (nome, obrigatorio, _nat) in enumerate(CHECKLIST):
            nome_demo = f"{DEMO_PREFIX} {nome}"
            if nome_demo in itens_chk:
                item_id = itens_chk[nome_demo]
            else:
                item = await chk_svc.criar_item(
                    db, tenant_id=tenant_id,
                    payload=ChecklistItemCreate(
                        descricao=nome_demo, obrigatorio=obrigatorio, ordem=ordem
                    ),
                )
                item_id = item.id
                contagens["checklist_itens"] += 1
            if obrigatorio:
                ids_checklist_obrigatorios.append(item_id)

        # --- aportes: dão saldo às contas antes de qualquer autorização ----
        for idx, (*_resto, aporte) in enumerate(CONTAS):
            extrato = await caixa_svc.listar_extrato(db, tenant_id=tenant_id, conta_id=contas[idx])
            if any(m.origem == "APORTE" for m in extrato):
                continue
            await caixa_svc.lancar_movimentacao(
                db, tenant_id=tenant_id, usuario_id=usuarios["tesoureiro"],
                payload=MovimentacaoCreate(
                    id_conta=contas[idx], tipo="ENTRADA", valor=aporte, origem="APORTE",
                    data=hoje - timedelta(days=45),
                    descricao=f"{DEMO_PREFIX} Repasse duodécimo",
                ),
            )
            contagens["movimentacoes"] += 1

    # --- débitos e o rito ------------------------------------------------
    # Sessão nova por débito: os serviços commitam, e assim uma falha isolada
    # não arrasta os anteriores.
    pagos: list[tuple[int, Decimal, str]] = []  # (id_conta, valor, favorecido)
    for i, (descricao, f_idx, n_idx, fo_idx, c_idx, ct_idx, valor, n_parc, ate) in enumerate(DEBITOS):
        desc = f"{DEMO_PREFIX} {descricao}"
        async with _sessao(tenant_id) as db:
            ja_existe = (
                await db.execute(
                    text(
                        "SELECT id FROM pagamentos.debito "
                        "WHERE tenant_id = :t AND descricao = :d AND excluido = false"
                    ),
                    {"t": tenant_id, "d": desc},
                )
            ).scalar_one_or_none()
            if ja_existe is not None:
                continue

            parcelas = _dividir(valor, n_parc, hoje)
            try:
                deb = await deb_svc.criar_debito(
                    db, tenant_id=tenant_id, usuario_id=usuarios["solicitante"],
                    payload=DebitoCreate(
                        id_fornecedor=fornecedores[f_idx], id_natureza=naturezas[n_idx],
                        id_unidade=id_unidade,
                        id_fonte_recursos=fontes[fo_idx], id_conta=contas[c_idx],
                        id_contrato=contratos[ct_idx] if ct_idx is not None else None,
                        valor_total=valor,
                        competencia=f"{hoje.year:04d}-{hoje.month:02d}",
                        numero_ne=f"{DEMO_PREFIX}NE{2026000 + i}",
                        numero_nf=f"{100000 + i * 37}",
                        descricao=desc,
                        # Sem contrato: categoria própria, exigida p/ confirmar_liquidacao (F3).
                        categoria=None if ct_idx is not None else "SERVICOS",
                        parcelas=[
                            ParcelaCreate(numero=k + 1, valor=v, vencimento=venc)
                            for k, (v, venc) in enumerate(parcelas)
                        ],
                    ),
                )
            except Exception as e:  # noqa: BLE001 — seed não deve abortar por um débito
                print(f"  ! débito '{descricao}' não criado: {e}")
                continue
            contagens["debitos"] += 1

            await _levar_ao_estado(
                db, tenant_id=tenant_id, debito=deb, ate=ate, usuarios=usuarios,
                conta_pagadora=contas[c_idx], id_fonte=fontes[fo_idx],
                itens_obrigatorios=ids_checklist_obrigatorios, contagens=contagens,
                pagos=pagos, favorecido=FORNECEDORES[f_idx][2],
            )

    # --- receitas da base dos índices constitucionais (SI-115) ------------
    async with _sessao(tenant_id) as db:
        from ..services import pagamentos_indices as ind_svc
        ja_tem = (await db.execute(text(
            "SELECT 1 FROM pagamentos.receita_indice "
            "WHERE tenant_id = :t AND exercicio = :e AND excluido = false LIMIT 1"),
            {"t": tenant_id, "e": hoje.year})).first()
        if ja_tem is None:
            for mes in range(1, hoje.month + 1):
                await ind_svc.gravar_mes(
                    db, tenant_id=tenant_id, exercicio=hoje.year, mes=mes,
                    valores=dict(RECEITAS_INDICES_POR_MES), id_usuario=usuarios["tesoureiro"],
                )
                contagens["receitas_indices"] += 1

    # --- lote de pagamento já enviado ao banco (F4) -----------------------
    async with _sessao(tenant_id) as db:
        await _garantir_lote_enviado(
            db, tenant_id=tenant_id, usuarios=usuarios, contagens=contagens)

    # --- conciliação bancária (Onda B) -----------------------------------
    if pagos:
        async with _sessao(tenant_id) as db:
            por_conta: dict[int, list[tuple[Decimal, str]]] = {}
            for id_conta, valor, favorecido in pagos:
                por_conta.setdefault(id_conta, []).append((valor, favorecido))
            for id_conta, linhas in por_conta.items():
                nome_arquivo = f"demo-extrato-conta-{id_conta}.csv"
                ja = await conc_svc.listar_extratos(db, tenant_id=tenant_id, id_conta=id_conta)
                if any(e.nome_arquivo == nome_arquivo for e in ja):
                    continue
                corpo = ["data;historico;documento;favorecido;valor;tipo"]
                for k, (valor, favorecido) in enumerate(linhas):
                    corpo.append(
                        f"{(hoje - timedelta(days=2)).strftime('%d/%m/%Y')};"
                        f"PAGAMENTO FORNECEDOR;DOC{9000 + k};{favorecido};{valor};DEBITO"
                    )
                # Uma linha sem contrapartida, de propósito: a tela de
                # conciliação fica mais útil com algo que não casa sozinho.
                corpo.append(
                    f"{(hoje - timedelta(days=1)).strftime('%d/%m/%Y')};"
                    f"TARIFA MANUTENCAO CONTA;TAR001;BANCO;89,90;DEBITO"
                )
                try:
                    await conc_svc.importar_extrato(
                        db, tenant_id=tenant_id, usuario_id=usuarios["tesoureiro"],
                        payload=ImportarExtratoIn(
                            id_conta=id_conta, nome_arquivo=nome_arquivo,
                            formato="CSV", conteudo="\n".join(corpo),
                        ),
                    )
                    contagens["extratos"] += 1
                except Exception as e:  # noqa: BLE001
                    print(f"  ! extrato da conta {id_conta} não importado: {e}")


# Débito cujas parcelas ficam LIBERADAS (estado "liberado" em DEBITOS).
DEBITO_DO_LOTE = "Recarga de extintores — prédios públicos"


async def _garantir_lote_enviado(
    db: AsyncSession, *, tenant_id: int, usuarios: dict[str, int], contagens: dict[str, int],
) -> None:
    """Põe a PRIMEIRA parcela liberada do débito de demonstração num lote e o
    leva até ENVIADO — o estado em que a tesouraria registra o retorno do
    banco. A outra parcela fica liberada e fora de lote, para a tela de
    montagem de lote também ter o que mostrar.

    É um passo à parte, e não um estado de `DEBITOS`, de propósito: um débito
    NOVO liberado esbarraria na guarda de ordem cronológica em base já
    populada (há débito elegível à frente em toda fila de demonstração).
    Reaproveitar as parcelas já liberadas funciona em base nova e na que já
    tem a demonstração.

    Idempotente: parcela que já esteve em lote não entra de novo. Falha aqui
    vira aviso, não aborta o seed.
    """
    from ..services import pagamentos_lotes as lot_svc

    linhas = (await db.execute(text("""
        SELECT p.id, d.id_conta_pagadora
          FROM pagamentos.parcela p
          JOIN pagamentos.debito d ON d.id = p.id_debito
         WHERE p.tenant_id = :t AND d.descricao = :d AND d.excluido = false
           AND p.excluido = false AND p.status = 'LIBERADA'
           AND NOT EXISTS (SELECT 1 FROM pagamentos.lote_pagamento_parcela lp
                            WHERE lp.tenant_id = :t AND lp.id_parcela = p.id)
           AND NOT EXISTS (SELECT 1 FROM pagamentos.lote_pagamento_parcela lp
                            JOIN pagamentos.parcela p2 ON p2.id = lp.id_parcela
                           WHERE lp.tenant_id = :t AND p2.id_debito = d.id)
         ORDER BY p.numero LIMIT 1"""),
        {"t": tenant_id, "d": f"{DEMO_PREFIX} {DEBITO_DO_LOTE}"})).all()
    if not linhas:
        return
    id_parcela, id_conta = linhas[0]
    try:
        lote = await lot_svc.criar_lote(
            db, tenant_id=tenant_id, id_conta_pagadora=id_conta,
            parcela_ids=[id_parcela], usuario_id=usuarios["tesoureiro"])
        lote = await lot_svc.programar_lote(
            db, tenant_id=tenant_id, lote_id=lote.id,
            data_programada=date.today() + timedelta(days=2),
            usuario_id=usuarios["tesoureiro"])
        await lot_svc.enviar_lote(
            db, tenant_id=tenant_id, lote_id=lote.id, usuario_id=usuarios["tesoureiro"])
        contagens["lotes_enviados"] += 1
    except Exception as e:  # noqa: BLE001 — seed não deve abortar pelo lote
        await db.rollback()
        print(f"  ! lote de demonstração não criado: {e}")


def _dividir(total: Decimal, n: int, hoje: date) -> list[tuple[Decimal, date]]:
    """Divide em `n` parcelas fechando exatamente no total (a última absorve o
    resto do arredondamento — o envio ao gestor recusa se a soma divergir)."""
    base = (total / n).quantize(Decimal("0.01"))
    parcelas: list[tuple[Decimal, date]] = []
    acumulado = Decimal("0")
    for k in range(n):
        valor = base if k < n - 1 else (total - acumulado)
        acumulado += valor
        parcelas.append((valor, hoje + timedelta(days=15 * (k + 1))))
    return parcelas


async def _levar_ao_estado(
    db: AsyncSession, *, tenant_id: int, debito, ate: str, usuarios: dict[str, int],
    conta_pagadora: int, id_fonte: int, itens_obrigatorios: list[int],
    contagens: dict[str, int], pagos: list, favorecido: str,
) -> None:
    """Percorre o rito real até o estado pedido.

    Cada etapa é a mesma chamada de serviço que a tela faz, então a trilha em
    `pagamento_debito_historico` fica com autores e transições coerentes.
    """
    from ..schemas.pagamentos import GrupoAutorizacaoIn
    from ..services import pagamentos_autorizacao as aut_svc
    from ..services import pagamentos_checklist as chk_svc
    from ..services import pagamentos_debitos as deb_svc

    if ate == "rascunho":
        return

    # "aguardando_validacao" fica com o checklist POR CONFERIR, de propósito.
    for item_id in ([] if ate == "aguardando_validacao" else itens_obrigatorios):
        await chk_svc.marcar(
            db, tenant_id=tenant_id, debito_id=debito.id, id_checklist_item=item_id,
            usuario_id=usuarios["solicitante"], marcado=True,
            observacao="Conferido pelo seed de demonstração.",
        )
    # F3: confirmar_liquidacao agora passa por _registrar_transicao
    # (fila=REGISTRADA) e incrementa lock_version — captura o retorno.
    debito = await deb_svc.confirmar_liquidacao(
        db, tenant_id=tenant_id, debito_id=debito.id, usuario_id=usuarios["solicitante"]
    )
    debito = await deb_svc.enviar_para_gestor(
        db, tenant_id=tenant_id, debito_id=debito.id,
        usuario_id=usuarios["solicitante"], lock_version=debito.lock_version,
    )
    if ate == "em_validacao":
        return

    if ate == "devolvido":
        await deb_svc.solicitar_ajuste(
            db, tenant_id=tenant_id, debito_id=debito.id,
            usuario_id=usuarios["secretario"], lock_version=debito.lock_version,
            etapa="GESTOR",
            motivo="Nota fiscal ilegível — reenviar digitalização.",
            descricao="Nota fiscal ilegível — reenviar digitalização.",
            transacao_responsavel="pagamento_solicitar", tipo="NAO_MATERIAL",
        )
        return

    debito = await deb_svc.gestor_autorizar(
        db, tenant_id=tenant_id, debito_id=debito.id,
        usuario_id=usuarios["secretario"], lock_version=debito.lock_version,
    )
    if ate == "aguardando_validacao":
        return
    debito = await deb_svc.validar(
        db, tenant_id=tenant_id, debito_id=debito.id,
        usuario_id=usuarios["validador"], lock_version=debito.lock_version,
    )
    if ate == "validado":
        return

    if ate == "encaminhado":
        return

    if ate == "suspenso":
        await deb_svc.solicitar_ajuste(
            db, tenant_id=tenant_id, debito_id=debito.id,
            usuario_id=usuarios["autorizador"], lock_version=debito.lock_version,
            etapa="AUTORIDADE",
            motivo="Aguardando parecer da controladoria sobre o enquadramento.",
            descricao="Aguardando parecer da controladoria sobre o enquadramento.",
            transacao_responsavel="pagamento_solicitar", tipo="NAO_MATERIAL",
        )
        return

    await aut_svc.autorizar_lote(
        db, tenant_id=tenant_id, usuario_id=usuarios["autorizador"],
        grupos=[GrupoAutorizacaoIn(
            id_fonte=id_fonte, id_conta_pagadora=conta_pagadora, debito_ids=[debito.id]
        )],
    )
    contagens["ordens_pagamento"] += 1
    if ate == "autorizado":
        return

    parcelas = await deb_svc.listar_parcelas(db, tenant_id=tenant_id, debito_id=debito.id)
    if ate == "liberado":
        from ..schemas.pagamentos import RetencaoCreate
        from ..services import pagamentos_retencoes as ret_svc

        await aut_svc.liberar_parcelas(
            db, tenant_id=tenant_id, usuario_id=usuarios["autorizador"],
            parcela_ids=[p.id for p in parcelas],
        )
        contagens["parcelas_liberadas"] += len(parcelas)
        # ISS de 5% sobre o valor do serviço, pendente de recolhimento.
        await ret_svc.criar_retencao(
            db, tenant_id=tenant_id, debito_id=debito.id,
            payload=RetencaoCreate(
                tipo="ISS", descricao="ISS retido na fonte",
                base_calculo=debito.valor_total, aliquota=Decimal("5"),
                valor=(debito.valor_total * Decimal("0.05")).quantize(Decimal("0.01")),
            ),
        )
        contagens["retencoes"] += 1
        return
    for p in parcelas:
        await aut_svc.liberar_parcelas(
            db, tenant_id=tenant_id, usuario_id=usuarios["autorizador"], parcela_ids=[p.id]
        )
        await aut_svc.pagar_parcela(
            db, tenant_id=tenant_id, usuario_id=usuarios["tesoureiro"], parcela_id=p.id,
            data_pagamento=date.today() - timedelta(days=2), forma_pagamento="PIX",
        )
        contagens["parcelas_pagas"] += 1
        pagos.append((conta_pagadora, p.valor, favorecido))


# ---------------------------------------------------------------------------
# Frota
# ---------------------------------------------------------------------------


async def _apply_frota(tenant_id: int, contagens: dict[str, int]) -> None:
    from ..schemas.frota import (
        MotoristaCreate, SolicitacaoVeiculoCreate, SolicitacaoVeiculoDesignar,
        SolicitacaoVeiculoRegistrarRetorno, SolicitacaoVeiculoRegistrarSaida,
        VeiculoCreate,
    )
    from ..services import frota as frota_svc

    hoje = date.today()
    agora = datetime.now()

    async with _sessao(tenant_id) as db:
        id_unidade = await _unidade_padrao(db, tenant_id)
        usuarios = await _criar_usuarios(
            db, tenant_id=tenant_id, id_unidade=id_unidade,
            especificacao=USUARIOS_OPERACAO, cpf_base=99600000000, contagens=contagens,
        )

        veiculos: dict[str, int] = {}
        for placa, marca, modelo, ano, cor, tipo, comb, situacao, km in VEICULOS_FROTA:
            existe = (
                await db.execute(
                    text(
                        "SELECT id FROM frota.veiculo WHERE tenant_id = :t "
                        "AND placa = :p AND excluido = false"
                    ),
                    {"t": tenant_id, "p": placa},
                )
            ).scalar_one_or_none()
            if existe is not None:
                veiculos[placa] = existe
                continue
            v = await frota_svc.criar_veiculo(
                db, tenant_id=tenant_id,
                payload=VeiculoCreate(
                    placa=placa, marca=marca, modelo=modelo, ano_fabricacao=ano,
                    ano_modelo=ano, cor=cor, tipo_veiculo=tipo, tipo_combustivel=comb,
                    situacao=situacao, quilometragem_atual=km,
                    id_unidade_responsavel=id_unidade, forma_posse="proprio",
                    data_aquisicao=date(ano, 3, 10),
                ),
            )
            veiculos[placa] = v.id
            contagens["veiculos_frota"] += 1

        motoristas: list[int] = []
        for nome, cpf, cnh, cat, anos, situacao in MOTORISTAS:
            existe = (
                await db.execute(
                    text(
                        "SELECT id FROM frota.motorista WHERE tenant_id = :t "
                        "AND cpf = :c AND excluido = false"
                    ),
                    {"t": tenant_id, "c": cpf},
                )
            ).scalar_one_or_none()
            if existe is not None:
                motoristas.append(existe)
                continue
            m = await frota_svc.criar_motorista(
                db, tenant_id=tenant_id,
                payload=MotoristaCreate(
                    nome=nome, cpf=cpf, cnh_numero=cnh, cnh_categoria=cat,
                    cnh_validade=hoje + timedelta(days=365 * anos), situacao=situacao,
                    id_unidade=id_unidade, matricula=f"MAT{cpf[-5:]}",
                ),
            )
            motoristas.append(m.id)
            contagens["motoristas"] += 1

    # Só os disponíveis entram no rodízio de designação: o serviço recusa
    # veículo em manutenção ou inativo, e a frota demo tem os dois casos.
    placas = [v[0] for v in VEICULOS_FROTA if v[7] == "disponivel"]
    for i, (finalidade, destino, passageiros, precisa_mot, offset, ate) in enumerate(SOLICITACOES):
        async with _sessao(tenant_id) as db:
            existe = (
                await db.execute(
                    text(
                        "SELECT id FROM frota.solicitacao_veiculo WHERE tenant_id = :t "
                        "AND finalidade = :f AND excluido = false"
                    ),
                    {"t": tenant_id, "f": finalidade},
                )
            ).scalar_one_or_none()
            if existe is not None:
                continue
            saida = agora + timedelta(days=offset, hours=8)
            try:
                sol = await frota_svc.criar_solicitacao(
                    db, tenant_id=tenant_id,
                    id_usuario_solicitante=usuarios["frota_solicitante"],
                    payload=SolicitacaoVeiculoCreate(
                        id_unidade_solicitante=None, finalidade=finalidade, destino=destino,
                        data_saida_prevista=saida,
                        data_retorno_prevista=saida + timedelta(hours=9),
                        quantidade_passageiros=passageiros,
                        necessita_motorista=precisa_mot,
                    ),
                )
            except Exception as e:  # noqa: BLE001
                print(f"  ! solicitação '{finalidade}' não criada: {e}")
                continue
            contagens["solicitacoes"] += 1

            if ate == "solicitada":
                continue
            if ate == "rejeitada":
                await frota_svc.rejeitar_solicitacao(
                    db, tenant_id=tenant_id, solicitacao_id=sol.id,
                    justificativa="Sem veículo disponível para a data solicitada.",
                )
                continue

            await frota_svc.aprovar_solicitacao(
                db, tenant_id=tenant_id, solicitacao_id=sol.id
            )
            if ate == "aprovada":
                continue

            # Veículo/motorista distintos por solicitação, para não colidir com
            # a regra de disponibilidade do serviço.
            placa = placas[(i + 2) % len(placas)]
            try:
                await frota_svc.designar_solicitacao(
                    db, tenant_id=tenant_id, solicitacao_id=sol.id,
                    id_usuario_designador=usuarios["frota_gestor"],
                    payload=SolicitacaoVeiculoDesignar(
                        id_veiculo=veiculos[placa],
                        id_motorista=motoristas[i % len(motoristas)] if precisa_mot else None,
                        observacoes_designacao="Designação automática do seed de demonstração.",
                    ),
                )
            except Exception as e:  # noqa: BLE001
                print(f"  ! designação de '{finalidade}' falhou: {e}")
                continue
            contagens["designacoes"] += 1

            km_ini = dict((p, k) for p, *_r, k in
                          ((v[0], v[-1]) for v in VEICULOS_FROTA)).get(placa, 0)
            await frota_svc.registrar_saida(
                db, tenant_id=tenant_id, solicitacao_id=sol.id,
                id_usuario_registro=usuarios["frota_gestor"],
                payload=SolicitacaoVeiculoRegistrarSaida(
                    km_saida=km_ini, observacoes_saida="Saída conferida na garagem."
                ),
            )
            if ate == "em_uso":
                continue

            await frota_svc.registrar_retorno(
                db, tenant_id=tenant_id, solicitacao_id=sol.id,
                id_usuario_registro=usuarios["frota_gestor"],
                payload=SolicitacaoVeiculoRegistrarRetorno(
                    km_retorno=km_ini + 180, observacoes_retorno="Veículo devolvido sem avarias."
                ),
            )
            contagens["viagens_concluidas"] += 1


# ---------------------------------------------------------------------------
# Transporte regulado
# ---------------------------------------------------------------------------


async def _apply_transporte(tenant_id: int, contagens: dict[str, int]) -> None:
    from ..schemas.transporte_regulado import (
        AlvaraCreate, PermissionarioCreate, VeiculoReguladoCreate,
    )
    from ..services import transporte_regulado as tr_svc

    hoje = date.today()

    async with _sessao(tenant_id) as db:
        permissionarios: list[int] = []
        for nome, cpf, tipo, situacao, cat in PERMISSIONARIOS:
            existe = (
                await db.execute(
                    text(
                        "SELECT id FROM transporte_regulado.permissionario WHERE tenant_id = :t "
                        "AND cpf = :c AND excluido = false"
                    ),
                    {"t": tenant_id, "c": cpf},
                )
            ).scalar_one_or_none()
            if existe is not None:
                permissionarios.append(existe)
                continue
            p = await tr_svc.criar_permissionario(
                db, tenant_id=tenant_id,
                payload=PermissionarioCreate(
                    nome=nome, cpf=cpf, tipo_servico=tipo, situacao=situacao,
                    cnh_numero=f"9{cpf[:10]}", cnh_categoria=cat,
                    cnh_validade=hoje + timedelta(days=540),
                    telefone="(88) 99999-0000",
                    email=f"{cpf}@{OPS_EMAIL_DOMAIN}",
                    numero_permissao=f"{DEMO_PREFIX}-PERM-{cpf[-4:]}",
                    data_inicio_permissao=hoje - timedelta(days=400),
                ),
            )
            permissionarios.append(p.id)
            contagens["permissionarios"] += 1

        for placa, marca, modelo, ano, categoria, perm_idx, capacidade in VEICULOS_REGULADOS:
            existe = (
                await db.execute(
                    text(
                        "SELECT id FROM transporte_regulado.veiculo WHERE tenant_id = :t "
                        "AND placa = :p AND excluido = false"
                    ),
                    {"t": tenant_id, "p": placa},
                )
            ).scalar_one_or_none()
            if existe is not None:
                continue
            try:
                await tr_svc.criar_veiculo(
                    db, tenant_id=tenant_id,
                    payload=VeiculoReguladoCreate(
                        id_permissionario=permissionarios[perm_idx], placa=placa,
                        marca=marca, modelo=modelo, ano_fabricacao=ano, ano_modelo=ano,
                        categoria=categoria, tipo_servico=PERMISSIONARIOS[perm_idx][2],
                        capacidade_passageiros=capacidade, tipo_combustivel="flex",
                        situacao="ativo", cor="Branco",
                    ),
                )
                contagens["veiculos_regulados"] += 1
            except Exception as e:  # noqa: BLE001
                print(f"  ! veículo regulado {placa} não criado: {e}")

        for sufixo, perm_idx, tipo, dias in ALVARAS:
            numero = f"{DEMO_PREFIX}-ALV-{sufixo}/{hoje.year}"
            existe = (
                await db.execute(
                    text(
                        "SELECT id FROM transporte_regulado.alvara WHERE tenant_id = :t "
                        "AND numero_alvara = :n AND excluido = false"
                    ),
                    {"t": tenant_id, "n": numero},
                )
            ).scalar_one_or_none()
            if existe is not None:
                continue
            validade = hoje + timedelta(days=dias) if dias is not None else None
            # Alvará vencido tem de começar antes de vencer — o schema valida
            # data_inicio <= data_validade.
            inicio = min(hoje - timedelta(days=365), validade) if validade else hoje - timedelta(days=365)
            try:
                await tr_svc.criar_alvara(
                    db, tenant_id=tenant_id,
                    payload=AlvaraCreate(
                        numero_alvara=numero, tipo_servico=tipo,
                        id_permissionario=permissionarios[perm_idx],
                        data_inicio=inicio, data_validade=validade,
                        observacoes="Alvará de demonstração.",
                    ),
                )
                contagens["alvaras"] += 1
            except Exception as e:  # noqa: BLE001
                print(f"  ! alvará {numero} não criado: {e}")


# ---------------------------------------------------------------------------
# Reset
# ---------------------------------------------------------------------------

# Ordem importa: filho antes do pai. Cada entrada é (rótulo, SQL).
# Ordem derivada do grafo real de FKs (pg_constraint), não de suposição.
# Dois pontos não óbvios:
#   - `parcela` e `movimentacao_conta` se referenciam mutuamente; a circularidade
#     se quebra zerando `parcela.id_movimentacao` antes de apagar qualquer um.
#   - `movimentacao_conta` das demo não tem descrição 'DEMO %' quando nasce de
#     `pagar_parcela`, então o filtro alcança também tudo o que pertence às
#     contas demo.
_DEBITOS_DEMO = ("SELECT id FROM pagamentos.debito "
                 "WHERE tenant_id = :t AND descricao LIKE 'DEMO %'")
_CONTAS_DEMO = ("SELECT id FROM pagamentos.conta_bancaria "
                "WHERE tenant_id = :t AND nome LIKE 'DEMO %'")

RESET_PAGAMENTOS = [
    ("conciliacoes", f"""
        DELETE FROM pagamentos.conciliacao WHERE tenant_id = :t
          AND (id_parcela IN (SELECT id FROM pagamentos.parcela
                              WHERE id_debito IN ({_DEBITOS_DEMO}))
               OR id_movimentacao IN (SELECT id FROM pagamentos.movimentacao_conta
                                      WHERE id_conta IN ({_CONTAS_DEMO})))"""),
    ("lancamentos", """
        DELETE FROM pagamentos.lancamento_extrato WHERE tenant_id = :t
          AND id_extrato IN (SELECT id FROM pagamentos.extrato
                             WHERE tenant_id = :t AND nome_arquivo LIKE 'demo-%')"""),
    ("extratos", """
        DELETE FROM pagamentos.extrato WHERE tenant_id = :t
          AND nome_arquivo LIKE 'demo-%'"""),
    # Lote de demonstração: o vínculo sai antes da parcela; o lote, depois do
    # vínculo. Só se apaga lote que ficou SEM parcela e que paga por conta de
    # demonstração — lote real com parcelas reais não é tocado.
    ("lote_parcelas", f"""
        DELETE FROM pagamentos.lote_pagamento_parcela WHERE tenant_id = :t
          AND id_parcela IN (SELECT id FROM pagamentos.parcela
                             WHERE id_debito IN ({_DEBITOS_DEMO}))"""),
    ("lotes", f"""
        DELETE FROM pagamentos.lote_pagamento l WHERE l.tenant_id = :t
          AND l.id_conta_pagadora IN ({_CONTAS_DEMO})
          AND NOT EXISTS (SELECT 1 FROM pagamentos.lote_pagamento_parcela lp
                          WHERE lp.id_lote = l.id)"""),
    ("retencoes", f"""
        DELETE FROM pagamentos.retencao WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("checklist_marcas", f"""
        DELETE FROM pagamentos.debito_checklist_marca WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("historico_debitos", f"""
        DELETE FROM pagamentos.debito_historico WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    # F2 (migration 0105): pedido_ajuste/anexo_debito/debito_versao têm FK
    # para debito.id. `solicitar_ajuste` (Task 3) passou a criar `pedido_ajuste`
    # de verdade — sem estes três, o DELETE de "debitos" abaixo falha
    # silenciosamente (savepoint por bloco) e o débito sobrevive ao reset,
    # o que depois quebra também o DELETE de "usuarios_ops" em RESET_USUARIOS
    # (debito.id_usuario_solicitante ainda aponta pro usuário).
    # F3 (migration 0107): posicao_cronologica/excecao_cronologica também têm
    # FK para debito.id — `confirmar_liquidacao` (Task 2) passou a criar
    # `posicao_cronologica` de verdade. Mesma armadilha do comentário acima:
    # sem isso o DELETE de "debitos" falha em silêncio (savepoint por bloco).
    ("posicoes_cronologicas", f"""
        DELETE FROM pagamentos.posicao_cronologica WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("excecoes_cronologicas", f"""
        DELETE FROM pagamentos.excecao_cronologica WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("anexos_debito", f"""
        DELETE FROM pagamentos.anexo_debito WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("versoes_debito", f"""
        DELETE FROM pagamentos.debito_versao WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("pedidos_ajuste", f"""
        DELETE FROM pagamentos.pedido_ajuste WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("ordem_pagamento_debito", f"""
        DELETE FROM pagamentos.ordem_pagamento_debito WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("parcelas_desvinculadas", f"""
        UPDATE pagamentos.parcela SET id_movimentacao = NULL
         WHERE tenant_id = :t AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("movimentacoes", f"""
        DELETE FROM pagamentos.movimentacao_conta WHERE tenant_id = :t
          AND (descricao LIKE 'DEMO %' OR id_conta IN ({_CONTAS_DEMO})
               OR id_debito IN ({_DEBITOS_DEMO}))"""),
    ("parcelas", f"""
        DELETE FROM pagamentos.parcela WHERE tenant_id = :t
          AND id_debito IN ({_DEBITOS_DEMO})"""),
    ("ordens_pagamento", """
        DELETE FROM pagamentos.ordem_pagamento WHERE tenant_id = :t
          AND NOT EXISTS (SELECT 1 FROM pagamentos.ordem_pagamento_debito od
                          WHERE od.id_ordem = pagamentos.ordem_pagamento.id)"""),
    ("debitos", """
        DELETE FROM pagamentos.debito WHERE tenant_id = :t
          AND descricao LIKE 'DEMO %'"""),
    ("saldo_historico", f"""
        DELETE FROM pagamentos.saldo_historico WHERE tenant_id = :t
          AND id_conta IN ({_CONTAS_DEMO})"""),
    ("bloqueios_saldo", f"""
        DELETE FROM pagamentos.bloqueio_saldo WHERE tenant_id = :t
          AND id_conta IN ({_CONTAS_DEMO})"""),
    ("conta_fonte_historico", f"""
        DELETE FROM pagamentos.conta_fonte_historico WHERE tenant_id = :t
          AND id_conta IN ({_CONTAS_DEMO})"""),
    ("checklist_itens", """
        DELETE FROM pagamentos.checklist_item WHERE tenant_id = :t
          AND descricao LIKE 'DEMO %'"""),
    ("alcadas", """
        DELETE FROM pagamentos.alcada WHERE tenant_id = :t
          AND id_usuario IN (SELECT id FROM utils.usuario WHERE tenant_id = :t
                             AND email LIKE '%@ops.demo.test')"""),
    ("contratos", """
        DELETE FROM pagamentos.contrato WHERE tenant_id = :t
          AND numero LIKE 'DEMO-%'"""),
    ("fornecedor_historico", """
        DELETE FROM pagamentos.fornecedor_situacao_historico WHERE tenant_id = :t
          AND id_fornecedor IN (SELECT id FROM pagamentos.fornecedor
                                WHERE tenant_id = :t AND cnpj_cpf LIKE '99%')"""),
    ("fornecedores", """
        DELETE FROM pagamentos.fornecedor WHERE tenant_id = :t
          AND cnpj_cpf LIKE '99%'"""),
    ("contas", """
        DELETE FROM pagamentos.conta_bancaria WHERE tenant_id = :t
          AND nome LIKE 'DEMO %'"""),
    # SI-115: só as receitas que o seed lançou (pelo tesoureiro de
    # demonstração) — as que a prefeitura lançou de verdade ficam.
    ("receitas_indices", """
        DELETE FROM pagamentos.receita_indice WHERE tenant_id = :t
          AND id_usuario IN (SELECT id FROM utils.usuario
                             WHERE tenant_id = :t AND email LIKE '%@ops.demo.test')"""),
    ("fontes", """
        DELETE FROM pagamentos.fonte_recursos WHERE tenant_id = :t
          AND codigo LIKE 'DEMO-%'"""),
    ("naturezas", """
        DELETE FROM pagamentos.natureza_despesa WHERE tenant_id = :t
          AND codigo LIKE 'DEMO-%'"""),
]

RESET_FROTA = [
    ("solicitacoes", """
        DELETE FROM frota.solicitacao_veiculo WHERE tenant_id = :t
          AND finalidade LIKE 'DEMO %'"""),
    ("motoristas", """
        DELETE FROM frota.motorista WHERE tenant_id = :t AND cpf LIKE '998%'"""),
    ("veiculos", """
        DELETE FROM frota.veiculo WHERE tenant_id = :t AND placa LIKE 'DMO%'"""),
]

RESET_TRANSPORTE = [
    ("alvara_veiculos", """
        DELETE FROM transporte_regulado.alvara_veiculo WHERE tenant_id = :t
          AND id_alvara IN (SELECT id FROM transporte_regulado.alvara WHERE tenant_id = :t
                            AND numero_alvara LIKE 'DEMO-ALV-%')"""),
    ("alvara_responsaveis", """
        DELETE FROM transporte_regulado.alvara_responsavel WHERE tenant_id = :t
          AND id_alvara IN (SELECT id FROM transporte_regulado.alvara WHERE tenant_id = :t
                            AND numero_alvara LIKE 'DEMO-ALV-%')"""),
    ("alvara_auditoria", """
        DELETE FROM transporte_regulado.alvara_auditoria WHERE tenant_id = :t
          AND id_alvara IN (SELECT id FROM transporte_regulado.alvara WHERE tenant_id = :t
                            AND numero_alvara LIKE 'DEMO-ALV-%')"""),
    ("alvaras", """
        DELETE FROM transporte_regulado.alvara WHERE tenant_id = :t
          AND numero_alvara LIKE 'DEMO-ALV-%'"""),
    ("veiculos_regulados", """
        DELETE FROM transporte_regulado.veiculo WHERE tenant_id = :t
          AND placa LIKE 'DMR%'"""),
    ("permissionarios", """
        DELETE FROM transporte_regulado.permissionario WHERE tenant_id = :t
          AND cpf LIKE '997%'"""),
]

RESET_USUARIOS = [
    # usuario_grupo referencia grupo E usuario — tem que sair antes dos dois.
    ("usuario_grupo_demo", """
        DELETE FROM utils.usuario_grupo WHERE tenant_id = :t
          AND id_grupo IN (SELECT id FROM utils.grupo WHERE tenant_id = :t
                           AND grupo LIKE 'Demo — %')"""),
    ("grupo_transacao_demo", """
        DELETE FROM utils.grupo_transacao WHERE tenant_id = :t
          AND id_grupo IN (SELECT id FROM utils.grupo WHERE tenant_id = :t
                           AND grupo LIKE 'Demo — %')"""),
    ("grupos_demo", """
        DELETE FROM utils.grupo WHERE tenant_id = :t
          AND grupo LIKE 'Demo — %'"""),
    # F2 (Task 3): `solicitar_ajuste` passou a gravar `audit.log`, e o
    # ator dos atos da pasta pagamentos é um usuário `@ops.demo.test` — sem
    # apagar a trilha antes, "usuarios_ops" abaixo esbarra em
    # audit_log_id_usuario_fkey e falha silenciosamente (savepoint por
    # bloco), deixando os usuários de demonstração para trás.
    # Mesmo problema, mesma causa: o rito de pagamentos passou a notificar
    # (`services/pagamentos_notificacoes.py`), e quem usa a demonstração pela
    # tela gera linhas de `notificacao` para os usuários `@ops.demo.test`.
    ("notificacoes_demo", """
        DELETE FROM aprimora_py.notificacao WHERE tenant_id = :t
          AND id_usuario IN (SELECT id FROM utils.usuario WHERE tenant_id = :t
                             AND email LIKE '%@ops.demo.test')"""),
    ("notificacao_preferencias_demo", """
        DELETE FROM aprimora_py.notificacao_preferencia_evento WHERE tenant_id = :t
          AND id_usuario IN (SELECT id FROM utils.usuario WHERE tenant_id = :t
                             AND email LIKE '%@ops.demo.test')"""),
    ("audit_log_demo", """
        DELETE FROM aprimora_py.audit_log WHERE tenant_id = :t
          AND id_usuario IN (SELECT id FROM utils.usuario WHERE tenant_id = :t
                             AND email LIKE '%@ops.demo.test')"""),
    ("usuarios_ops", """
        DELETE FROM utils.usuario WHERE tenant_id = :t
          AND email LIKE '%@ops.demo.test'"""),
]


async def _executar_reset(
    db: AsyncSession, tenant_id: int, blocos: list[tuple[str, str]],
    contagens: dict[str, int],
) -> None:
    for rotulo, sql in blocos:
        # SAVEPOINT por statement. Sem isso, um erro isolado (FK inesperada,
        # tabela ausente) faz rollback da transação inteira e desfaz tudo o que
        # já tinha sido apagado — o reset reportava sucesso sem ter apagado.
        try:
            async with db.begin_nested():
                res = await db.execute(text(sql), {"t": tenant_id})
                contagens[rotulo] = contagens.get(rotulo, 0) + (res.rowcount or 0)
        except Exception as e:  # noqa: BLE001 — um bloco não deve abortar o reset
            primeira_linha = str(e).splitlines()[0][:180]
            print(f"  ! reset '{rotulo}': {type(e).__name__}: {primeira_linha}")


# ---------------------------------------------------------------------------
# Comandos
# ---------------------------------------------------------------------------


def _modulos_selecionados(args: argparse.Namespace) -> tuple[str, ...]:
    return MODULOS if args.modulo == "todos" else (args.modulo,)


async def _apply(args: argparse.Namespace) -> int:
    _guard_tenant_slug(args.tenant, args.allow_non_demo)
    async with SessionLocal() as db:
        tid = await _tenant_id(db, args.tenant)

    contagens: dict[str, int] = {
        k: 0 for k in (
            "usuarios_criados", "naturezas", "fontes", "contas", "fornecedores",
            "contratos", "alcadas", "checklist_itens", "movimentacoes", "debitos",
            "ordens_pagamento", "parcelas_liberadas", "retencoes", "lotes_enviados",
            "parcelas_pagas", "receitas_indices",
            "extratos", "veiculos_frota",
            "motoristas", "solicitacoes", "designacoes", "viagens_concluidas",
            "permissionarios", "veiculos_regulados", "alvaras",
        )
    }
    selecionados = _modulos_selecionados(args)
    if "pagamentos" in selecionados:
        await _apply_pagamentos(tid, contagens)
    if "frota" in selecionados:
        await _apply_frota(tid, contagens)
    if "transporte" in selecionados:
        await _apply_transporte(tid, contagens)
    if "protocolo" in selecionados:
        await _apply_protocolo(tid, contagens)

    _resumo("APPLY", args.tenant, tid, contagens, selecionados)
    return 0


async def _reset(args: argparse.Namespace) -> int:
    _guard_tenant_slug(args.tenant, args.allow_non_demo)
    contagens: dict[str, int] = {}
    selecionados = _modulos_selecionados(args)
    async with SessionLocal() as db:
        tid = await _tenant_id(db, args.tenant)
    async with _sessao(tid) as db:
        if "pagamentos" in selecionados:
            await _executar_reset(db, tid, RESET_PAGAMENTOS, contagens)
        if "frota" in selecionados:
            await _executar_reset(db, tid, RESET_FROTA, contagens)
        if "transporte" in selecionados:
            await _executar_reset(db, tid, RESET_TRANSPORTE, contagens)
        # Usuários por último: os débitos e as solicitações apontam para eles.
        if set(selecionados) == set(MODULOS):
            await _executar_reset(db, tid, RESET_USUARIOS, contagens)
        await db.commit()

    _resumo("RESET", args.tenant, tid, contagens, selecionados)
    return 0


async def _status(args: argparse.Namespace) -> int:
    _guard_tenant_slug(args.tenant, allow_non_demo=True)  # status não muda nada
    async with SessionLocal() as db:
        tid = await _tenant_id(db, args.tenant)
    consultas = [
        ("Fornecedores demo", "SELECT count(*) FROM pagamentos.fornecedor "
                              "WHERE tenant_id=:t AND cnpj_cpf LIKE '99%' AND excluido=false"),
        ("Contas demo", "SELECT count(*) FROM pagamentos.conta_bancaria "
                        "WHERE tenant_id=:t AND nome LIKE 'DEMO %' AND excluido=false"),
        ("Débitos demo", "SELECT count(*) FROM pagamentos.debito "
                         "WHERE tenant_id=:t AND descricao LIKE 'DEMO %' AND excluido=false"),
        ("Extratos demo", "SELECT count(*) FROM pagamentos.extrato "
                          "WHERE tenant_id=:t AND nome_arquivo LIKE 'demo-%' AND excluido=false"),
        ("Veículos de frota demo", "SELECT count(*) FROM frota.veiculo "
                                   "WHERE tenant_id=:t AND placa LIKE 'DMO%' AND excluido=false"),
        ("Solicitações demo", "SELECT count(*) FROM frota.solicitacao_veiculo "
                              "WHERE tenant_id=:t AND finalidade LIKE 'DEMO %' AND excluido=false"),
        ("Permissionários demo", "SELECT count(*) FROM transporte_regulado.permissionario "
                                 "WHERE tenant_id=:t AND cpf LIKE '997%' AND excluido=false"),
        ("Alvarás demo", "SELECT count(*) FROM transporte_regulado.alvara "
                         "WHERE tenant_id=:t AND numero_alvara LIKE 'DEMO-ALV-%' AND excluido=false"),
    ]
    print()
    print("=" * 62)
    print(f"STATUS SEED OPERACIONAL — tenant '{args.tenant}' (id={tid})")
    print("=" * 62)
    async with _sessao(tid) as db:
        for rotulo, sql in consultas:
            try:
                n = (await db.execute(text(sql), {"t": tid})).scalar_one()
            except Exception as e:  # noqa: BLE001
                n = f"erro: {e}"
                await db.rollback()
            print(f"  {rotulo:28} {n}")
    print("=" * 62)
    print()
    return 0


def _resumo(acao: str, slug: str, tid: int, contagens: dict[str, Any],
            selecionados: tuple[str, ...]) -> None:
    print()
    print("=" * 62)
    print(f"SEED OPERACIONAL {acao} — tenant '{slug}' (id={tid})")
    print(f"módulos: {', '.join(selecionados)}")
    print("=" * 62)
    for k, v in contagens.items():
        print(f"  {k}: {v}")
    print("=" * 62)
    if acao == "APPLY":
        print()
        print(f"Usuários operacionais (senha {OPS_PASSWORD}):")
        for _chave, nome, email_local, cargo in (
            USUARIOS_PAGAMENTOS + USUARIOS_OPERACAO + USUARIOS_PROTOCOLO
        ):
            print(f"  {email_local}@{OPS_EMAIL_DOMAIN:22} {nome} — {cargo}")
        print()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="app.cli.seed_demo_operacional", description=__doc__
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    def _args_comuns(p: argparse.ArgumentParser) -> None:
        p.add_argument("--tenant", required=True, help="slug do tenant alvo")
        p.add_argument(
            "--allow-non-demo", action="store_true",
            help="destrava slugs que não começam com 'demo'",
        )
        p.add_argument(
            "--modulo", choices=(*MODULOS, "todos"), default="todos",
            help="limita a um módulo (padrão: todos)",
        )

    p_status = sub.add_parser("status", help="Mostra o que já existe")
    _args_comuns(p_status)
    p_status.set_defaults(fn=_status)

    p_apply = sub.add_parser("apply", help="Cria os dados (idempotente)")
    _args_comuns(p_apply)
    p_apply.set_defaults(fn=_apply)

    p_reset = sub.add_parser("reset", help="Remove os dados demo dos módulos")
    _args_comuns(p_reset)
    p_reset.set_defaults(fn=_reset)

    args = parser.parse_args(argv)
    return asyncio.run(args.fn(args))


if __name__ == "__main__":
    sys.exit(main())
