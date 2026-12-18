"""Relógio único da fronteira de plataforma — SEC-01A.

Existe por um defeito que não dá erro em lugar nenhum quando acontece.

As colunas de vigência de `aprimora_py.platform_principal` são
`TIMESTAMP WITHOUT TIME ZONE`. Se o default do servidor gravasse `NOW()` (hora
LOCAL do Postgres) e o código gravasse UTC, a mesma coluna passaria a conter
dois relógios. Num host com fuso à frente de UTC, uma linha criada por SQL cru
nasceria com `valid_from` no futuro; `PlatformPrincipal.vigente_em()` devolveria
`False`; e o sintoma seria **um operador cadastrado que não consegue operar**,
sem exceção, sem log e sem nada para procurar. Em dev o Postgres está em UTC,
então isso nunca apareceria aqui — só no ambiente que importa.

A escolha, então, é explícita nos dois lados:

- no banco, `server_default = (NOW() AT TIME ZONE 'utc')` (migration 0076);
- no Python, `agora_utc()`.

**UTC ingênuo**, e não `datetime.now(UTC)` direto, porque a coluna não guarda
offset: entregar um datetime *aware* ao asyncpg para uma coluna sem timezone é
erro em tempo de execução. `.replace(tzinfo=None)` depois de converter para UTC
é o formato que a coluna aceita — e `datetime.utcnow()`, além de depreciado,
esconde essa decisão em vez de declará-la.
"""
from __future__ import annotations

from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

# O fuso da prefeitura. Sobral e Itaitinga são do Ceará: America/Fortaleza é
# UTC-3 o ano todo, sem horário de verão — o mesmo que Brasília hoje.
FUSO_BRASILIA = ZoneInfo("America/Fortaleza")


def agora_utc() -> datetime:
    """Instante atual em UTC, sem `tzinfo` — o formato de `TIMESTAMP` sem fuso."""
    return datetime.now(UTC).replace(tzinfo=None)


def utc_ingenuo(dt: datetime | None) -> datetime | None:
    """Instante recebido da API → UTC sem `tzinfo`, o formato da coluna (SI-41).

    Com fuso (`2026-12-10T00:00:00-03:00`, `…Z`): converte para UTC. Sem fuso:
    fica como veio — é o contrato antigo (o valor já é UTC), mantido para não
    mudar o resultado de quem ainda manda hora sem fuso.
    """
    if dt is None or dt.tzinfo is None:
        return dt
    return dt.astimezone(UTC).replace(tzinfo=None)


def hoje_brasilia() -> date:
    """O dia de hoje em Brasília (SI-101).

    `date.today()` e `agora_utc().date()` dão o dia do RELÓGIO DO CONTAINER,
    que roda em UTC: das 21h à meia-noite de Brasília eles já respondem
    amanhã — prazo que vence "hoje" aparece vencido, data padrão de registro
    sai com o dia seguinte. Todo "hoje" do backend vem daqui.

    Lê `agora_utc()` deste módulo em tempo de chamada, para que um teste
    possa congelar o relógio num lugar só.
    """
    return dia_brasilia(agora_utc())


def dia_brasilia(instante: datetime) -> date:
    """O dia, em Brasília, de um instante guardado em UTC sem `tzinfo`.

    `instante.date()` daria o dia de Londres: o que acontece depois das 21h
    cairia no dia seguinte. Com `tzinfo`, converte pelo fuso que traz.
    """
    if instante.tzinfo is None:
        instante = instante.replace(tzinfo=UTC)
    return instante.astimezone(FUSO_BRASILIA).date()


def inicio_do_dia_utc(dia: date) -> datetime:
    """Meia-noite de `dia` em Brasília, como UTC sem `tzinfo` (o formato da coluna).

    Para comparar um DIA local com coluna que guarda instante em UTC.
    """
    return (
        datetime.combine(dia, time.min, tzinfo=FUSO_BRASILIA)
        .astimezone(UTC)
        .replace(tzinfo=None)
    )
