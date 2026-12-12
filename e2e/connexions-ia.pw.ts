import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";

test("Connexions IA : activer, créer un jeton affiché une fois, l'utiliser en MCP, le révoquer", async ({
  page,
  app,
}) => {
  await signUp(page, app);
  await page.goto(`${app.baseURL}/#/reglages/ia`);
  await page.getByRole("checkbox", { name: "Autoriser les connexions MCP" }).check();
  const tokens = page.getByRole("region", { name: "Jetons MCP" });
  await tokens.getByRole("textbox", { name: "Nom du jeton" }).fill("Claude Code");
  await tokens.getByRole("button", { name: "Créer un jeton" }).click();
  const once = tokens.getByRole("status", { name: "Nouveau jeton" });
  const token = (await once.getByTestId("mcp-token").textContent()) ?? "";
  expect(token).toMatch(/^msk_[0-9a-f]{48}$/);
  await once.getByText("Claude Code", { exact: true }).click();
  await expect(once.locator("pre").first()).toContainText(`${app.baseURL}/mcp`);
  if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/11-connexions-ia.png` });

  // Un client MCP s'en sert (sans cookie de session) : il voit les outils de conception des règles de tri.
  const rpc = (body: unknown) =>
    page.request.post(`${app.baseURL}/mcp`, {
      data: body,
      headers: { authorization: `Bearer ${token}`, cookie: "" },
    });
  const list = await (await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })).json();
  expect(list.result.tools.map((t: { name: string }) => t.name)).toContain("create_profile");
  await (
    await rpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_profiles", arguments: {} },
    })
  ).json();

  await once.getByRole("button", { name: "C'est noté" }).click();
  await expect(once).toBeHidden();
  await page.reload();
  await expect(page.getByRole("region", { name: "Actions des assistants" })).toContainText(
    "Claude Code a listé les règles de tri",
  );
  await tokens.getByRole("button", { name: "Révoquer" }).click();
  await tokens.getByRole("button", { name: "Confirmer la révocation" }).click();
  await expect(tokens.getByText("Claude Code", { exact: true })).toBeHidden();
  expect((await rpc({ jsonrpc: "2.0", id: 3, method: "ping" })).status()).toBe(401);
});
