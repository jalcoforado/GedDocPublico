import { describe, expect, it } from "vitest";

import {
  DESTINO_CIDADAO,
  DESTINO_PADRAO,
  destinoDaQuery,
  destinoDoCidadao,
  destinoSeguro,
} from "@/lib/destino-login";

/**
 * F3, Tarefa 1 — `?next=` no login.
 *
 * O valor vem da URL, logo do usuário. O teste que importa aqui não é "o
 * caminho bom passa" — é "o caminho hostil NÃO passa", e em particular o caso
 * que a checagem ingênua deixa escapar: `//evil.example` começa com `/` e
 * mesmo assim é URL protocol-relative, que o navegador resolve para outro
 * host. Uma implementação que só faça `startsWith("/")` passa em todo o resto
 * deste arquivo e falha exatamente ali.
 */
describe("destinoSeguro", () => {
  it("preserva caminho interno, com query e hash", () => {
    expect(destinoSeguro("/frotas/veiculos")).toBe("/frotas/veiculos");
    expect(destinoSeguro("/processos?status=aberto")).toBe(
      "/processos?status=aberto",
    );
    expect(destinoSeguro("/m/pagamentos/contas-a-pagar#topo")).toBe(
      "/m/pagamentos/contas-a-pagar#topo",
    );
  });

  it("recusa host externo declarado", () => {
    for (const hostil of [
      "https://evil.example",
      "http://evil.example/x",
      "javascript:alert(1)",
      "data:text/html,<script>",
      "evil.example",
    ]) {
      expect(destinoSeguro(hostil)).toBe(DESTINO_PADRAO);
    }
  });

  it("recusa protocol-relative — o caso que passa pelo startsWith('/')", () => {
    // Ambos começam com "/" e ambos saem do domínio.
    expect(destinoSeguro("//evil.example")).toBe(DESTINO_PADRAO);
    expect(destinoSeguro("//evil.example/phishing")).toBe(DESTINO_PADRAO);
    expect(destinoSeguro("/\\evil.example")).toBe(DESTINO_PADRAO);
  });

  it("recusa caractere de controle", () => {
    expect(destinoSeguro("/processos\nLocation: https://evil.example")).toBe(
      DESTINO_PADRAO,
    );
    // NUL escrito por escape, nao literal: byte cru no fonte faz o git
    // tratar o arquivo como binario e some do diff.
    expect(destinoSeguro("/proc\u0000essos")).toBe(DESTINO_PADRAO);
  });

  it("recusa destino que faria laço ou pulasse a troca obrigatória", () => {
    expect(destinoSeguro("/login")).toBe(DESTINO_PADRAO);
    expect(destinoSeguro("/login?next=/login")).toBe(DESTINO_PADRAO);
    // SEC-1: quem decide isto é o backend, não a URL.
    expect(destinoSeguro("/alterar-senha-obrigatoria")).toBe(DESTINO_PADRAO);
  });

  it("cai no padrão quando não há valor", () => {
    expect(destinoSeguro(null)).toBe(DESTINO_PADRAO);
    expect(destinoSeguro(undefined)).toBe(DESTINO_PADRAO);
    expect(destinoSeguro("")).toBe(DESTINO_PADRAO);
  });

  it("não confunde prefixo com segmento", () => {
    // `/loginhelper` não é `/login`; recusar seria falso positivo.
    expect(destinoSeguro("/loginhelper")).toBe("/loginhelper");
  });
});

describe("destinoDaQuery", () => {
  it("lê o next da query e o sanitiza", () => {
    expect(destinoDaQuery("?next=%2Ffrotas%2Fveiculos")).toBe(
      "/frotas/veiculos",
    );
    expect(destinoDaQuery("?next=https%3A%2F%2Fevil.example")).toBe(
      DESTINO_PADRAO,
    );
    expect(destinoDaQuery("")).toBe(DESTINO_PADRAO);
    expect(destinoDaQuery("?outro=1")).toBe(DESTINO_PADRAO);
  });
});

describe("destinoDoCidadao", () => {
  const q = (next: string) => `?next=${encodeURIComponent(next)}`;

  it("volta ao pedido do serviço escolhido", () => {
    expect(destinoDoCidadao(q("/cidadao/servicos/poda/solicitar"))).toBe("/cidadao/servicos/poda/solicitar");
  });

  it("sem next, ou fora do portal do cidadão, vai a Meus processos", () => {
    expect(destinoDoCidadao("")).toBe(DESTINO_CIDADAO);
    expect(destinoDoCidadao(q("/home"))).toBe(DESTINO_CIDADAO);
    expect(destinoDoCidadao(q("https://evil.example/cidadao/"))).toBe(DESTINO_CIDADAO);
    expect(destinoDoCidadao(q("//evil.example/cidadao/x"))).toBe(DESTINO_CIDADAO);
    expect(destinoDoCidadao(q("/cidadao/login"))).toBe(DESTINO_CIDADAO);
    expect(destinoDoCidadao(q("/cidadao/cadastrar"))).toBe(DESTINO_CIDADAO);
  });
});
