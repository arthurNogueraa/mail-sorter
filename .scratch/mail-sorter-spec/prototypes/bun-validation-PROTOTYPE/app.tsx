// PROTOTYPE : page React embarquée dans le binaire.
import React, { useState } from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [out, setOut] = useState<string>("");
  const call = async (path: string) => {
    setOut("…");
    const r = await fetch(path, { method: "POST" });
    setOut(JSON.stringify(await r.json(), null, 2));
  };
  return (
    <main style={{ font: "14px system-ui", padding: 24 }}>
      <h1>PROTOTYPE · validation Bun</h1>
      <p>React rendu depuis le binaire compilé.</p>
      <button onClick={() => call("/api/imap-check")}>Test IMAP</button>{" "}
      <button onClick={() => call("/api/db-check")}>Test SQLite</button>
      <pre style={{ background: "#f4f4f2", padding: 12 }}>{out}</pre>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
