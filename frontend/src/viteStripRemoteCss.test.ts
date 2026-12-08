import { expect, it } from "vitest";
import { stripRemoteCssImports } from "../vite.config";

type Transform = (code: string, id: string) => { code: string } | null;
const transform = stripRemoteCssImports().transform as unknown as Transform;

it("removes third-party CSS @imports from dependency stylesheets so the CSP cannot block the editor chunk", () => {
  const css = '@import "https://rsms.me/inter/inter.css";\n.puck{color:red}';
  expect(transform(css, "/app/node_modules/@puckeditor/core/dist/index.css")?.code).toBe("\n.puck{color:red}");
  expect(transform("@import url(https://example.invalid/a.css);.a{}", "/app/node_modules/x/a.css?inline")?.code).toBe(".a{}");
});

it("leaves the app's own CSS, local imports and non-CSS files untouched", () => {
  expect(transform('@import "https://fonts.example.invalid/x.css";', "/app/src/index.css")).toBeNull();
  expect(transform('@import "./local.css";.a{}', "/app/node_modules/x/a.css")).toBeNull();
  expect(transform('import "https://x"', "/app/node_modules/x/a.js")).toBeNull();
});
