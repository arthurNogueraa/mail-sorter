# PROTOTYPE JETABLE : validation de Bun

Ticket : « Valider Bun : imapflow, bun:sqlite et sidecar Tauri notarisé ».
Vérifie qu'un binaire `bun build --compile` sait faire IMAP (imapflow), SQLite (Drizzle + bun:sqlite), servir une UI React via Hono, tourner dans Docker et en sidecar Tauri.

- `bun run dev` : lance le serveur en mode dev
- `bun run compile` : binaire macOS dans `dist/`
- `bun run compile:linux` : binaire Linux arm64 pour Docker
- `./dist/mail-sorter-proto --data-dir ./data-PROTOTYPE --imap ./imap-test.local.json`, puis http://127.0.0.1:4810
