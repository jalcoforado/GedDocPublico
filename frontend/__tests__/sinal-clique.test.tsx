/**
 * SI-110 — o sinal de "clique aqui": aparece onde o clique funciona, não
 * aparece onde não funciona, e a moldura do gráfico o esconde quando vazia.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BarraSegmentada, CartaoTendencia, QuadroGrafico } from "@/components/home/graficos";
import { GraficoCard } from "@/components/ui/grafico-card";
import { KpiCard } from "@/components/ui/kpi-card";
import { SinalClique } from "@/components/ui/sinal-clique";
import { Wallet } from "lucide-react";

const sinais = (c: HTMLElement) => c.querySelectorAll("[data-sinal-clique]");

describe("sinal de clique (SI-110)", () => {
  it("KpiCard: só o clicável mostra o sinal e reage ao mouse", () => {
    const parado = render(<KpiCard label="Litros" value="10" />).container;
    expect(sinais(parado)).toHaveLength(0);
    expect(parado.innerHTML).not.toContain("hover:-translate-y");

    const clicavel = render(<KpiCard label="Saldo" value="10" aoAbrir={() => {}} />).container;
    expect(sinais(clicavel)).toHaveLength(1);
    expect(clicavel.innerHTML).toContain("hover:-translate-y");
  });

  it("CartaoTendencia: sem destino, sem sinal", () => {
    expect(sinais(render(<CartaoTendencia rotulo="A" valor="1" icone={Wallet} />).container)).toHaveLength(0);
    expect(sinais(render(<CartaoTendencia rotulo="B" valor="1" icone={Wallet} href="/x" />).container)).toHaveLength(1);
  });

  it("gráfico: o sinal diz o que o clique faz, e some quando não há dado", () => {
    const sinal = <SinalClique acao="filtrar">Clique nas barras para filtrar o painel</SinalClique>;
    const { rerender } = render(<GraficoCard titulo="G" sinal={sinal} />);
    expect(screen.getByText("Clique nas barras para filtrar o painel")).toBeInTheDocument();
    rerender(<GraficoCard titulo="G" sinal={sinal} vazio />);
    expect(screen.queryByText("Clique nas barras para filtrar o painel")).toBeNull();
    expect(sinais(render(<QuadroGrafico pergunta="Q">x</QuadroGrafico>).container)).toHaveLength(0);
  });

  it("legenda da faixa: seta só na situação que abre uma lista", () => {
    const { container } = render(
      <BarraSegmentada
        unidade={["item", "itens"]}
        segmentos={[
          { rotulo: "Com lista", valor: 2, cor: "red", href: "/x" },
          { rotulo: "Vazia", valor: 0, cor: "red", href: "/x" },
          { rotulo: "Sem lista", valor: 1, cor: "red" },
        ]}
      />,
    );
    expect(sinais(container)).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Com lista/ }).querySelector("[data-sinal-clique]")).not.toBeNull();
  });
});

/** O `activeBar` do recharts muda a barra de camada ao destacá-la: no toque, o
 *  elemento some entre o apertar e o soltar, e o clique não acontece. */
describe("barra que se clica (SI-110)", () => {
  it("não usa activeBar, que engole o toque", () => {
    const arquivos = ["app", "components"].flatMap((d) =>
      readdirSync(join(process.cwd(), d), { recursive: true, encoding: "utf8" })
        .filter((f) => f.endsWith(".tsx") && !f.includes("__tests__"))
        .map((f) => join(process.cwd(), d, f)),
    );
    const barras = arquivos.flatMap((f) =>
      readFileSync(f, "utf8")
        .split(/<Bar\s/)
        .slice(1)
        .map((b) => ({ f, props: b.split(/<\w/)[0] })),
    );
    const clicaveis = barras.filter((b) => b.props.includes("onClick="));
    expect(clicaveis.length).toBeGreaterThan(0);
    expect(clicaveis.filter((b) => b.props.includes("activeBar")).map((b) => b.f)).toEqual([]);
    expect(clicaveis.filter((b) => !b.props.includes('className="barra-clicavel"')).map((b) => b.f)).toEqual([]);
  });
});
