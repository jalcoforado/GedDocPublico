"""Pedir prioridade à tesouraria (SI-109).

O que importa (o "pronto quando" do card):

- pedir grava o pedido e a linha PRIORIDADE_PEDIDA no histórico, SEM o texto,
  e avisa a tesouraria (quem tem `pagamento_pagar`), com a mensagem;
- a mensagem não sai para quem não é da tesouraria nem quem pediu: nem no
  card "Autorizado e não pago", nem no detalhe do débito (histórico incluso);
- pedir duas vezes não duplica (nem pedido, nem histórico, nem aviso);
- só despesa autorizada e não paga; só quem autoriza pede;
- a marca aparece na fila de liberação (A_PAGAR) e na Central da tesouraria
  (LIBERADA), e a despesa com pedido sobe para o topo.

Pela porta HTTP e com usuários COMUNS (o bypass de super-usuário esconderia
justamente a regra da mensagem).
"""
from __future__ import annotations

import pytest
from sqlalchemy import text

from tests.test_pagamentos_f3_elegibilidade import _aprovar, _base, _debito_ate_autoridade, _provisionar, _sm
from tests.test_pagamentos_f4_retencao import _get, _post, _usuario_com
from tests.test_pagamentos_topo_visao_geral_http import TOPO, _limpar_topo

DEBITOS = "/api/v2/pagamentos/debitos"
LIBERACAO = "/api/v2/pagamentos/liberacao/fila"
ELEGIVEIS = "/api/v2/pagamentos/lotes/elegiveis"
MENSAGEM = "Fornecedor de merenda ameaça parar a entrega; pagar esta semana."


async def _contar(engine, sql: str, **params) -> int:
    async with _sm(engine)() as s:
        return int((await s.execute(text(sql), params)).scalar_one())


