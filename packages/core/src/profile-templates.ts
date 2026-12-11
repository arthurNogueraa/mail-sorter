import { DEFAULT_INPUT_SETTINGS } from "./email-input";
import { type CategoryDef, DEFAULT_STRATEGY, type ModelRef, type ProfileContent } from "./profile";

export type ProfileTemplate = { id: string; name: string; description: string; categories: CategoryDef[] };

const cat = (id: string, name: string, description: string, parentId: string | null = null): CategoryDef => ({
  id,
  name,
  description,
  parentId,
});
/** Toujours en tête et laissée en place : un email urgent ne disparaît jamais dans un dossier. */
const IMPORTANT: CategoryDef = {
  ...cat(
    "important",
    "Important",
    "Demande une action ou une réponse rapide, ou vient d'un proche ou d'un contact clé.",
  ),
  target: { kind: "stay" },
};

export const PROFILE_TEMPLATES: ProfileTemplate[] = [
  {
    id: "personnel",
    name: "Personnel",
    description: "Une boîte personnelle : administratif, achats, voyages, lettres d'information.",
    categories: [
      IMPORTANT,
      cat(
        "administratif",
        "Administratif",
        "Démarches et comptes : impôts, banque, assurances, énergie, santé.",
      ),
      cat(
        "administratif_factures",
        "Factures",
        "Factures, échéanciers et avis de paiement.",
        "administratif",
      ),
      cat(
        "administratif_banque",
        "Banque et impôts",
        "Relevés, alertes bancaires, impôts et organismes publics.",
        "administratif",
      ),
      cat("achats", "Achats", "Commandes en ligne, confirmations, expéditions et livraisons."),
      cat("voyages", "Voyages", "Billets, réservations, cartes d'embarquement, locations."),
      cat("notifications", "Notifications", "Messages automatiques de services et réseaux sociaux."),
      cat("newsletters", "Lettres d'information", "Lettres d'information auxquelles on s'est abonné."),
      cat("promotions", "Promotions", "Offres commerciales, soldes, codes promo."),
    ],
  },
  {
    id: "professionnel",
    name: "Professionnel",
    description: "Une boîte de travail : clients, fournisseurs, projets, équipe.",
    categories: [
      IMPORTANT,
      cat("clients", "Clients", "Échanges avec des clients ou prospects connus."),
      cat("fournisseurs", "Fournisseurs", "Échanges avec des fournisseurs et prestataires."),
      cat(
        "fournisseurs_factures",
        "Factures",
        "Factures, devis et avis de paiement de fournisseurs.",
        "fournisseurs",
      ),
      cat("projets", "Projets", "Suivi de projets, comptes rendus, documents partagés."),
      cat("interne", "Équipe", "Messages internes : collègues, RH, annonces."),
      cat("outils", "Outils", "Notifications d'outils de travail (tickets, dépôts, agendas, alertes)."),
      cat("prospection", "Démarchage", "Sollicitations commerciales non demandées."),
      cat("newsletters", "Lettres d'information", "Veille, lettres d'information professionnelles."),
    ],
  },
  {
    id: "independant",
    name: "Indépendant / mixte",
    description: "Une boîte qui mélange activité professionnelle et vie personnelle.",
    categories: [
      IMPORTANT,
      cat("pro", "Pro", "Activité professionnelle."),
      cat("pro_clients", "Clients", "Échanges avec des clients ou prospects.", "pro"),
      cat("pro_factures", "Factures et devis", "Factures émises ou reçues, devis, paiements.", "pro"),
      cat("pro_administratif", "Administratif", "URSSAF, impôts, comptabilité, organismes sociaux.", "pro"),
      cat("perso", "Perso", "Vie personnelle."),
      cat("perso_proches", "Proches", "Famille et amis.", "perso"),
      cat("perso_achats", "Achats", "Commandes et livraisons personnelles.", "perso"),
      cat("banque", "Banque", "Relevés et alertes bancaires, pro ou perso."),
      cat("newsletters", "Lettres d'information", "Lettres d'information auxquelles on s'est abonné."),
      cat("promotions", "Promotions", "Offres commerciales, soldes, codes promo."),
    ],
  },
  {
    id: "vide",
    name: "Vide",
    description: "Seulement « Important » : vous construisez votre arbre de Catégories vous-même.",
    categories: [IMPORTANT],
  },
];

/**
 * Contenu de Profil prêt à enregistrer à partir d'un modèle. Réglages prudents : masquage des données
 * personnelles activé, température 0, seuil 0,6, Stratégie par défaut.
 */
export function profileFromTemplate(templateId: string, model: ModelRef): ProfileContent {
  const t = PROFILE_TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new Error(`Modèle de Profil inconnu : ${templateId}`);
  return {
    providerId: model.providerId,
    model: model.model,
    fallback: null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "",
    masking: true,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: t.categories.map((c) => ({ ...c })),
  };
}
