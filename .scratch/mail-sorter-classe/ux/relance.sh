#!/bin/zsh
# Relance la version de travail (sources) sur 4831 avec un jeton neuf, puis capture. Usage : relance.sh [ONLY=..]
S=/private/tmp/claude-501/-Users-arthur-Dev-apps/08859aac-20c7-436e-84be-4dbee710557a/scratchpad/apercu-dev
D=/Users/arthur/Dev/apps/mail-sorter
P=$(lsof -tiTCP:4831 -sTCP:LISTEN); [ -n "$P" ] && kill $P && sleep 1
rm -f $D/.scratch/mail-sorter-classe/ux/session-4831.json
openssl rand -hex 32 > $S/token
cd $D && (cat $S/token; sleep 86400) | bun apps/server/src/main.ts --data-dir $S/data --host 127.0.0.1 --port 4831 --session-token-stdin > $S/server.log 2>&1 &!
for i in $(seq 1 30); do lsof -iTCP:4831 -sTCP:LISTEN >/dev/null && break; sleep 0.5; done
PORT=4831 bun $D/.scratch/mail-sorter-classe/ux/capture.mjs $(cat $S/token) $D/.scratch/mail-sorter-classe/ux/apres 2>&1 | grep -iE "^error|Error:" | head -3
echo fini