@pytest.mark.asyncio
async def test_http_pedir_prioridade_marca_avisa_e_esconde_a_mensagem(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        forn, nat, fonte, conta, sec = await _base(admin_engine, t.id, saldo_inicial="50000.00")
        # Três despesas autorizadas e não pagas, e uma ainda na autoridade.
        autorizados = []
        for valor in ("900.00", "800.00", "700.00"):
            d, autoridade = await _debito_ate_autoridade(
                admin_engine, t.id, forn, nat, fonte, conta, sec, valor=valor)
            autorizados.append(await _aprovar(admin_engine, t.id, d, autoridade, conta))
        a_pagar, liberada, sem_pedido = autorizados
        nao_autorizada, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn, nat, fonte, conta, sec, valor="100.00")
        # `liberada` e `sem_pedido` já estão na tesouraria; `sem_pedido` vence
        # antes, então sem a prioridade ela viria primeiro.
        async with _sm(admin_engine)() as s:
            await s.execute(text(
                "UPDATE pagamentos.parcela SET status='LIBERADA' WHERE id_debito IN (:a, :b)"),
                {"a": liberada.id, "b": sem_pedido.id})
            await s.execute(text(
                "UPDATE pagamentos.parcela SET vencimento='2026-07-01' WHERE id_debito=:d"),
                {"d": sem_pedido.id})
            await s.commit()

        prefeito = await _usuario_com(admin_engine, t.id, ["pagamento_autorizar"])
        tesoureiro = await _usuario_com(admin_engine, t.id, ["pagamento_pagar"])
        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        async def get(quem, caminho):
            r = await _get(admin_engine, t.id, t.slug, quem, caminho)
            assert r.status_code == 200, (caminho, r.text)
            return r

        async def pedir(quem, debito_id, mensagem=MENSAGEM):
            return await _post(admin_engine, t.id, t.slug, quem,
                               f"{DEBITOS}/{debito_id}/prioridade", {"mensagem": mensagem})

        # ------------------------------------------------ quem pode e quando
        assert (await pedir(auditor, a_pagar.id)).status_code == 403
        assert (await pedir(tesoureiro, a_pagar.id)).status_code == 403
        r = await pedir(prefeito, nao_autorizada.id)
        assert r.status_code == 409, r.text

        detalhe = (await get(prefeito, f"{DEBITOS}/{a_pagar.id}")).json()
        assert detalhe["prioridade"] is None and detalhe["pode_pedir_prioridade"] is True
        assert (await get(auditor, f"{DEBITOS}/{a_pagar.id}")).json()["pode_pedir_prioridade"] is False

        # ------------------------------------------------ pedir (e pedir de novo)
        r = await pedir(prefeito, a_pagar.id)
        assert r.status_code == 201, r.text
        assert r.json()["mensagem"] == MENSAGEM  # quem pediu lê o que escreveu
        primeiro = r.json()["pedida_em"]
        r = await pedir(prefeito, a_pagar.id, mensagem="outra mensagem")
        assert r.status_code == 200, r.text
        assert r.json()["pedida_em"] == primeiro and r.json()["mensagem"] == MENSAGEM
        assert (await pedir(prefeito, liberada.id)).status_code == 201

        assert await _contar(
            admin_engine, "SELECT count(*) FROM pagamentos.pedido_prioridade "
            "WHERE tenant_id=:t AND id_debito=:d", t=t.id, d=a_pagar.id) == 1
        assert await _contar(
            admin_engine, "SELECT count(*) FROM pagamentos.debito_historico WHERE tenant_id=:t "
            "AND id_debito=:d AND acao='PRIORIDADE_PEDIDA' AND justificativa IS NULL",
            t=t.id, d=a_pagar.id) == 1

        # A tesouraria recebe um aviso por despesa, com a mensagem; ninguém mais.
        assert await _contar(
            admin_engine, "SELECT count(*) FROM aprimora_py.notificacao WHERE tenant_id=:t "
            "AND id_usuario=:u AND mensagem LIKE :m", t=t.id, u=tesoureiro,
            m=f"%#{a_pagar.id}%{MENSAGEM}%") == 1
        assert await _contar(
            admin_engine, "SELECT count(*) FROM aprimora_py.notificacao WHERE tenant_id=:t "
            "AND id_usuario=:u", t=t.id, u=tesoureiro) == 2
        assert await _contar(
            admin_engine, "SELECT count(*) FROM aprimora_py.notificacao WHERE tenant_id=:t "
            "AND id_usuario IN (:a, :p)", t=t.id, a=auditor, p=prefeito) == 0

        # ------------------------------------------------ a mensagem só para quem pode
        r = await get(auditor, TOPO)
        assert MENSAGEM not in r.text
        marcas = {i["id_debito"]: i["prioridade"] for i in r.json()["autorizado_nao_pago"]}
        assert marcas[sem_pedido.id] is None
        assert marcas[a_pagar.id]["tem_mensagem"] is True
        assert marcas[a_pagar.id]["mensagem"] is None
        assert marcas[a_pagar.id]["id_usuario"] == prefeito

        r = await get(auditor, f"{DEBITOS}/{a_pagar.id}")
        assert MENSAGEM not in r.text  # nem no histórico
        assert "PRIORIDADE_PEDIDA" in {h["acao"] for h in r.json()["historico"]}
        assert r.json()["prioridade"]["mensagem"] is None

        r = await get(tesoureiro, f"{DEBITOS}/{a_pagar.id}")
        assert r.json()["prioridade"]["mensagem"] == MENSAGEM
        r = await get(prefeito, TOPO)
        assert {i["id_debito"]: (i["prioridade"] or {}).get("mensagem")
                for i in r.json()["autorizado_nao_pago"]}[a_pagar.id] == MENSAGEM

        # ------------------------------------------------ marca nas filas
        lib = (await get(prefeito, LIBERACAO)).json()
        parcelas = [p for g in lib for p in g["parcelas"]]
        assert {p["id_debito"] for p in parcelas} == {a_pagar.id}
        assert parcelas[0]["prioridade"]["mensagem"] == MENSAGEM

        eleg = (await get(tesoureiro, f"{ELEGIVEIS}?id_conta_pagadora={conta.id}")).json()
        assert [e["id_debito"] for e in eleg] == [liberada.id, sem_pedido.id]
        assert eleg[0]["prioridade"]["mensagem"] == MENSAGEM
        assert eleg[1]["prioridade"] is None
        # Sem conta (a tela abre em "Todas as contas"): cada parcela diz a
        # conta pagadora dela, e a prioridade continua no topo.
        todas = [e for e in (await get(tesoureiro, ELEGIVEIS)).json()
                 if e["id_debito"] in {liberada.id, sem_pedido.id}]
        assert [e["id_debito"] for e in todas] == [liberada.id, sem_pedido.id]
        assert {e["id_conta_pagadora"] for e in todas} == {conta.id}
    finally:
        await _limpar_topo(admin_engine, t.id)
