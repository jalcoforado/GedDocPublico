/**
 * SI-84 — drill-down: o que está por trás de um número.
 *
 * "Pronto quando" do card: abre, lista, total confere, fecha com Esc. E a
 * conferência tem de acusar quando a lista NÃO bate com o cartão — é para
 * isso que ela existe.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  type ColunaDrillDown,
  DrillDown,
  type DrillDownProps,
  FORMATOS_DRILL,
  useDrillDown,
} from "@/components/ui/drill-down";

interface Item {
  id: number;
  nome: string;
  valor: number;
}

const ITENS: Item[] = [
  { id: 1, nome: "Papelaria Pacatuba", valor: 22410 },
  { id: 2, nome: "Clínica Imagem", valor: 54800.5 },
  { id: 3, nome: "Mercadinho Boa Mesa", valor: 0.1 },
];

const COLUNAS: ColunaDrillDown<Item>[] = [
  { titulo: "Credor", celula: (i) => i.nome },
  { titulo: "Valor", celula: (i) => `R$ ${i.valor}`, alinhar: "direita" },
];

function abrir(props: Partial<DrillDownProps<Item>> = {}) {
  const onFechar = vi.fn();
  render(
    <DrillDown<Item>
      aberto
      onFechar={onFechar}
      titulo="Despesas a autorizar"
      descricao="Esperam a sua autorização."
      itens={ITENS}
      chave={(i) => i.id}
      hrefItem={(i) => `/m/pagamentos/solicitacoes/${i.id}`}
      colunas={COLUNAS}
      valorItem={(i) => i.valor}
      unidade={["despesa", "despesas"]}
      {...props}
    />,
  );
  return { onFechar, dialogo: screen.getByRole("dialog", { name: "Despesas a autorizar" }) };
}

const normal = (s: string | null) => (s ?? "").replace(/\s/g, " ");

describe("DrillDown", () => {
  it("abre com o título, o valor e a quantidade", () => {
    const { dialogo } = abrir({ destaque: () => "1 urgente" });
    expect(dialogo).toHaveAccessibleDescription("Esperam a sua autorização.");
    expect(normal(screen.getByTestId("drill-valor").textContent)).toBe("R$ 77.210,60");
    expect(screen.getByTestId("drill-quantidade")).toHaveTextContent("3 despesas · 1 urgente");
  });

  it("lista cada item com link para a tela dele", () => {
    const { dialogo } = abrir();
    const linhas = within(dialogo).getAllByRole("row");
    // cabeçalho + 3 itens + total
    expect(linhas).toHaveLength(5);
    expect(within(dialogo).getByRole("link", { name: "Papelaria Pacatuba" })).toHaveAttribute(
      "href",
      "/m/pagamentos/solicitacoes/1",
    );
    expect(within(dialogo).getByRole("link", { name: "Mercadinho Boa Mesa" })).toHaveAttribute(
      "href",
      "/m/pagamentos/solicitacoes/3",
    );
  });

  it("o total do rodapé é a soma da lista e confere com o cartão", () => {
    abrir({ conferencia: { valorNoCartao: 77210.6, medida: "valor" } });
    expect(normal(screen.getByTestId("drill-total").textContent)).toBe("R$ 77.210,60");
    expect(screen.getByText(/Total · 3 despesas/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Confere com o cartão");
  });

  it("conferência por quantidade", () => {
    abrir({ conferencia: { valorNoCartao: 3, medida: "quantidade" } });
    expect(screen.getByRole("status")).toHaveTextContent("Confere com o cartão");
  });

  it("acusa quando a lista não bate com o número do cartão", () => {
    abrir({ conferencia: { valorNoCartao: 4, medida: "quantidade" } });
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Não confere: o cartão mostra 4 despesas, a lista soma 3 despesas");
  });

  it("fecha com Esc e com o botão Fechar", async () => {
    const { onFechar } = abrir();
    await userEvent.keyboard("{Escape}");
    expect(onFechar).toHaveBeenCalledTimes(1);
    // O X do topo e o botão do rodapé.
    const [x, rodape] = screen.getAllByRole("button", { name: "Fechar" });
    await userEvent.click(x);
    await userEvent.click(rodape);
    expect(onFechar).toHaveBeenCalledTimes(3);
  });

  it("mostra o caminho para a lista completa", () => {
    abrir({ verTudo: { href: "/m/pagamentos/solicitacoes/autoridade", rotulo: "Abrir a fila" } });
    expect(screen.getByRole("link", { name: /Abrir a fila/ })).toHaveAttribute(
      "href",
      "/m/pagamentos/solicitacoes/autoridade",
    );
  });

  it("carregando: sem itens, sem total e sem conferência ainda", () => {
    abrir({ itens: undefined, conferencia: { valorNoCartao: 3, medida: "quantidade" } });
    expect(screen.queryByTestId("drill-total")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("link", { name: "Papelaria Pacatuba" })).toBeNull();
  });

  it("vazio tem mensagem própria", () => {
    abrir({ itens: [] });
    expect(screen.getByText("Nenhum item por trás deste número")).toBeInTheDocument();
  });

  it("erro troca a tabela pela mensagem", () => {
    abrir({ erro: "Sem conexão com o servidor." });
    expect(screen.getByText("Não deu para carregar a lista")).toBeInTheDocument();
    expect(screen.getByText("Sem conexão com o servidor.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

/**
 * Os encaixes: outro módulo usa o mesmo DrillDown com o que importa para ele,
 * sem copiar o componente. Aqui um "drill de processos parados" fictício do
 * Protocolo: conta em dias, indicadores próprios, sem valor em dinheiro.
 */
