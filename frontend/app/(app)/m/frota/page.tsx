"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  Car,
  ClipboardCheck,
  ClipboardList,
  Fuel,
  IdCard,
  MapPinned,
  Truck,
  Workflow,
  Wrench,
} from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/ui/page-header";
import { SetaClique, SinalClique } from "@/components/ui/sinal-clique";
import { api } from "@/lib/api";

const CARDS = [
  {
    href: "/m/frota/veiculos",
    icon: Car,
    title: "Veículos",
    desc: "Cadastro da frota própria: placa, documentação, situação, posse e unidade responsável.",
  },
  {
    href: "/m/frota/motoristas",
    icon: IdCard,
    title: "Motoristas",
    desc: "Cadastro de condutores: CPF, CNH (categoria e validade), lotação e situação.",
  },
  {
    href: "/m/frota/solicitacoes",
    icon: ClipboardList,
    title: "Solicitações de veículo",
    desc: "Pedidos de uso de veículo: finalidade, destino, datas previstas e fluxo de aprovação.",
  },
  {
    href: "/m/frota/manutencoes",
    icon: Wrench,
    title: "Manutenções",
    desc: "Manutenções preventivas e corretivas: abertura, andamento, conclusão e custos.",
  },
  {
    href: "/m/frota/abastecimentos",
    icon: Fuel,
    title: "Abastecimentos",
    desc: "Registro de abastecimentos: litros, valor, quilometragem, posto e indicadores.",
  },
  {
    href: "/m/frota/vistorias",
    icon: ClipboardCheck,
    title: "Vistorias",
    desc: "Checklist interno de vistoria: saída, retorno e periódica, com resultado e itens.",
  },
  {
    href: "/m/frota/ocorrencias",
    icon: AlertOctagon,
    title: "Ocorrências",
    desc: "Avarias, multas, sinistros e uso indevido: gravidade, tratamento e resolução.",
  },
  {
    href: "/m/frota/mapa",
    icon: MapPinned,
    title: "Mapa da frota",
    desc: "Última posição e trajeto dos veículos no mapa do município.",
  },
  {
    href: "/m/frota/relatorios",
    icon: BarChart3,
    title: "Visão gerencial",
    desc: "Indicadores consolidados: veículos, solicitações, pendências e abastecimentos.",
  },
  // Saiu do menu lateral (menu único, 2026-11-05): mora aqui, como as demais
  // telas do módulo que não são de trabalho diário.
  {
    href: "/m/frota/fluxo",
    icon: Workflow,
    title: "Fluxo do processo",
    desc: "O caminho de uma solicitação de veículo, do pedido ao retorno, com as quantidades em cada etapa.",
  },
];

export default function FrotaHubPage() {
  const alertasQ = useQuery({
    queryKey: ["frota-documentos-alertas"],
    queryFn: () => api.documentosVeiculo.alertas(30),
  });
  const vencidos = alertasQ.data?.vencidos.length ?? 0;
  const aVencer = alertasQ.data?.a_vencer.length ?? 0;
  const temAlerta = vencidos + aVencer > 0;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Truck}
        title="Frota Pública"
        description="Gestão da frota própria do município."
      />

      {temAlerta && (
        <Link
          href="/m/frota/veiculos"
          className="group flex items-center gap-3 rounded-lg border border-warning-soft bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground transition-opacity hover:opacity-90"
        >
          <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>
            <strong>{vencidos}</strong> documento(s) vencido(s) e{" "}
            <strong>{aVencer}</strong> a vencer nos próximos 30 dias. Acesse os veículos
            para regularizar.
          </span>
          <SetaClique className="ml-auto" />
        </Link>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((c) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.href}
              href={c.href}
              className="group flex flex-col rounded-card border border-border bg-surface-1 p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-base ease-out-expo hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md motion-reduce:hover:translate-y-0"
            >
              <div className="mb-3 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand transition-colors duration-fast group-hover:bg-brand group-hover:text-primary-foreground">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="font-semibold text-foreground">{c.title}</h2>
              <p className="mt-1 text-sm text-foreground-muted">{c.desc}</p>
              <div className="mt-auto pt-3"><SinalClique>Abrir</SinalClique></div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
