"use client";

/**
 * Fundo "de vidro" das telas de entrada (2026-12-12, fora de card, pedido do
 * Heitor: "basicamente como o login novo da IAnalisys, nas cores de
 * Itaitinga"). É o mesmo desenho do fundo da IAnalisys — faixas de vidro em
 * diagonal formando um "A" à direita, um "A" menor espelhado à esquerda, um
 * triângulo com leque de linhas, duas ondas de luz e esferas de brilho —, mas
 * pintado com as variáveis do tema: as faixas e névoas na cor do município
 * (`--brand`, laranja em Itaitinga) e a base em marinho no tema escuro, quase
 * branca no claro. Substitui a foto do município.
 *
 * SVG, não imagem: fica nítido em qualquer tela. Só as esferas se mexem (um
 * respirar lento de opacidade); com "reduzir movimento", nada se mexe.
 */

const ESTILO = `
.fv-orbe { animation: fv-respira 9s ease-in-out infinite; }
@keyframes fv-respira { 0%, 100% { opacity: var(--o); } 50% { opacity: calc(var(--o) * .45); } }
@media (prefers-reduced-motion: reduce) { .fv-orbe { animation: none; } }
.fv { --b0: var(--neutral-200); --b1: var(--neutral-25); --b2: var(--neutral-0); --b3: var(--laranja-300); --b3o: .45; --luz: 255 255 255; --luz-o: 1; }
.dark .fv { --b0: var(--marinho-900); --b1: var(--marinho-950); --b2: var(--neutral-950); --b3: var(--marinho-900); --b3o: 1; --luz: 255 214 190; --luz-o: .55; }
.fv .b0 { stop-color: hsl(var(--b0)); } .fv .b1 { stop-color: hsl(var(--b1)); }
.fv .b2 { stop-color: hsl(var(--b2)); } .fv .b3 { stop-color: hsl(var(--b3)); stop-opacity: var(--b3o); }
.fv .marca { stop-color: hsl(var(--brand)); } .fv .marca-clara { stop-color: hsl(var(--brand-light)); }
.fv .luz { stop-color: rgb(var(--luz)); }
.fv .f-marca { fill: hsl(var(--brand)); } .fv .s-marca { stroke: hsl(var(--brand)); }
.fv .s-luz { stroke: rgb(var(--luz)); }
.fv .arestas, .fv .ondas { opacity: var(--luz-o); }
`
/** Curva suave (Catmull-Rom → Bézier) passando pelos pontos dados. */
function curva(pontos: readonly (readonly [number, number])[]): string {
  const p = pontos
  let d = `M${p[0][0]},${p[0][1]}`
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(i - 1, 0)], b = p[i], c = p[i + 1], e = p[Math.min(i + 2, p.length - 1)]
    const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6]
    const c2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6]
    d += ` C${c1[0].toFixed(0)},${c1[1].toFixed(0)} ${c2[0].toFixed(0)},${c2[1].toFixed(0)} ${c[0]},${c[1]}`
  }
  return d
}

// Ondas de luz: medidas no wallpaper de referência, da esquerda à direita.
const ONDA: [number, number][] = [
  [-40, 1780], [320, 1767], [640, 1771], [960, 1783], [1280, 1798], [1600, 1811], [1920, 1815],
  [2240, 1798], [2560, 1755], [2880, 1700], [3200, 1632], [3520, 1576], [3880, 1536],
]
const ONDA_2 = ONDA.map(([x, y]) => [x, y + 24] as [number, number])

// Linhas do "A" de vidro (x em função de y): três paralelas descendo para a
// esquerda e a perna direita, que sai pela borda.
const xA = (y: number) => 3158 - 0.36 * y
const xB = (y: number) => 3492 - 0.358 * y
const xC = (y: number) => 3536 - 0.35 * y
const xD = (y: number) => 3620 + 0.364 * y
// Triângulo de vidro: ápice e lados.
const APICE: [number, number] = [3578, 842]
const xTe = (y: number) => APICE[0] - 0.357 * (y - APICE[1])
const xTd = (y: number) => APICE[0] + 0.379 * (y - APICE[1])

// "A" menor, espelhado, à esquerda: a perna E desce para a direita, com o
// filete escuro (E–F) e a faixa larga (F–H) do lado de fora; a outra perna (G)
// sai pela borda. Fica longe do cartão, que ocupa o meio.
const APICE_E: [number, number] = [150, -150]
const xE = (y: number) => APICE_E[0] + 0.36 * (y - APICE_E[1])
const xF = (y: number) => xE(y) + 45
const xH = (y: number) => xE(y) + 380
const xG = (y: number) => APICE_E[0] - 0.37 * (y - APICE_E[1])
/** Quanto o "A" da esquerda aparece em relação ao da direita. */
const OPACIDADE_A_ESQ = 0.5

const Y0 = -140
const Y1 = 2300

