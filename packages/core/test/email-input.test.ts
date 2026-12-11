import { describe, expect, test } from "bun:test";
import { DEFAULT_INPUT_SETTINGS, type EmailMessage, prepareEmailInput } from "../src/email-input";

const email: EmailMessage = {
  from: { name: "EDF", address: "factures@edf.fr" },
  to: [{ name: "Arthur", address: "moi@exemple.test" }],
  cc: [],
  subject: "Votre facture de décembre",
  date: "2026-12-10T08:30:00.000Z",
  text: "Bonjour,\n\nVotre facture de 84,20 € est disponible.\n\n-- \nService client EDF\n01 23 45 67 89",
  attachments: [{ filename: "facture.pdf", mimeType: "application/pdf" }],
  headers: { listId: "<factures.edf.fr>", listUnsubscribe: "<mailto:stop@edf.fr>" },
};

describe("préparation de l'entrée du modèle", () => {
  test("par défaut : expéditeur, destinataires, sujet, date et corps, sans pièces jointes ni en-têtes de liste", () => {
    const input = prepareEmailInput(email, DEFAULT_INPUT_SETTINGS);
    expect(input).toContain("De : EDF <factures@edf.fr>");
    expect(input).toContain("À : Arthur <moi@exemple.test>");
    expect(input).toContain("Sujet : Votre facture de décembre");
    expect(input).toContain("Date : 2026-12-10");
    expect(input).toContain("Votre facture de 84,20 € est disponible.");
    expect(input).not.toContain("facture.pdf");
    expect(input).not.toContain("List-Id");
  });

  test("retire la signature et les citations", () => {
    const reply: EmailMessage = {
      ...email,
      text: "Oui, on valide.\n\nLe 9 déc. 2026, Paul <paul@acme.io> a écrit :\n> Pouvez-vous valider le devis ?\n> Merci",
    };
    const input = prepareEmailInput(reply, DEFAULT_INPUT_SETTINGS);
    expect(input).toContain("Oui, on valide.");
    expect(input).not.toContain("Pouvez-vous valider");
    expect(prepareEmailInput(email, DEFAULT_INPUT_SETTINGS)).not.toContain("Service client EDF");
  });

  test("convertit un corps uniquement HTML en texte", () => {
    const html: EmailMessage = {
      ...email,
      text: undefined,
      html: "<p>Bonjour <b>Arthur</b>,</p><p>Votre colis arrive.</p>",
    };
    const input = prepareEmailInput(html, DEFAULT_INPUT_SETTINGS);
    expect(input).toContain("Bonjour Arthur");
    expect(input).toContain("Votre colis arrive.");
    expect(input).not.toContain("<p>");
  });

  test("tronque le corps à la limite réglée", () => {
    const long: EmailMessage = { ...email, text: "a".repeat(5000) };
    const input = prepareEmailInput(long, { ...DEFAULT_INPUT_SETTINGS, bodyMaxChars: 100 });
    expect(input).toContain(`${"a".repeat(100)}…`);
    expect(input).not.toContain("a".repeat(101));
  });

  test("ajoute pièces jointes (noms et types) et en-têtes de liste quand ils sont cochés", () => {
    const input = prepareEmailInput(email, {
      ...DEFAULT_INPUT_SETTINGS,
      attachments: true,
      listHeaders: true,
    });
    expect(input).toContain("Pièces jointes : facture.pdf (application/pdf)");
    expect(input).toContain("List-Id : <factures.edf.fr>");
    expect(input).toContain("List-Unsubscribe : <mailto:stop@edf.fr>");
  });
});
