/**
 * Découpe un fichier mbox (variantes mboxo et mboxrd) en sources RFC 822. Un message commence par une
 * ligne « From  » en début de fichier ou après une ligne vide ; les lignes « >From » sont rétablies.
 */
export function splitMbox(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const messages: string[] = [];
  let current: string[] | null = null;
  lines.forEach((line, i) => {
    const separator = line.startsWith("From ") && (i === 0 || lines[i - 1] === "");
    if (separator) {
      if (current) messages.push(finish(current));
      current = [];
      return;
    }
    current?.push(line.replace(/^>(>*From )/, "$1"));
  });
  if (current) messages.push(finish(current));
  return messages.filter((m) => m.trim().length > 0);
}

/** Retire la ligne vide qui précède le séparateur suivant (elle n'appartient pas au message). */
function finish(lines: string[]): string {
  const copy = [...lines];
  while (copy.length && copy[copy.length - 1] === "") copy.pop();
  return `${copy.join("\n")}\n`;
}
