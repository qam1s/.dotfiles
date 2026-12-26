import { Plugin } from "@opencode/plugin/tui";
import { BoxRenderable, ImageRenderable, imageInfo } from "@opentui/core";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, isAbsolute, resolve } from "node:path";

const LANG = "image";
const EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);
const sizes = new Map<string, { key: string; size: Size }>();

type Size = { width: number; height: number };

function parse(input: string): { path: string; size: Size } | undefined {
  const line = input
    .split(/\r?\n/)
    .map((value) => value.trim())
    .find(Boolean);
  if (!line) return;
  const expanded = line.startsWith("~/") ? resolve(homedir(), line.slice(2)) : line;
  if (!isAbsolute(expanded)) return;
  if (!EXTENSIONS.has(extname(expanded).toLowerCase())) return;
  if (!existsSync(expanded)) return;
  let stat;
  try {
    stat = statSync(expanded);
  } catch {
    return;
  }
  if (!stat.isFile()) return;
  const key = `${stat.mtimeMs}:${stat.size}`;
  const cached = sizes.get(expanded);
  if (cached?.key === key) return { path: expanded, size: cached.size };
  try {
    const info = imageInfo(new Uint8Array(readFileSync(expanded)));
    if (!info.width || !info.height) return;
    const size = { width: info.width, height: info.height };
    sizes.set(expanded, { key, size });
    return { path: expanded, size };
  } catch {
    return;
  }
}

function cellAspect(renderer: any): number {
  const resolution = renderer.resolution;
  const tw = renderer.terminalWidth;
  const th = renderer.terminalHeight;
  if (!resolution || !tw || !th) return 2;
  const cellWidth = resolution.width / tw;
  const cellHeight = resolution.height / th;
  if (cellWidth > 0 && cellHeight > 0) return cellHeight / cellWidth;
  return 2;
}

export default Plugin.define({
  id: "inline-image",
  setup(context) {
    return context.markdown.registerCodeBlockRenderer(LANG, (block) => {
      if (!block.closed) return;
      const parsed = parse(block.text);
      if (!parsed) return;

      const renderer = context.renderer as any;
      const columns = Math.max(20, renderer.width - 6);
      const maxHeight = Math.max(12, Math.floor(renderer.height * 0.8));
      const aspect = (parsed.size.width / parsed.size.height) * cellAspect(renderer);
      const height = Math.max(1, Math.min(maxHeight, Math.round(columns / aspect)));

      const box = new BoxRenderable(context.renderer, {
        paddingLeft: 3,
        paddingTop: 1,
        paddingBottom: 1,
        flexShrink: 0,
        width: "100%",
      });
      box.add(
        new ImageRenderable(context.renderer, {
          source: parsed.path,
          fit: "fit",
          protocol: "auto",
          width: "100%",
          height,
        }),
      );
      return box;
    });
  },
});