/** Leque de linhas finas dentro do triângulo: quase retas no alto, juntando-se à esquerda embaixo. */
const LEQUE = Array.from({ length: 16 }, (_, k) => {
  const t = (k + 1) / 17
  const yR = 900 + 1250 * t
  const yL = yR + (1720 - yR) * 0.8 * t ** 1.2
  const yM = (yL + yR) / 2 + 40 * (1 - t)
  return `M3000,${yL.toFixed(0)} Q3560,${yM.toFixed(0)} 4120,${yR.toFixed(0)}`
})

/** Leque do "A" da esquerda, dentro dele: abre para a esquerda, junta-se perto da perna. */
const LEQUE_E = Array.from({ length: 12 }, (_, k) => {
  const t = (k + 1) / 13
  const yL = 760 + 1300 * t
  const yR = yL + (1500 - yL) * 0.75 * t ** 1.1
  const yM = (yL + yR) / 2 + 36 * (1 - t)
  return `M-60,${yL.toFixed(0)} Q520,${yM.toFixed(0)} 1100,${yR.toFixed(0)}`
})

/** Linhas finas ondulando à esquerda do "A", sumindo em direção ao centro (param na faixa de vidro). */
const LINHAS_MEIO = Array.from({ length: 14 }, (_, k) => {
  const y = 430 + k * 92
  const amp = 26 + (k % 4) * 9
  return `M2400,${y} C2600,${y - amp} 2640,${y + amp} 2880,${y + 18} S3180,${y - amp / 2} 3260,${y + 10}`
})

/** Esferas de brilho: x, y, raio, opacidade, atraso do respirar (s). */
const ORBES: [number, number, number, number, number][] = [
  [2972, 156, 34, 0.75, 0], [2508, 566, 26, 0.6, 2.2], [3345, 618, 40, 0.7, 4.1], [3166, 842, 22, 0.65, 1.1],
  [3382, 1028, 28, 0.55, 5.6], [2987, 1061, 22, 0.6, 3.3], [3807, 1900, 44, 0.6, 6.4], [1150, 330, 22, 0.45, 7.2],
  [506, 1423, 30, 0.45, 2.9], [430, 520, 34, 0.6, 1.7], [980, 1980, 38, 0.5, 4.8],
]

const NEVOAS: [string, string, number][] = [
  ['fv-n1', 'marca-clara', 0.45],
  ['fv-n2', 'marca-clara', 0.35],
  ['fv-n3', 'marca', 0.45],
  ['fv-n4', 'marca-clara', 0.3],
]

