"use client";

import { Bus } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/ui/page-header";
import { SinalClique } from "@/components/ui/sinal-clique";
import { CARDS } from "@/lib/transporte-hub";

export default function TransporteReguladoHubPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        icon={Bus}
        title="Transporte Regulado"
        description="Gestão de permissionários e do transporte público regulado do município."
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((c) => {
          const Icon = c.icon;
          const content = (
            <>
              <div className="mb-3 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand transition-colors duration-fast group-hover:bg-brand group-hover:text-primary-foreground">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-foreground">{c.title}</h2>
                {!c.ready && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                    em estruturação
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-foreground-muted">{c.desc}</p>
              {c.ready && c.href && <div className="mt-auto pt-3"><SinalClique>Abrir</SinalClique></div>}
            </>
          );
          return c.ready && c.href ? (
            <Link
              key={c.title}
              href={c.href}
              className="group flex flex-col rounded-card border border-border bg-surface-1 p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-base ease-out-expo hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md motion-reduce:hover:translate-y-0"
            >
              {content}
            </Link>
          ) : (
            <div
              key={c.title}
              aria-disabled="true"
              className="cursor-not-allowed rounded-lg border border-dashed border-border bg-surface-1 p-4 opacity-70"
            >
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
