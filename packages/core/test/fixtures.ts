import { DEFAULT_INPUT_SETTINGS } from "../src/email-input";
import { DEFAULT_STRATEGY, type ProfileContent } from "../src/profile";

/** Arbre de démonstration : Important, Pro > (Factures, Clients), Newsletters. L'ordre est la priorité. */
export const PROFILE: ProfileContent = {
  providerId: 1,
  model: "gpt-4.1-mini",
  fallback: null,
  temperature: 0,
  input: DEFAULT_INPUT_SETTINGS,
  instructions: "Les emails de l'URSSAF vont toujours dans Pro.",
  masking: false,
  threshold: 0.6,
  strategy: DEFAULT_STRATEGY,
  categories: [
    {
      id: "important",
      name: "Important",
      description: "Demande une action rapide de ma part.",
      parentId: null,
    },
    { id: "pro", name: "Pro", description: "Activité professionnelle.", parentId: null },
    {
      id: "pro_factures",
      name: "Factures",
      description: "Factures et relevés à payer ou archiver.",
      parentId: "pro",
    },
    {
      id: "pro_clients",
      name: "Clients",
      description: "Échanges avec mes clients.",
      parentId: "pro",
      threshold: 0.8,
    },
    {
      id: "newsletters",
      name: "Newsletters",
      description: "Lettres d'information et promotions.",
      parentId: null,
    },
  ],
};
