/**
 * Usuários e acessos (PR 2): regras de tela dos níveis e o editor de perfil.
 * O servidor é a autoridade; estes testes travam o que a tela MOSTRA e o que
 * ela MANDA.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ControleNivel } from "@/components/acessos/ControleNivel";
import {
  contar,
  corDoPerfil,
  incluidasPorDependencia,
  opcoesDaArea,
  ultimoAcesso,
} from "@/components/acessos/niveis";
import { PerfilDialog } from "@/components/acessos/PerfilDialog";
import { api, type AreaAcesso, type PerfilAcesso, type PessoaAcesso } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  api: {
    acessos: {
      previa: vi.fn(),
      alterarPerfil: vi.fn(),
      criarPerfil: vi.fn(),
      excluirPerfil: vi.fn(),
    },
  },
}));
const confirmMock = vi.fn().mockResolvedValue(true);
vi.mock("@/components/ui/confirm", () => ({ useConfirm: () => confirmMock }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

const AREAS: AreaAcesso[] = [
  {
    chave: "processo",
    modulo: "protocolo",
    modulo_nome: "Protocolo",
    nome: "Processos",
    descricao: "Abrir e tramitar",
    tipo: "niveis",
    dependencias: ["usuario"],
  },
  {
    chave: "processo_desarquivar",
    modulo: "protocolo",
    modulo_nome: "Protocolo",
    nome: "Desarquivar processos",
    descricao: "Tirar do arquivo",
    tipo: "poder",
    dependencias: [],
  },
  {
    chave: "usuario",
    modulo: "administracao",
    modulo_nome: "Administração",
    nome: "Pessoas",
    descricao: "Cadastro de pessoas",
    tipo: "niveis",
    dependencias: [],
  },
  {
    chave: "auditoria",
    modulo: "administracao",
    modulo_nome: "Administração",
    nome: "Auditoria",
    descricao: "Histórico",
    tipo: "consulta",
    dependencias: [],
  },
];

const PERFIL: PerfilAcesso = {
  id: 7,
  nome: "Balcão",
  descricao: null,
  cor: null,
  administrador: false,
  pessoas: 3,
  acessos: { processo: "consultar", processo_desarquivar: "sem_acesso", usuario: "consultar", auditoria: "personalizado" },
  resumo: "Consulta Processos.",
};

function pessoa(p: Partial<PessoaAcesso>): PessoaAcesso {
  return {
    id: 1,
    nome: "X",
    email: null,
    cargo: null,
    lotacao: null,
    perfis: [],
    administrador: false,
    situacao: "ativo",
    ultimo_acesso_em: null,
    foto_url: null,
    ...p,
  };
}

describe("regras de nível", () => {
  it("cada tipo de área oferece só os seus níveis; poder vira Pode/Não pode", () => {
    expect(opcoesDaArea(AREAS[0], "sem_acesso").map((o) => o.valor)).toEqual([
      "sem_acesso",
      "consultar",
      "operar",
      "total",
    ]);
    expect(opcoesDaArea(AREAS[3], "sem_acesso").map((o) => o.valor)).toEqual(["sem_acesso", "consultar"]);
    expect(opcoesDaArea(AREAS[1], "sem_acesso").map((o) => o.rotulo)).toEqual(["Não pode", "Pode"]);
  });

  it("Personalizado só aparece para quem já o tem", () => {
    expect(opcoesDaArea(AREAS[0], "operar").some((o) => o.valor === "personalizado")).toBe(false);
    expect(opcoesDaArea(AREAS[0], "personalizado").some((o) => o.valor === "personalizado")).toBe(true);
  });

  it("dependência só aparece onde o nível escolhido é Sem acesso", () => {
    expect(incluidasPorDependencia(AREAS, { processo: "operar" })).toEqual({ usuario: "Processos" });
    expect(incluidasPorDependencia(AREAS, { processo: "operar", usuario: "total" })).toEqual({});
    expect(incluidasPorDependencia(AREAS, { processo: "sem_acesso" })).toEqual({});
  });

  it("último acesso: o servidor grava UTC sem fuso", () => {
    const agora = new Date("2026-12-18T20:00:00Z");
    expect(ultimoAcesso(null, agora)).toBe("Nunca");
    expect(ultimoAcesso("2026-12-16T12:00:00", agora)).toBe("há 2 dias");
    expect(ultimoAcesso("2026-10-01T12:00:00", agora)).toBe(new Date("2026-10-01T12:00:00Z").toLocaleDateString("pt-BR"));
  });

  it("contadores do topo", () => {
    const c = contar([
      pessoa({ administrador: true, ultimo_acesso_em: "2026-12-01T00:00:00" }),
      pessoa({ situacao: "convite_pendente" }),
      pessoa({ situacao: "convite_expirado" }),
      pessoa({}),
      pessoa({ situacao: "inativo" }),
    ]);
    expect(c).toEqual({ todas: 5, administradores: 1, convites: 2, nunca: 1 });
  });

  it("perfil antigo sem cor ganha uma fixa", () => {
    expect(corDoPerfil({ id: 7, cor: null })).toBe(corDoPerfil({ id: 7, cor: null }));
    expect(corDoPerfil({ id: 7, cor: "#000000" })).toBe("#000000");
  });
});

describe("ControleNivel", () => {
  it("diz quando outra área puxa Consultar", () => {
    render(
      <ControleNivel area={AREAS[2]} valor="sem_acesso" incluidaPor="Processos" onChange={() => {}} />,
    );
    expect(screen.getByText(/Consultar incluído por Processos/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Sem acesso" })).toBeChecked();
  });

  it("escolher um nível avisa quem está fora", () => {
    const onChange = vi.fn();
    render(<ControleNivel area={AREAS[0]} valor="consultar" onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "Operar" }));
    expect(onChange).toHaveBeenCalledWith("operar");
  });
});

function renderDialog(props: Partial<React.ComponentProps<typeof PerfilDialog>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <PerfilDialog
        open
        perfil={PERFIL}
        catalogo={{ areas: AREAS, niveis: {} }}
        perfis={[PERFIL]}
        souAdministrador={false}
        onClose={() => {}}
        {...props}
      />
    </QueryClientProvider>,
  );
}

describe("PerfilDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmMock.mockResolvedValue(true);
    (api.acessos.previa as ReturnType<typeof vi.fn>).mockResolvedValue({
      ganha: ["Processos: Consultar → Operar"],
      perde: [],
      pessoas: 3,
      resumo: "Opera Processos.",
    });
    (api.acessos.alterarPerfil as ReturnType<typeof vi.fn>).mockResolvedValue({ ...PERFIL });
  });

  it("revisar mostra o que muda antes de gravar; confirmar grava", async () => {
    renderDialog();
    const processos = screen.getByRole("radiogroup", { name: "Processos" });
    fireEvent.click(within(processos).getByRole("radio", { name: "Operar" }));
    fireEvent.click(screen.getByRole("button", { name: "Revisar e salvar" }));

    await waitFor(() => expect(api.acessos.previa).toHaveBeenCalled());
    const [id, corpo] = (api.acessos.previa as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(id).toBe(7);
    // Manda todas as áreas do catálogo; o personalizado vai como está.
    expect(corpo.acessos).toEqual({
      processo: "operar",
      processo_desarquivar: "sem_acesso",
      usuario: "consultar",
      auditoria: "personalizado",
    });
    expect(await screen.findByText("Processos: Consultar → Operar")).toBeInTheDocument();
    expect(screen.getByText("Vale para 3 pessoas.")).toBeInTheDocument();
    expect(api.acessos.alterarPerfil).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirmar e salvar" }));
    await waitFor(() => expect(api.acessos.alterarPerfil).toHaveBeenCalled());
  });

  it("quem não é Administrador não liga o Administrador", () => {
    renderDialog();
    expect(screen.getByLabelText(/Administrador da prefeitura/)).toBeDisabled();
  });

  it("perfil Administrador fica só leitura para quem não é Administrador", () => {
    renderDialog({ perfil: { ...PERFIL, administrador: true } });
    expect(screen.getByText(/Só um Administrador pode alterar/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revisar e salvar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Excluir perfil/ })).not.toBeInTheDocument();
  });

  it("excluir perfil com pessoas exige o destino", async () => {
    const outro = { ...PERFIL, id: 8, nome: "Protocolo" };
    renderDialog({ perfis: [PERFIL, outro] });
    fireEvent.click(screen.getByRole("button", { name: /Excluir perfil/ }));
    const excluir = screen.getAllByRole("button", { name: "Excluir perfil" }).at(-1)!;
    expect(excluir).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Mover as pessoas para/), { target: { value: "8" } });
    expect(excluir).not.toBeDisabled();
    fireEvent.click(excluir);
    await waitFor(() => expect(api.acessos.excluirPerfil).toHaveBeenCalledWith(7, 8));
  });
});
