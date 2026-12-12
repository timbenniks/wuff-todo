import test from "node:test";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "esbuild";

const web = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { chromium, expect } = web("@playwright/test");
test("workspace settings handle first selection, lost response retry and clearing at small widths", async (t) => {
  const bundle = await build({
    stdin: {
      resolveDir: resolve("apps/web"),
      loader: "tsx",
      contents: `
 import {createRoot} from "react-dom/client";
 import {RuntimeContext} from "@wuff/ui/features/runtime";
 import {MissionSettingsPanel} from "./src/modules/mission-control/settings";
 const initial={version:0,listId:null,collectionId:null,lists:[{id:"list",title:"A long list name ".repeat(9)}],collections:[{id:"gallery",name:"Approved designs",date:"2026-01-02"}]};
 window.requests=[];
 const api=async(path,method,input)=>{
 window.requests.push(input);
 if(window.requests.length===1)throw Error("Connection interrupted");
 return {...initial,...input,version:input.version+1}
 };
 createRoot(document.querySelector("main")).render(<RuntimeContext.Provider value={{api}}><MissionSettingsPanel initial={initial}/></RuntimeContext.Provider>);
 `,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    plugins: [
      {
        name: "navigation",
        setup(b) {
          b.onResolve({ filter: /^next\/(link|navigation)$/ }, ({ path }) => ({
            path,
            namespace: "stub",
          }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents:
              'export const useRouter=()=>({refresh(){}});export default "a"',
          }));
        },
      },
    ],
  });
  const postcss = createRequire(web.resolve("@tailwindcss/postcss"))("postcss");
  const from = resolve("apps/web/src/app/globals.css");
  const css = await postcss([web("@tailwindcss/postcss")()]).process(
    await readFile(from, "utf8"),
    { from },
  );
  const browser = await chromium.launch(
    existsSync("/usr/bin/chromium")
      ? { executablePath: "/usr/bin/chromium" }
      : { channel: "chrome" },
  );
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("http://localhost/**", (route: any) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><main class="empire-settings-content"></main>',
    }),
  );
  await page.goto("http://localhost/");
  await page.addStyleTag({ content: css.css });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const save = page.getByRole("button", { name: "Save settings" });
  await expect(save).toBeDisabled();
  await page.keyboard.press("Tab");
  const list = page.getByLabel("Dashboard list");
  await expect(list).toBeFocused();
  await list.press("ArrowDown");
  await page.getByLabel("Featured collection").selectOption("gallery");
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await save.click();
  await expect(save).toBeDisabled();
  await list.selectOption("");
  await save.click();
  await expect(save).toBeDisabled();
  const [first, retry, clear] = await page.evaluate(
    () => (window as any).requests,
  );
  expect(first).toEqual(retry);
  expect(first).toMatchObject({
    listId: "list",
    collectionId: "gallery",
    version: 0,
  });
  expect(clear).toMatchObject({
    listId: null,
    collectionId: "gallery",
    version: 1,
  });
  expect(clear.operationId).not.toEqual(first.operationId);
});
