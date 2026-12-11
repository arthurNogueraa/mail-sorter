// PROTOTYPE (branche prototype/ux-accueil, jetable) : trois variantes de l'accueil sur la même route, choisies
// par ?variant=A|B|C. Données fictives, aucune écriture serveur. Ne jamais fusionner dans main.
import { PrototypeSwitcher } from "./shared";
import { VariantA } from "./VariantA";
import { VariantB } from "./VariantB";
import { VariantC } from "./VariantC";

export function prototypeVariant(): string | null {
  return new URLSearchParams(window.location.search).get("variant");
}

export function AccueilPrototype({ variant }: { variant: string }) {
  return (
    <div className="proto-root">
      {variant === "B" ? <VariantB /> : variant === "C" ? <VariantC /> : <VariantA />}
      <PrototypeSwitcher current={variant} />
    </div>
  );
}
