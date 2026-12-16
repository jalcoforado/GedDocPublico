import { Forward } from "lucide-react";

import { Badge } from "@/components/ui/badge";

/**
 * SI-96 (RF-08) — o processo está EM CÓPIA para quem consulta (ele, ou uma
 * unidade onde é lotado): só acompanha, não é dono nem responsável pelo
 * próximo passo. Decisão de 2026-12-13: selo na lista normal, sem caixa
 * própria. Some quando `emCopia` é falso.
 */
export function SeloEmCopia({ emCopia, className }: { emCopia?: boolean; className?: string }) {
  if (!emCopia) return null;
  return (
    <Badge
      intent="info"
      icon={Forward}
      className={className}
      title="Você acompanha este processo em cópia (você ou sua unidade). Não é responsável pelo próximo passo."
    >
      Em cópia
    </Badge>
  );
}
