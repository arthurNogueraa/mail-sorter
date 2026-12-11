import { isIP, connect as tcpConnect } from "node:net";
import { type PeerCertificate, connect as tlsConnect } from "node:tls";
import { ImapFlow } from "imapflow";

export type ImapSecurity = "tls" | "starttls";
export type ImapSettings = {
  host: string;
  port: number;
  security: ImapSecurity;
  user: string;
  password: string;
  /** Empreinte SHA-256 d'un certificat non reconnu que l'admin a choisi de faire confiance. */
  pinnedFingerprint?: string | null;
};
export type ImapFolder = { path: string; name: string; delimiter: string; specialUse?: string };
export type ImapTestResult =
  | { ok: true; capabilities: string[]; folders: ImapFolder[] }
  | { ok: false; kind: "untrusted-certificate"; fingerprint: string; error: string }
  | { ok: false; kind: "auth" | "unreachable" | "no-tls"; error: string };

type Probe =
  | { authorized: boolean; fingerprint: string; pem: string; reason?: string }
  | { unreachable: string };

function toPem(cert: PeerCertificate): string {
  const b64 =
    cert.raw
      .toString("base64")
      .match(/.{1,64}/g)
      ?.join("\n") ?? "";
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
}

/** Ouvre une connexion TLS pour lire le certificat présenté, sans rien envoyer. */
function probeCertificate(host: string, port: number): Promise<Probe> {
  return new Promise((resolve) => {
    const socket = tlsConnect(
      { host, port, servername: isIP(host) ? undefined : host, rejectUnauthorized: false },
      () => {
        const cert = socket.getPeerCertificate();
        resolve({
          authorized: socket.authorized,
          fingerprint: cert.fingerprint256,
          pem: toPem(cert),
          reason: socket.authorizationError?.toString(),
        });
        socket.end();
      },
    );
    socket.setTimeout(10_000, () => {
      socket.destroy();
      resolve({ unreachable: "délai dépassé" });
    });
    socket.on("error", (e) => resolve({ unreachable: e.message }));
  });
}

/** En clair, lit la bannière et les capacités pour savoir si STARTTLS est proposé, sans rien envoyer d'autre. */
function probeStartTls(host: string, port: number): Promise<boolean | "unreachable"> {
  return new Promise((resolve) => {
    let buffer = "";
    const socket = tcpConnect({ host, port });
    socket.setTimeout(10_000, () => {
      socket.destroy();
      resolve("unreachable");
    });
    socket.on("error", () => resolve("unreachable"));
    socket.on("data", (d) => {
      buffer += d.toString();
      if (/^\* OK/m.test(buffer) && !buffer.includes("a1 ")) {
        if (/STARTTLS/i.test(buffer)) {
          socket.end("a0 LOGOUT\r\n");
          return resolve(true);
        }
        if (!buffer.includes("CAPABILITY ")) socket.write("a1 CAPABILITY\r\n");
      }
      if (/^a1 /m.test(buffer)) {
        socket.end("a2 LOGOUT\r\n");
        resolve(/STARTTLS/i.test(buffer));
      }
    });
  });
}

export type ImapFailure = Exclude<ImapTestResult, { ok: true }>;

/**
 * Ouvre une session IMAP sûre : TLS obligatoire, STARTTLS exigé si demandé, certificat non reconnu
 * accepté seulement s'il est épinglé (empreinte vérifiée pendant la poignée de main, avant les identifiants).
 */
export async function openImap(s: ImapSettings): Promise<{ ok: true; client: ImapFlow } | ImapFailure> {
  let tls: Record<string, unknown> = { rejectUnauthorized: true };
  if (s.security === "starttls") {
    const offered = await probeStartTls(s.host, s.port);
    if (offered === "unreachable") {
      return { ok: false, kind: "unreachable", error: `Serveur IMAP injoignable (${s.host}:${s.port}).` };
    }
    if (!offered) {
      return {
        ok: false,
        kind: "no-tls",
        error:
          "Le serveur ne propose pas STARTTLS : connexion refusée pour ne pas envoyer le mot de passe en clair.",
      };
    }
  } else {
    const probe = await probeCertificate(s.host, s.port);
    if ("unreachable" in probe) {
      return { ok: false, kind: "unreachable", error: `Serveur IMAP injoignable (${s.host}:${s.port}).` };
    }
    if (!probe.authorized && probe.fingerprint !== s.pinnedFingerprint) {
      return {
        ok: false,
        kind: "untrusted-certificate",
        fingerprint: probe.fingerprint,
        error: `Certificat non reconnu (${probe.reason ?? "inconnu"}). Vérifiez l'empreinte puis épinglez-la pour lui faire confiance.`,
      };
    }
    const pin = probe.authorized ? undefined : s.pinnedFingerprint;
    if (pin) {
      tls = {
        ca: [probe.pem],
        checkServerIdentity: (_host: string, cert: PeerCertificate) =>
          cert.fingerprint256 === pin ? undefined : new Error("empreinte du certificat différente"),
      };
    }
  }
  const client = new ImapFlow({
    host: s.host,
    port: s.port,
    secure: s.security === "tls",
    doSTARTTLS: s.security === "starttls" ? true : undefined,
    auth: { user: s.user, pass: s.password },
    logger: false,
    tls,
  });
  client.on("error", () => {});
  try {
    await client.connect();
    return { ok: true, client };
  } catch (e) {
    client.close();
    const err = e as { authenticationFailed?: boolean; message?: string };
    if (err.authenticationFailed)
      return { ok: false, kind: "auth", error: "Identifiants refusés par le serveur IMAP." };
    return {
      ok: false,
      kind: "unreachable",
      error: `Connexion IMAP impossible : ${err.message ?? String(e)}`,
    };
  }
}

export async function testImapConnection(s: ImapSettings): Promise<ImapTestResult> {
  const opened = await openImap(s);
  if (!opened.ok) return opened;
  const { client } = opened;
  try {
    const capabilities = [...client.capabilities.keys()].map((c) => c.toUpperCase()).sort();
    const folders = (await client.list()).map((f) => ({
      path: f.path,
      name: f.name,
      delimiter: f.delimiter ?? "/",
      ...(f.specialUse ? { specialUse: f.specialUse } : {}),
    }));
    await client.logout();
    return { ok: true, capabilities, folders };
  } catch (e) {
    client.close();
    return { ok: false, kind: "unreachable", error: `Connexion IMAP impossible : ${(e as Error).message}` };
  }
}
