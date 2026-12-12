import { test, type TestContext } from "node:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "esbuild";

const requireWeb = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
const { chromium, expect } = requireWeb("@playwright/test");

async function mount(t: TestContext, route: "batch" | "queue") {
  // Mount the workspace with local navigation so hit testing exercises the
  // actual card layout without a Next server or private artwork fixtures.
  const bundle = await build({
    stdin: {
      resolveDir: resolve("apps/web"),
      loader: "tsx",
      contents: `
        import {createRoot} from "react-dom/client";
        import {BatchReviewWorkspace} from "./src/modules/mission-control/batch-review";
        import {ReviewWorkspace} from "./src/modules/mission-control/review-workspace";
        import "./src/modules/mission-control/review-workspace.css";
        const artwork = ["One","Two"].map(title => ({
          title, version:"v001", versionId:"sha256:"+title,
          src:"data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'/>"
        }));
        const batch = {id:"demo", number:1, name:"Demo", collectionName:"Demo",
          collectionId:"icons", kind:{id:"apps",label:"Icons"}, snapshotId:"sample",
          state:"pending", artwork};
        createRoot(document.body).render(location.pathname === "/queue"
          ? <ReviewWorkspace page="review-queue" base="/crafts"
              review={{source:"demo", batches:[batch]}} />
          : <BatchReviewWorkspace batch={batch} href="/batch" queue="/queue" page="review-batch" />);
      `,
    },
    plugins: [
      {
        name: "local-navigation",
        setup(build) {
          build.onResolve(
            { filter: /^next\/(navigation|link)$/ },
            ({ path }) => ({ path, namespace: "local" }),
          );
          build.onLoad({ filter: /.*/, namespace: "local" }, () => ({
            contents: `
            export default "a";
            export const usePathname = () => location.pathname;
            export const useSearchParams = () => new URLSearchParams(location.search);
            export const useRouter = () => ({push: url => history.pushState(null, "", url)});
          `,
          }));
        },
      },
    ],
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route(
    "http://localhost/**",
    (route: {
      fulfill(response: { contentType: string; body: string }): Promise<void>;
    }) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><body></body>",
      }),
  );
  await page.goto("http://localhost/" + route);
  for (const file of bundle.outputFiles) {
    if (file.path.endsWith(".css"))
      await page.addStyleTag({ content: file.text });
    else await page.addScriptTag({ content: file.text });
  }
  return page;
}

test("clicking empty space in a queue row opens its batch", async (t) => {
  const page = await mount(t, "queue");
  await page
    .getByRole("article", { name: /Batch 01/ })
    .click({ position: { x: 40, y: 5 } });
  await expect(page).toHaveURL(
    "http://localhost/crafts/artwork-review/batch/demo",
  );
});

test("card body previews in place while the name and image inspect the same version", async (t) => {
  const page = await mount(t, "batch");
  const card = page
    .getByRole("region", { name: "Batch gallery" })
    .getByRole("listitem")
    .filter({ hasText: "Two" });
  const panel = page.getByRole("complementary", { name: "Selected artwork" });
  const checkbox = page.getByRole("checkbox", { name: "Select Two" });
  await page.getByRole("button", { name: "Collapse inspection panel" }).click();
  await card.click({ position: { x: 4, y: 12 } });
  await expect(panel.getByRole("heading", { name: "Two" })).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  await expect(page).toHaveURL("http://localhost/batch");
  await checkbox.check();
  await page.getByRole("button", { name: "Preview One" }).press("Space");
  await expect(panel.getByRole("heading", { name: "One" })).toBeVisible();
  await expect(checkbox).toBeChecked();
  await card.getByRole("link", { name: "Two", exact: true }).click();
  await expect(page).toHaveURL("http://localhost/batch/artwork/Two");
  await page.goBack();
  await card.locator("img").click();
  await expect(page).toHaveURL("http://localhost/batch/artwork/Two");
});
