// Outil de dev : remplit une Boîte IMAP de TEST avec des emails variés et réalistes, pour essayer le tri
// en conditions réelles. Les emails sont déposés (APPEND) non lus dans le dossier choisi ; l'app les voit
// comme de nouveaux emails (le suivi se fait par UID, pas par date).
//
//   bun scripts/seed-test-mailbox.ts <config.json> [--folder INBOX] [--dry-run]
//
// <config.json> : { host, port, secure, user, password, acceptSelfSigned? } (fichier local, jamais versionné).
// Le mot de passe n'est jamais affiché. À n'utiliser que sur une Boîte jetable : rien n'est supprimé, mais
// une cinquantaine d'emails sont ajoutés.
import { readFileSync } from "node:fs";
import { ImapFlow } from "imapflow";

type Config = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  acceptSelfSigned?: boolean;
};

export type SeedEmail = { from: string; subject: string; text: string; daysAgo: number };

/** Corpus fictif : expéditeurs et sociétés inventés (domaines .example), contenus typiques d'une boîte perso/pro. */
export const SEED_EMAILS: SeedEmail[] = [
  // Factures et paiements
  {
    from: "Électricité Lémanique <factures@ele-lemanique.example>",
    subject: "Votre facture de novembre est disponible",
    text: "Bonjour,\n\nVotre facture n° 2026-11-48213 d'un montant de 87,40 CHF est disponible dans votre espace client. Échéance : 31 décembre 2026.\n\nMerci de votre confiance.",
    daysAgo: 2,
  },
  {
    from: "Télécom Alpin <noreply@telecom-alpin.example>",
    subject: "Facture mobile – décembre 2026",
    text: "Votre facture mensuelle de 49,90 CHF sera prélevée le 15.12.2026. Détail des consommations en pièce jointe.",
    daysAgo: 1,
  },
  {
    from: "Assurance Horizon <service@horizon-assurances.example>",
    subject: "Prime d'assurance ménage 2027",
    text: "Madame, Monsieur,\n\nVeuillez trouver ci-joint votre bulletin de versement pour la prime annuelle 2027 : 312,00 CHF, payable d'ici au 31 janvier.",
    daysAgo: 5,
  },
  {
    from: "Cloudbox <billing@cloudbox.example>",
    subject: "Receipt for your subscription – Invoice #CB-99812",
    text: "Thanks for your payment of USD 9.99 for Cloudbox Plus (monthly). Your next billing date is January 12, 2027.",
    daysAgo: 0,
  },
  {
    from: "Garage du Centre <compta@garage-centre.example>",
    subject: "Facture service véhicule VD 123 456",
    text: "Bonjour,\n\nSuite au service effectué le 3 décembre, voici notre facture de 640,15 CHF. Paiement à 30 jours.\n\nGarage du Centre",
    daysAgo: 8,
  },
  {
    from: "Fiduciaire Martin <secretariat@fid-martin.example>",
    subject: "Rappel : facture impayée n° 2026-311",
    text: "Sauf erreur de notre part, la facture n° 2026-311 du 15 octobre (450 CHF) reste impayée. Merci de procéder au règlement sous 10 jours.",
    daysAgo: 3,
  },
  // Banque
  {
    from: "Banque Cantonale Fictive <notifications@bcf.example>",
    subject: "Nouveau relevé de compte disponible",
    text: "Votre relevé de compte privé de novembre est disponible dans l'e-banking. Pour votre sécurité, nous ne vous enverrons jamais de lien de connexion par email.",
    daysAgo: 4,
  },
  {
    from: "Banque Cantonale Fictive <notifications@bcf.example>",
    subject: "Paiement débité : 1 250,00 CHF",
    text: "Un ordre permanent de 1 250,00 CHF (Loyer – Régie du Lac) a été exécuté le 01.12.2026.",
    daysAgo: 11,
  },
  // Commandes et livraisons
  {
    from: "ShopMax <commandes@shopmax.example>",
    subject: "Confirmation de commande n° 7742-118",
    text: "Merci pour votre commande !\n\n1 × Casque audio sans fil – 129,00 CHF\nLivraison estimée : 16 décembre.\n\nSuivez votre commande depuis votre compte.",
    daysAgo: 2,
  },
  {
    from: "Poste Express <suivi@poste-express.example>",
    subject: "Votre colis arrive demain",
    text: "Le colis 99.00.123456.78901234 sera livré demain entre 9h et 12h. Vous pouvez le rediriger vers un point de retrait.",
    daysAgo: 1,
  },
  {
    from: "ShopMax <commandes@shopmax.example>",
    subject: "Votre colis a été expédié",
    text: "Bonne nouvelle : votre commande n° 7742-118 a quitté notre entrepôt. Numéro de suivi : PX-55120934.",
    daysAgo: 1,
  },
  {
    from: "Librairie Page Blanche <contact@pageblanche.example>",
    subject: "Votre livre est disponible en magasin",
    text: "Bonjour, le livre que vous avez réservé (« Les Saisons du lac ») vous attend en caisse jusqu'au 20 décembre.",
    daysAgo: 6,
  },
  // Newsletters et promotions
  {
    from: "TechHebdo <newsletter@techhebdo.example>",
    subject: "Cette semaine : les puces RISC-V, Rust dans le noyau et 5 outils CLI",
    text: "Au sommaire de TechHebdo n° 212 :\n- RISC-V gagne les serveurs\n- Rust dans le noyau : bilan\n- 5 outils en ligne de commande à adopter\n\nSe désabonner : lien en bas de page.",
    daysAgo: 0,
  },
  {
    from: "ModeCity <promo@modecity.example>",
    subject: "🎁 -40 % sur tout le site, ce week-end seulement",
    text: "Black Friday prolongé ! Profitez de -40 % sur toute la collection hiver avec le code HIVER40. Offre valable jusqu'à dimanche minuit.",
    daysAgo: 1,
  },
  {
    from: "Voyages Évasion <offres@evasion.example>",
    subject: "Dernières places : Lisbonne dès 89 CHF",
    text: "Envie de soleil ? Vols directs Genève–Lisbonne dès 89 CHF aller simple en janvier. Réservez avant le 15 décembre.",
    daysAgo: 3,
  },
  {
    from: "Le Matin Fictif <lettre@matin-fictif.example>",
    subject: "L'essentiel du jour – 12 décembre",
    text: "Les titres du jour : budget cantonal adopté, neige attendue en plaine, la patinoire ouvre ce soir.",
    daysAgo: 0,
  },
  {
    from: "SuperFrais <fidelite@superfrais.example>",
    subject: "Vos bons de réduction de la semaine",
    text: "Cette semaine, 3 bons personnalisés vous attendent : -20 % sur les fromages, 2 pour 1 sur les clémentines, café à -30 %.",
    daysAgo: 2,
  },
  {
    from: "DevConf <hello@devconf.example>",
    subject: "Early bird tickets for DevConf 2027 are live",
    text: "Join 2,000 developers in Lausanne on March 18-19. Early bird pricing ends December 31.",
    daysAgo: 4,
  },
  // Réseaux sociaux et notifications de services
  {
    from: "Pronet <notifications@pronet.example>",
    subject: "Julie Favre a consulté votre profil",
    text: "Julie Favre (Responsable RH chez Alpes Logistique) et 4 autres personnes ont consulté votre profil cette semaine.",
    daysAgo: 1,
  },
  {
    from: "Pronet <notifications@pronet.example>",
    subject: "Vous avez 3 nouvelles invitations",
    text: "Marc, Sophie et Kevin souhaitent rejoindre votre réseau.",
    daysAgo: 5,
  },
  {
    from: "CodeHub <noreply@codehub.example>",
    subject: "[mail-sorter] Run failed: CI – main (a1b2c3d)",
    text: "The workflow run 'CI' failed for branch main.\n\nJob 'e2e' failed after 4m12s. View the logs for details.",
    daysAgo: 0,
  },
  {
    from: "CodeHub <noreply@codehub.example>",
    subject: "[mail-sorter] New issue: Import fails with large mbox files (#42)",
    text: "user42 opened an issue:\n\nWhen importing an mbox file larger than 200 MB the app freezes.",
    daysAgo: 2,
  },
  {
    from: "Sécurité Cloudbox <security@cloudbox.example>",
    subject: "Nouvelle connexion à votre compte",
    text: "Une nouvelle connexion a été détectée depuis Chrome sur macOS (Lausanne, Suisse). Si c'était vous, aucune action n'est requise.",
    daysAgo: 0,
  },
  {
    from: "Calendrier Pro <calendar@agenda-pro.example>",
    subject: "Rappel : Point hebdo équipe – lundi 9h00",
    text: "Ceci est un rappel pour l'événement « Point hebdo équipe », lundi 15 décembre à 9h00 (salle Léman / visio).",
    daysAgo: 0,
  },
  // Travail / clients
  {
    from: "Claire Dubois <claire.dubois@alpes-logistique.example>",
    subject: "Devis refonte site – retour de notre direction",
    text: "Bonjour Arthur,\n\nNotre direction a validé le principe de la refonte. Pourriez-vous nous envoyer une version du devis sans le module e-commerce ? Idéalement avant vendredi.\n\nMerci et belle journée,\nClaire",
    daysAgo: 1,
  },
  {
    from: "Thomas Keller <t.keller@brasserie-kt.example>",
    subject: "Bug sur le formulaire de réservation",
    text: "Salut,\n\nDepuis ce matin, le formulaire de réservation renvoie une erreur quand on choisit plus de 8 personnes. Tu peux regarder rapidement ? On a un gros week-end.\n\nThomas",
    daysAgo: 0,
  },
  {
    from: "Nadia Benali <nadia@studio-nb.example>",
    subject: "Re: Maquettes v2 – application mobile",
    text: "Hello,\n\nJ'ai intégré tes remarques sur l'écran d'accueil. Les nouvelles maquettes sont dans le dossier partagé. On en parle jeudi ?\n\nNadia",
    daysAgo: 2,
  },
  {
    from: "Alpes Logistique – Comptabilité <compta@alpes-logistique.example>",
    subject: "Bon de commande n° BC-2026-0981",
    text: "Veuillez trouver ci-joint notre bon de commande pour la maintenance annuelle 2027 (4 800 CHF HT). Merci de rappeler ce numéro sur votre facture.",
    daysAgo: 3,
  },
  {
    from: "Plateforme Freelance <missions@freelance-ch.example>",
    subject: "Nouvelle mission : Développeur TypeScript (3 mois, remote)",
    text: "Une mission correspond à votre profil : développement d'une API Node/TypeScript pour un acteur de la santé, démarrage janvier, 100 % remote.",
    daysAgo: 4,
  },
  {
    from: "Hébergeur Suisse <support@hebergeur-ch.example>",
    subject: "Maintenance planifiée le 18 décembre (02h00–04h00)",
    text: "Une maintenance de nos serveurs mutualisés aura lieu le 18 décembre entre 02h00 et 04h00. Des coupures de quelques minutes sont possibles.",
    daysAgo: 2,
  },
  {
    from: "Hébergeur Suisse <support@hebergeur-ch.example>",
    subject: "Votre domaine nogadev-demo.example expire dans 30 jours",
    text: "Le renouvellement automatique est désactivé pour ce domaine. Renouvelez-le avant le 11 janvier pour éviter toute interruption.",
    daysAgo: 1,
  },
  // Administratif
  {
    from: "Administration fiscale cantonale <info@impots-vd.example>",
    subject: "Votre déclaration d'impôt 2026 est disponible en ligne",
    text: "Votre déclaration d'impôt 2026 est disponible sur le portail sécurisé. Délai de dépôt : 15 mars 2027.",
    daysAgo: 7,
  },
  {
    from: "Régie du Lac <gerance@regie-lac.example>",
    subject: "Décompte de charges 2025-2026",
    text: "Madame, Monsieur,\n\nVous trouverez ci-joint le décompte de chauffage et frais accessoires. Solde en votre faveur : 142,30 CHF, remboursé sur votre compte.",
    daysAgo: 9,
  },
  {
    from: "Commune de Pully Fictive <greffe@pully-fictive.example>",
    subject: "Ramassage des sapins de Noël",
    text: "Les sapins seront ramassés le 8 janvier. Merci de les déposer sans décorations la veille au soir.",
    daysAgo: 5,
  },
  // Santé
  {
    from: "Cabinet Dr Rochat <rdv@cabinet-rochat.example>",
    subject: "Confirmation de votre rendez-vous du 19 décembre",
    text: "Votre rendez-vous est confirmé le vendredi 19 décembre à 10h30. En cas d'empêchement, merci d'annuler au moins 24h à l'avance.",
    daysAgo: 2,
  },
  {
    from: "Caisse Maladie Santé+ <service@santeplus.example>",
    subject: "Remboursement de prestations",
    text: "Nous avons remboursé 86,50 CHF pour la facture du 21 novembre (pharmacie). Le décompte est disponible dans votre espace assuré.",
    daysAgo: 6,
  },
  // Personnel
  {
    from: "Maman <mireille.noguera@famille.example>",
    subject: "Repas de Noël",
    text: "Coucou,\n\nOn fait le repas le 24 au soir chez nous. Tu peux amener le dessert ? Dis-moi si tu viens avec quelqu'un.\n\nBisous",
    daysAgo: 1,
  },
  {
    from: "Lucas <lucas.m@ami.example>",
    subject: "Ski samedi ?",
    text: "Salut ! Il a bien neigé, ça te dit d'aller aux Diablerets samedi ? Départ 7h30, je conduis.",
    daysAgo: 0,
  },
  {
    from: "Club de tennis du Lac <secretariat@tc-lac.example>",
    subject: "Cotisation 2027 et tournoi interne",
    text: "Chers membres, la cotisation 2027 (280 CHF) est à régler d'ici fin janvier. Inscriptions au tournoi interne ouvertes jusqu'au 10 janvier.",
    daysAgo: 8,
  },
  // Voyages
  {
    from: "AirLéman <reservations@airleman.example>",
    subject: "Votre carte d'embarquement – GVA → BCN, 20 déc.",
    text: "Vol AL 4521 Genève → Barcelone, samedi 20 décembre, départ 07h15, porte attribuée 2h avant. Siège 14C.",
    daysAgo: 0,
  },
  {
    from: "Hôtel Mar Blau <booking@marblau.example>",
    subject: "Confirmation de réservation #HB-55821",
    text: "Nous confirmons votre séjour du 20 au 23 décembre (3 nuits, chambre double vue mer). Total : 384 EUR, payable sur place.",
    daysAgo: 10,
  },
  {
    from: "CFF Fictifs <billets@cff-fictifs.example>",
    subject: "Votre billet : Lausanne → Zurich",
    text: "Billet dégriffé 2e classe, Lausanne 08:20 → Zürich HB 10:28, lundi 15 décembre. Prix : 24,00 CHF.",
    daysAgo: 1,
  },
  // Indésirables / douteux
  {
    from: "Service Client <securite@banque-verif-compte.example>",
    subject: "URGENT : votre compte sera suspendu sous 24h",
    text: "Cher client, suite à une activité inhabituelle, votre compte sera suspendu. Cliquez ici pour vérifier vos informations : http://banque-verif-compte.example/login",
    daysAgo: 0,
  },
  {
    from: "Gagnant International <winner@lotto-prize.example>",
    subject: "Félicitations ! Vous avez gagné 1 000 000 €",
    text: "Votre adresse email a été tirée au sort. Pour recevoir votre gain, envoyez-nous vos coordonnées bancaires et une copie de votre passeport.",
    daysAgo: 2,
  },
  {
    from: "Crypto Boost <invest@cryptoboost.example>",
    subject: "Doublez votre capital en 7 jours",
    text: "Notre algorithme garantit +100 % en une semaine. Places limitées, inscrivez-vous maintenant.",
    daysAgo: 3,
  },
  {
    from: "Livraison <info@colis-attente.example>",
    subject: "Votre colis est en attente : frais de douane 2,99 CHF",
    text: "Votre colis ne peut être livré. Réglez 2,99 CHF de frais de douane via ce lien sous 48h, sinon il sera retourné.",
    daysAgo: 1,
  },
];