describe("DrillDown — encaixes para outros módulos", () => {
  interface Processo {
    id: number;
    numero: string;
    parado: number;
  }
  const PROCESSOS: Processo[] = [
    { id: 10, numero: "P-001/2026", parado: 12 },
    { id: 11, numero: "P-002/2026", parado: 3 },
  ];
  const base = {
    aberto: true,
    onFechar: () => {},
    titulo: "Processos parados",
    itens: PROCESSOS,
    chave: (p: Processo) => p.id,
    colunas: [
      { titulo: "Processo", celula: (p: Processo) => p.numero },
      { titulo: "Parado há", celula: (p: Processo) => FORMATOS_DRILL.dias(p.parado), alinhar: "direita" as const },
    ],
    unidade: ["processo", "processos"] as [string, string],
  };

  it("indicadores próprios do módulo entre o resumo e a lista", () => {
    render(
      <DrillDown<Processo>
        {...base}
        indicadores={(ps) => [
          { rotulo: "Mais parado", valor: FORMATOS_DRILL.dias(Math.max(...ps.map((p) => p.parado))) },
          { rotulo: "Acima de 10 dias", valor: ps.filter((p) => p.parado > 10).length, intent: "warning" },
        ]}
      />,
    );
    const lista = screen.getByRole("list", { name: "Indicadores" });
    expect(within(lista).getAllByRole("listitem")).toHaveLength(2);
    expect(lista).toHaveTextContent(/Mais parado\s*12 dias/);
    expect(lista).toHaveTextContent(/Acima de 10 dias\s*1/);
  });

  it("valor em outra unidade: soma e conferência em dias, não em reais", () => {
    render(
      <DrillDown<Processo>
        {...base}
        valorItem={(p) => p.parado}
        formatarValor={FORMATOS_DRILL.dias}
        conferencia={{ valorNoCartao: 15, medida: "valor" }}
      />,
    );
    expect(screen.getByTestId("drill-valor")).toHaveTextContent("15 dias");
    expect(screen.getByTestId("drill-total")).toHaveTextContent("15 dias");
    expect(screen.getByRole("status")).toHaveTextContent("Confere com o cartão");
  });

  it("corpo próprio no lugar da tabela, com resumo e conferência mantidos", () => {
    render(
      <DrillDown<Processo>
        {...base}
        conferencia={{ valorNoCartao: 2, medida: "quantidade" }}
        corpo={(ps) => (
          <ol aria-label="Linha do tempo">
            {ps.map((p) => (
              <li key={p.id}>{p.numero}</li>
            ))}
          </ol>
        )}
      />,
    );
    expect(screen.queryByRole("table")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Linha do tempo" })).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByTestId("drill-quantidade")).toHaveTextContent("2 processos");
    expect(screen.getByRole("status")).toHaveTextContent("Confere com o cartão");
  });

  it("item que abre outra coisa (drill mais fundo) em vez de link, também pelo teclado", async () => {
    const aoAbrirItem = vi.fn();
    render(<DrillDown<Processo> {...base} aoAbrirItem={aoAbrirItem} semTotal />);
    expect(screen.queryByRole("link", { name: "P-001/2026" })).toBeNull();
    expect(screen.queryByText(/^Total/)).toBeNull();
    const linha = screen.getByText("P-002/2026").closest("tr")!;
    linha.focus();
    await userEvent.keyboard("{Enter}");
    expect(aoAbrirItem).toHaveBeenCalledWith(PROCESSOS[1]);
  });

  it("useDrillDown: um modal só atende vários números da tela", async () => {
    function Tela() {
      const drill = useDrillDown<{ faixa: string }>();
      return (
        <>
          <button onClick={() => drill.abrir({ faixa: "Até 5 dias" })}>Até 5 dias</button>
          <button onClick={() => drill.abrir({ faixa: "Mais de 10 dias" })}>Mais de 10 dias</button>
          <DrillDown<Processo>
            {...base}
            aberto={drill.aberto}
            onFechar={drill.fechar}
            titulo={`Parados · ${drill.pedido?.faixa ?? ""}`}
            itens={PROCESSOS.filter((p) => (drill.pedido?.faixa === "Até 5 dias" ? p.parado <= 5 : p.parado > 10))}
          />
        </>
      );
    }
    render(<Tela />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Mais de 10 dias" }));
    const dialogo = screen.getByRole("dialog", { name: "Parados · Mais de 10 dias" });
    expect(within(dialogo).getByText("P-001/2026")).toBeInTheDocument();
    expect(within(dialogo).queryByText("P-002/2026")).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Até 5 dias" }));
    expect(screen.getByRole("dialog", { name: "Parados · Até 5 dias" })).toHaveTextContent("P-002/2026");
  });
});
