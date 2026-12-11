// PROTOTYPE (branche prototype/ux-accueil, jetable) : données fictives réalistes pour juger l'accueil.

export type Folder = { id: string; name: string; path: string; color: string; count: number };
export type Status = "rangé" | "laissé" | "à vérifier";
export type Mail = {
  id: string;
  from: string;
  email: string;
  subject: string;
  snippet: string;
  time: string;
  group: "Il y a quelques minutes" | "Ce matin" | "Hier";
  folder: string;
  status: Status;
  confidence: number;
  reason: string;
  scores: { folder: string; score: number }[];
};

export const FOLDERS: Folder[] = [
  { id: "inbox", name: "Reste dans la boîte", path: "INBOX", color: "#8e8e93", count: 9 },
  { id: "factures", name: "Factures", path: "Pro/Factures", color: "#ff9f0a", count: 38 },
  { id: "clients", name: "Clients", path: "Pro/Clients", color: "#0a84ff", count: 21 },
  { id: "famille", name: "Famille", path: "Perso/Famille", color: "#30d158", count: 14 },
  { id: "achats", name: "Achats", path: "Perso/Achats", color: "#bf5af2", count: 27 },
  { id: "newsletters", name: "Newsletters", path: "Lecture/Newsletters", color: "#64d2ff", count: 112 },
  { id: "notifs", name: "Notifications", path: "Lecture/Notifications", color: "#ff375f", count: 64 },
];

export const folderOf = (id: string) => FOLDERS.find((f) => f.id === id) ?? FOLDERS[0];

const s = (pairs: [string, number][]) => pairs.map(([folder, score]) => ({ folder, score }));

