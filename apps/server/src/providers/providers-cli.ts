// Outil de dev : `mail-sorter providers …`. N'affiche jamais une clé en clair.
import type { ProvidersAction } from "../launch-args";
import type { ProviderService } from "./provider-service";

export async function runProvidersCli(service: ProviderService, action: ProvidersAction): Promise<number> {
  switch (action.name) {
    case "list": {
      const all = service.list();
      if (all.length === 0) console.log("Aucun Fournisseur.");
      for (const p of all) {
        console.log(
          `${p.id}\t${p.name}\t${p.kind}\t${p.baseUrl ?? "(défaut)"}\tclé ${p.apiKey.masked || "absente"} (${p.apiKey.status})`,
        );
      }
      return 0;
    }
    case "models": {
      const models = await service.models(action.providerId);
      if (!models) return notFound(action.providerId);
      for (const m of models) {
        const state = m.selectable ? "choisissable" : "à tester (POST …/models/validate)";
        console.log(`${m.id}\t${m.verdict === "decision" ? "décision" : "à tester"}\t${state}`);
      }
      return 0;
    }
    case "test": {
      const r = await service.testCall(action.providerId, action.model);
      if (!r) return notFound(action.providerId);
      if (r.ok) console.log(`OK : réponse en ${r.latencyMs} ms.`);
      else console.error(`Échec : ${r.error}`);
      return r.ok ? 0 : 1;
    }
  }
}

function notFound(id: number): number {
  console.error(`Fournisseur ${id} introuvable.`);
  return 1;
}
