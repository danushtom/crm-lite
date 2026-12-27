// Draws the picture that shows when somebody shares a link, one for every page.
import type { APIRoute } from "astro";
import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { brand } from "../../settings";
import { allTitles } from "../../pages";

const file = "node_modules/@fontsource/outfit/files/outfit-latin-600-normal.woff2";
const fonts = [{ name: "Outfit", data: readFileSync(file), weight: 600 as const }];
const mark = `data:image/svg+xml;base64,${readFileSync("public/favicon.svg").toString("base64")}`;

export async function getStaticPaths() {
  return [...(await allTitles())].map(([path, title]) => ({ params: { page: path === "/" ? "home" : path.slice(1) }, props: { title } }));
}

const box = (style: object, children?: unknown) => ({ type: "div", props: { style: { display: "flex", ...style }, children } });

export const GET: APIRoute = async ({ props }) => {
  const title = String(props.title);
  const picture = box({ width: 1200, height: 630, background: brand.theme, position: "relative", fontFamily: "Outfit" }, [
    { type: "svg", props: { width: 1200, height: 630, viewBox: "0 0 1200 630", style: { position: "absolute", top: 0, left: 0 }, children: { type: "path", props: { d: "M0 540H470L520 470 580 590 630 540H1200", fill: "none", stroke: "#fff", "stroke-width": 8, "stroke-linejoin": "round", "stroke-opacity": 0.55 } } } },
    box({ flexDirection: "column", padding: "72px 80px", width: 1200 }, [
      box({ alignItems: "center", gap: 20, fontSize: 38, color: "#fff" }, [{ type: "img", props: { src: mark, width: 60, height: 60 } }, brand.name]),
      box({ marginTop: 44, fontSize: title.length > 48 ? 64 : 80, letterSpacing: -2, lineHeight: 1.06, color: "#fff", maxWidth: 980 }, title),
    ]),
  ]);
  const svg = await satori(picture as never, { width: 1200, height: 630, fonts });
  return new Response(new Uint8Array(new Resvg(svg).render().asPng()), { headers: { "Content-Type": "image/png" } });
};