function rfc822(e: SeedEmail, to: string, now: Date, i: number): string {
  const date = new Date(now.getTime() - e.daysAgo * 86_400_000 - i * 37 * 60_000);
  const domain = e.from.match(/@([^>]+)>/)?.[1] ?? "seed.example";
  return [
    `From: ${encodeHeader(e.from)}`,
    `To: ${to}`,
    `Subject: ${encodeHeader(e.subject)}`,
    `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <seed-${now.getTime()}-${i}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    e.text,
    "",
  ].join("\r\n");
}

/** En-tête encodé en RFC 2047 dès qu'il contient autre chose que de l'ASCII (le nom seul pour From). */
function encodeHeader(v: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: plage ASCII voulue.
  if (/^[\x00-\x7f]*$/.test(v)) return v;
  const enc = (s: string) => `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
  const m = v.match(/^(.*) (<[^>]+>)$/);
  return m ? `${enc(m[1] as string)} ${m[2]}` : enc(v);
}

if (import.meta.main) {
  const [configPath, ...rest] = process.argv.slice(2);
  if (!configPath) {
    console.error("Usage : bun scripts/seed-test-mailbox.ts <config.json> [--folder INBOX] [--dry-run]");
    process.exit(2);
  }
  const folder = rest.includes("--folder") ? (rest[rest.indexOf("--folder") + 1] ?? "INBOX") : "INBOX";
  const dryRun = rest.includes("--dry-run");
  const cfg = JSON.parse(readFileSync(configPath, "utf8")) as Config;
  const now = new Date();
  if (dryRun) {
    console.log(
      `${SEED_EMAILS.length} emails seraient déposés dans « ${folder} » de ${cfg.user}@${cfg.host}.`,
    );
    process.exit(0);
  }
  const client = new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.password },
    tls: { rejectUnauthorized: !cfg.acceptSelfSigned },
    logger: false,
  });
  await client.connect();
  try {
    let n = 0;
    for (const [i, e] of SEED_EMAILS.entries()) {
      await client.append(folder, rfc822(e, cfg.user, now, i), [], now);
      n++;
    }
    const st = await client.status(folder, { messages: true, unseen: true });
    const total = st ? ` Le dossier compte maintenant ${st.messages} emails, dont ${st.unseen} non lus.` : "";
    console.log(`${n} emails déposés dans « ${folder} » (${cfg.user}@${cfg.host}).${total}`);
  } finally {
    await client.logout();
  }
}