export const MAILS: Mail[] = [
  {
    id: "1",
    from: "Jean Dupuis · Acme",
    email: "jean@acme.fr",
    subject: "URGENT : contrat à signer avant ce soir",
    snippet: "Bonjour, pouvez-vous me renvoyer le contrat signé avant 18 h ? Merci d'avance.",
    time: "10:42",
    group: "Il y a quelques minutes",
    folder: "inbox",
    status: "laissé",
    confidence: 0.94,
    reason: "Demande urgente d'un client avec une échéance aujourd'hui : laissé en vue.",
    scores: s([
      ["inbox", 0.94],
      ["clients", 0.81],
      ["factures", 0.04],
    ]),
  },
  {
    id: "2",
    from: "EDF",
    email: "factures@edf.fr",
    subject: "Votre facture de décembre est disponible",
    snippet: "Montant : 84,20 €. Prélèvement le 18/12.",
    time: "10:31",
    group: "Il y a quelques minutes",
    folder: "factures",
    status: "rangé",
    confidence: 0.97,
    reason: "Facture d'énergie mensuelle d'un fournisseur connu.",
    scores: s([
      ["factures", 0.97],
      ["notifs", 0.2],
      ["inbox", 0.02],
    ]),
  },
  {
    id: "3",
    from: "Léa Martin",
    email: "lea.martin@gmail.com",
    subject: "Re: Dîner samedi ?",
    snippet: "Parfait pour 20 h ! J'apporte le dessert 🙂",
    time: "10:12",
    group: "Il y a quelques minutes",
    folder: "famille",
    status: "à vérifier",
    confidence: 0.52,
    reason:
      "Échange personnel, mais l'expéditrice est nouvelle : à ranger dans Famille, ou à garder en vue ?",
    scores: s([
      ["famille", 0.52],
      ["inbox", 0.41],
      ["clients", 0.05],
    ]),
  },
  {
    id: "4",
    from: "Amazon",
    email: "commande@amazon.fr",
    subject: "Votre commande a été expédiée",
    snippet: "Casque Sony WH-1000XM6 · livraison prévue jeudi.",
    time: "09:47",
    group: "Ce matin",
    folder: "achats",
    status: "rangé",
    confidence: 0.95,
    reason: "Suivi de commande d'un site marchand.",
    scores: s([
      ["achats", 0.95],
      ["notifs", 0.4],
    ]),
  },
  {
    id: "5",
    from: "Le Monde",
    email: "newsletter@lemonde.fr",
    subject: "La matinale du 11 décembre",
    snippet: "Les cinq informations à retenir ce matin.",
    time: "08:02",
    group: "Ce matin",
    folder: "newsletters",
    status: "rangé",
    confidence: 0.99,
    reason: "Lettre d'information quotidienne (en-tête List-Unsubscribe).",
    scores: s([["newsletters", 0.99]]),
  },
  {
    id: "6",
    from: "Free",
    email: "noreply@free.fr",
    subject: "Facture Freebox disponible",
    snippet: "Votre facture de 39,99 € est disponible dans votre espace abonné.",
    time: "07:55",
    group: "Ce matin",
    folder: "factures",
    status: "rangé",
    confidence: 0.96,
    reason: "Facture d'abonnement internet.",
    scores: s([
      ["factures", 0.96],
      ["notifs", 0.3],
    ]),
  },
  {
    id: "7",
    from: "GitHub",
    email: "noreply@github.com",
    subject: "[mail-sorter] Release v0.1.2 publiée",
    snippet: "Le workflow Release s'est terminé avec succès.",
    time: "07:40",
    group: "Ce matin",
    folder: "notifs",
    status: "rangé",
    confidence: 0.91,
    reason: "Notification automatique d'un service.",
    scores: s([
      ["notifs", 0.91],
      ["clients", 0.07],
    ]),
  },
  {
    id: "8",
    from: "Sophie Bernard · Atelier B",
    email: "sophie@atelier-b.fr",
    subject: "Devis rénovation cuisine",
    snippet: "Ci-joint le devis révisé, avec l'option plan de travail en chêne.",
    time: "07:12",
    group: "Ce matin",
    folder: "clients",
    status: "à vérifier",
    confidence: 0.58,
    reason: "Devis reçu : proche des Factures, mais ressemble plutôt à un échange client.",
    scores: s([
      ["clients", 0.58],
      ["factures", 0.55],
      ["achats", 0.2],
    ]),
  },
  {
    id: "9",
    from: "Maman",
    email: "maman@orange.fr",
    subject: "Photos de Noël",
    snippet: "Voici les photos du sapin, on vous attend le 24 !",
    time: "Hier",
    group: "Hier",
    folder: "famille",
    status: "rangé",
    confidence: 0.93,
    reason: "Expéditrice déjà rangée dans Famille 12 fois.",
    scores: s([
      ["famille", 0.93],
      ["inbox", 0.3],
    ]),
  },
  {
    id: "10",
    from: "SNCF Connect",
    email: "noreply@sncf-connect.com",
    subject: "Votre e-billet Paris → Lyon",
    snippet: "Départ le 23/12 à 09:04, voiture 12, place 64.",
    time: "Hier",
    group: "Hier",
    folder: "achats",
    status: "rangé",
    confidence: 0.88,
    reason: "Billet de train acheté en ligne.",
    scores: s([
      ["achats", 0.88],
      ["notifs", 0.35],
    ]),
  },
  {
    id: "11",
    from: "Doctolib",
    email: "noreply@doctolib.fr",
    subject: "Rappel : rendez-vous demain à 14 h 30",
    snippet: "Dr Morel, 12 rue des Lilas.",
    time: "Hier",
    group: "Hier",
    folder: "inbox",
    status: "laissé",
    confidence: 0.86,
    reason: "Rappel de rendez-vous imminent : laissé en vue.",
    scores: s([
      ["inbox", 0.86],
      ["notifs", 0.6],
    ]),
  },
  {
    id: "12",
    from: "Substack",
    email: "hello@substack.com",
    subject: "Nouvel article de The Pragmatic Engineer",
    snippet: "How AI is changing code review.",
    time: "Hier",
    group: "Hier",
    folder: "newsletters",
    status: "rangé",
    confidence: 0.98,
    reason: "Lettre d'information à laquelle vous êtes abonné.",
    scores: s([["newsletters", 0.98]]),
  },
];

export const STATS = { today: 142, month: 1284, minutesSaved: 186, costMonth: 1.84, pending: 2 };
