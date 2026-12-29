import { Plugin } from "@opencode/plugin/tui";
import { spawn } from "node:child_process";

type Editor = {
  isDestroyed?: boolean;
  hasSelection?: () => boolean;
  getSelectedText?: () => string;
  getClipboardText?: (text: string) => string;
  deleteSelectedText?: () => void;
};

type KeyEvent = {
  name?: string;
  baseCode?: number;
  ctrl?: boolean;
  shift?: boolean;
  meta?: boolean;
  option?: boolean;
  super?: boolean;
  hyper?: boolean;
  preventDefault?: () => void;
  stopPropagation?: () => void;
};

function isCutKey(event: KeyEvent): boolean {
  if (!event.ctrl) return false;
  if (event.shift || event.meta || event.option || event.super || event.hyper) return false;
  return (
    event.name?.toLowerCase() === "x" ||
    event.baseCode === 120 ||
    event.baseCode === 88
  );
}

function writeProcess(command: string, args: string[], text: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let proc: ReturnType<typeof spawn>;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(ok);
    };
    try {
      proc = spawn(command, args, { stdio: ["pipe", "ignore", "ignore"] });
    } catch {
      resolve(false);
      return;
    }
    timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {}
      done(false);
    }, 1500);
    proc.once("error", () => done(false));
    proc.once("close", (code) => done(code === 0));
    proc.stdin?.once("error", () => {});
    proc.stdin?.end(text, "utf8");
  });
}

async function writeHostClipboard(text: string): Promise<boolean> {
  const candidates: Array<[string, string[]]> = [];
  if (process.env.WAYLAND_DISPLAY) candidates.push(["wl-copy", []]);
  if (process.env.DISPLAY) {
    candidates.push(["xclip", ["-selection", "clipboard"]]);
    candidates.push(["xsel", ["--clipboard", "--input"]]);
  }
  for (const [command, args] of candidates) {
    if (await writeProcess(command, args, text)) return true;
  }
  return false;
}

function writeOsc52(renderer: any, text: string): boolean {
  try {
    return (
      typeof renderer.copyToClipboardOSC52 === "function" &&
      renderer.copyToClipboardOSC52(text, 0) === true
    );
  } catch {
    return false;
  }
}

export default Plugin.define({
  id: "cut",
  setup(ctx) {
    const renderer = ctx.renderer as any;
    let disposed = false;
    let cutting = false;

    const toastError = (message: string) => {
      if (disposed) return;
      ctx.ui.toast.show({ title: "Cut", message, variant: "error" });
    };

    const focusedEditor = (): Editor | undefined => {
      const focused = renderer.currentFocusedEditor;
      if (!focused || focused.isDestroyed) return undefined;
      if (
        typeof focused.hasSelection !== "function" ||
        typeof focused.getSelectedText !== "function"
      )
        return undefined;
      return focused as Editor;
    };

    const onKeyPress = (event: KeyEvent) => {
      if (disposed || cutting || !isCutKey(event)) return;
      const target = focusedEditor();
      if (!target) return;
      let raw = "";
      try {
        if (!target.hasSelection?.()) return;
        raw = target.getSelectedText?.() ?? "";
      } catch {
        return;
      }
      if (!raw) return;

      event.preventDefault?.();
      event.stopPropagation?.();
      cutting = true;

      let text = raw;
      try {
        text = target.getClipboardText?.(raw) ?? raw;
      } catch {}

      void (async () => {
        let ok = await writeHostClipboard(text);
        if (!ok) ok = writeOsc52(renderer, text);
        if (disposed) return;
        if (!ok) {
          toastError("Failed to copy selection to clipboard");
          return;
        }
        if (target.isDestroyed) return;
        let stillSelected = false;
        try {
          stillSelected = (target.getSelectedText?.() ?? "") === raw;
        } catch {}
        if (!stillSelected) return;
        try {
          if (typeof target.deleteSelectedText === "function") target.deleteSelectedText();
          else ctx.keymap.dispatch("input.delete");
          renderer.requestRender?.();
        } catch (error) {
          toastError(error instanceof Error ? error.message : String(error));
        }
      })()
        .catch((error) => toastError(error instanceof Error ? error.message : String(error)))
        .finally(() => {
          cutting = false;
        });
    };

    renderer.keyInput?.prependListener("keypress", onKeyPress);
    return () => {
      disposed = true;
      try {
        renderer.keyInput?.off("keypress", onKeyPress);
      } catch {}
    };
  },
});