export function FundoVidro() {
  return (
    <div aria-hidden="true" data-fundo="vidro" className="fv absolute inset-0 -z-10 overflow-hidden">
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 3840 2160" preserveAspectRatio="xMidYMid slice">
        <style>{ESTILO}</style>
        <defs>
          <linearGradient id="fv-base" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="b0" />
            <stop offset=".32" className="b1" />
            <stop offset=".55" className="b2" />
            <stop offset="1" className="b3" />
          </linearGradient>
          {/* Névoas teal: cada uma some nas bordas. */}
          {NEVOAS.map(([id, cor, op]) => (
            <radialGradient key={id} id={id}>
              <stop offset="0" className={cor} stopOpacity={op} />
              <stop offset="1" className={cor} stopOpacity="0" />
            </radialGradient>
          ))}
          <linearGradient id="fv-vidro" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="marca-clara" stopOpacity=".22" />
            <stop offset="1" className="marca" stopOpacity=".14" />
          </linearGradient>
          <linearGradient id="fv-vidro-claro" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="luz" stopOpacity=".35" />
            <stop offset="1" className="luz" stopOpacity=".04" />
          </linearGradient>
          <linearGradient id="fv-some" gradientUnits="userSpaceOnUse" x1="2450" y1="0" x2="2950" y2="0">
            <stop offset="0" className="marca" stopOpacity="0" />
            <stop offset="1" className="marca" stopOpacity=".32" />
          </linearGradient>
          <radialGradient id="fv-orbe">
            <stop offset="0" className="luz" stopOpacity=".95" />
            <stop offset=".35" className="luz" stopOpacity=".55" />
            <stop offset="1" className="luz" stopOpacity="0" />
          </radialGradient>
          <clipPath id="fv-tri">
            <polygon points={`${APICE[0]},${APICE[1]} ${xTd(Y1)},${Y1} ${xTe(Y1)},${Y1}`} />
          </clipPath>
          {/* As linhas do meio param na faixa de vidro, sem cruzar o "A". */}
          <clipPath id="fv-meio">
            <polygon points={`2000,${Y0} ${xA(Y0)},${Y0} ${xA(Y1)},${Y1} 2000,${Y1}`} />
          </clipPath>
          <clipPath id="fv-dentro-e">
            <polygon points={`${APICE_E[0]},${APICE_E[1]} ${xE(Y1)},${Y1} ${xG(Y1)},${Y1}`} />
          </clipPath>
          <linearGradient id="fv-some-e" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1100" y2="0">
            <stop offset="0" className="marca" stopOpacity=".1" />
            <stop offset="1" className="marca" stopOpacity=".42" />
          </linearGradient>
        </defs>

        <rect width="3840" height="2160" fill="url(#fv-base)" />
        <ellipse cx="3000" cy="330" rx="950" ry="720" fill="url(#fv-n1)" />
        <ellipse cx="3700" cy="700" rx="700" ry="650" fill="url(#fv-n2)" />
        <ellipse cx="3550" cy="1980" rx="900" ry="520" fill="url(#fv-n3)" />
        <ellipse cx="220" cy="1330" rx="900" ry="520" fill="url(#fv-n4)" />

        {/* "A" menor à esquerda: interior claro, filete escuro, faixa larga, leque por dentro.
            Mais apagado que o da direita (pedido do Heitor): é eco, não destaque. */}
        <g opacity={OPACIDADE_A_ESQ}>
        <polygon points={`${APICE_E[0]},${APICE_E[1]} ${xE(Y1)},${Y1} ${xG(Y1)},${Y1}`} fill="url(#fv-vidro-claro)" />
        <polygon points={`${xE(Y0)},${Y0} ${xF(Y0)},${Y0} ${xF(Y1)},${Y1} ${xE(Y1)},${Y1}`} className="f-marca" opacity=".22" />
        <polygon points={`${xF(Y0)},${Y0} ${xH(Y0)},${Y0} ${xH(Y1)},${Y1} ${xF(Y1)},${Y1}`} fill="url(#fv-vidro)" opacity=".8" />
        <g clipPath="url(#fv-dentro-e)" fill="none" stroke="url(#fv-some-e)" strokeWidth="2">
          {LEQUE_E.map((d) => <path key={d} d={d} />)}
        </g>
        </g>

        {/* Linhas finas à esquerda do "A", sumindo para o meio. */}
        <g clipPath="url(#fv-meio)" fill="none" stroke="url(#fv-some)" strokeWidth="2">
          {LINHAS_MEIO.map((d) => <path key={d} d={d} />)}
        </g>

        {/* "A" de vidro: faixa larga, filete escuro, interior claro sob o ápice, triângulo. */}
        <polygon points={`${xA(Y0)},${Y0} ${xB(Y0)},${Y0} ${xB(Y1)},${Y1} ${xA(Y1)},${Y1}`} fill="url(#fv-vidro)" />
        <polygon points={`${xB(Y0)},${Y0} ${xC(Y0)},${Y0} ${xC(Y1)},${Y1} ${xB(Y1)},${Y1}`} className="f-marca" opacity=".16" />
        <polygon points={`3577,-117 ${xD(Y1)},${Y1} ${xC(Y1)},${Y1}`} fill="url(#fv-vidro-claro)" />
        <polygon points={`${APICE[0]},${APICE[1]} ${xTd(Y1)},${Y1} ${xTe(Y1)},${Y1}`} className="f-marca" opacity=".06" />

        {/* Leque de linhas do triângulo. */}
        <g clipPath="url(#fv-tri)" fill="none" className="s-marca" strokeOpacity=".4" strokeWidth="2">
          {LEQUE.map((d) => <path key={d} d={d} />)}
        </g>

        {/* Arestas de luz: o traço largo e transparente faz o brilho, o fino por cima é a linha. */}
        <g className="arestas">
        {[
          [xA(Y0), Y0, xA(Y1), Y1],
          [xB(Y0), Y0, xB(Y1), Y1],
          [xC(Y0), Y0, xC(Y1), Y1],
          [xD(Y0), Y0, xD(Y1), Y1],
          [APICE[0], APICE[1], xTe(Y1), Y1],
          [APICE[0], APICE[1], xTd(Y1), Y1],
          [APICE_E[0], APICE_E[1], xE(Y1), Y1, OPACIDADE_A_ESQ],
          [xF(Y0), Y0, xF(Y1), Y1, OPACIDADE_A_ESQ],
          [xH(Y0), Y0, xH(Y1), Y1, OPACIDADE_A_ESQ],
          [APICE_E[0], APICE_E[1], xG(Y1), Y1, OPACIDADE_A_ESQ],
        ].map(([x1, y1, x2, y2, op = 1]) => (
          <g key={`${x1}-${y1}-${x2}`} opacity={op}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="s-luz" strokeOpacity=".22" strokeWidth="16" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="s-luz" strokeOpacity=".9" strokeWidth="3.5" />
          </g>
        ))}
        </g>

        {/* Duas ondas de luz embaixo. */}
        <g className="ondas">
        {[curva(ONDA), curva(ONDA_2)].map((d, i) => (
          <g key={d} fill="none">
            <path d={d} className="s-luz" strokeOpacity=".25" strokeWidth="14" />
            <path d={d} className="s-luz" strokeOpacity={i === 0 ? 0.95 : 0.7} strokeWidth="3.5" />
          </g>
        ))}
        </g>

        {/* Esferas de brilho. */}
        {ORBES.map(([cx, cy, r, o, atraso]) => (
          <circle
            key={`${cx}-${cy}`}
            className="fv-orbe"
            cx={cx}
            cy={cy}
            r={r}
            fill="url(#fv-orbe)"
            opacity={o}
            style={{ ['--o' as string]: o, animationDelay: `-${atraso}s` }}
          />
        ))}
      </svg>
    </div>
  )
}
