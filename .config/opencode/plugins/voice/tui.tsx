import { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOTKEY = "ctrl+r";
const LANGUAGE = "ru";
const DATA = join(homedir(), ".local", "share", "opencode-voice");
const MODEL = join(DATA, "models", "gigaam-v4-e2e-rnnt-Q8_0.gguf");
const TRANSCRIBE = join(
  DATA,
  "engines",
  "transcribe-cpp",
  "linux-x64",
  "opencode-voice-transcribe",
);
const RECORDINGS = join(DATA, "recordings");

type VoiceState = "idle" | "recording" | "transcribing";

type RunResult = { code: number | null; stdout: string; stderr: string };

function run(command: string, args: string[]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    proc.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    proc.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    proc.once("error", reject);
    proc.once("close", (code) => resolve({ code, stdout, stderr }));
  });
}

export default Plugin.define({
  id: "voice-dictate",
  setup(ctx) {
    const [state, setState] = createSignal<VoiceState>("idle");
    let recorder: { proc: ChildProcess; file: string } | null = null;
    let transcribing = false;
    let disposed = false;

    const toast = (message: string, variant: "info" | "success" | "warning" | "error" = "info") => {
      if (!disposed) ctx.ui.toast.show({ title: "Voice", message, variant });
    };

    function appendToPrompt(text: string) {
      const input: any = (ctx.renderer as any).currentFocusedRenderable;
      const route: any = ctx.ui.router.current();
      const mode = ctx.keymap.mode.current();
      const canSubmit = ctx.keymap.commands().some((command: any) => command.id === "prompt.submit");
      if (
        !["home", "session"].includes(route?.type) ||
        mode !== "base" ||
        !canSubmit ||
        !input?.focused ||
        input.isDestroyed ||
        typeof input.insertText !== "function" ||
        typeof input.gotoBufferEnd !== "function"
      ) {
        throw new Error("Focus the prompt before inserting the transcription");
      }
      input.gotoBufferEnd();
      input.insertText(text.endsWith(" ") ? text : `${text} `);
      (ctx.renderer as any).requestRender();
    }

    function startRecording() {
      if (!existsSync(MODEL)) throw new Error(`Model not found: ${MODEL}`);
      if (!existsSync(TRANSCRIBE)) throw new Error(`Transcribe binary not found: ${TRANSCRIBE}`);
      mkdirSync(RECORDINGS, { recursive: true });
      const file = join(RECORDINGS, `voice-${Date.now()}.wav`);
      const proc = spawn(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "pulse", "-i", "default", "-ar", "16000", "-ac", "1", "-y", file],
        { stdio: "ignore" },
      );
      const active = { proc, file };
      recorder = active;
      proc.once("error", (error) => {
        if (recorder?.proc === proc) recorder = null;
        setState("idle");
        toast(`Recorder error: ${error.message}`, "error");
      });
      proc.once("exit", () => {
        if (recorder?.proc === proc) {
          recorder = null;
          setState("idle");
        }
      });
      setState("recording");
    }

    function stopRecording(): Promise<string> {
      return new Promise((resolve, reject) => {
        const active = recorder;
        if (!active) return resolve("");
        recorder = null;
        const { proc, file } = active;
        if (proc.exitCode !== null || proc.signalCode !== null) return resolve(file);
        const timer = setTimeout(() => {
          if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
        }, 2000);
        proc.once("exit", () => {
          clearTimeout(timer);
          resolve(file);
        });
        proc.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
        proc.kill("SIGINT");
      });
    }

    async function transcribe(file: string): Promise<string> {
      const result = await run(TRANSCRIBE, ["--model", MODEL, "--file", file, "--language", LANGUAGE]);
      if (result.code !== 0) {
        throw new Error(result.stderr.trim().split("\n").at(-1) || `transcribe exited with ${result.code}`);
      }
      return result.stdout.trim();
    }

    async function toggle() {
      if (transcribing) {
        toast("Transcription is already running", "warning");
        return;
      }
      if (recorder) {
        let file = "";
        try {
          file = await stopRecording();
          setState("transcribing");
          transcribing = true;
          if (!file || !existsSync(file) || statSync(file).size <= 44) {
            toast("No audio captured", "warning");
            return;
          }
          const text = await transcribe(file);
          if (!text) {
            toast("Nothing recognized", "warning");
            return;
          }
          appendToPrompt(text);
          toast("Transcribed", "success");
        } catch (error) {
          toast(error instanceof Error ? error.message : String(error), "error");
        } finally {
          transcribing = false;
          if (file) rmSync(file, { force: true });
          setState("idle");
        }
        return;
      }
      try {
        startRecording();
      } catch (error) {
        setState("idle");
        toast(error instanceof Error ? error.message : String(error), "error");
      }
    }

    ctx.keymap.layer(() => ({
      mode: "global",
      priority: 100,
      commands: [
        {
          id: "voice.dictate",
          title: "Voice: dictate",
          description: "Toggle voice recording and insert the transcript into the prompt",
          group: "Voice",
          bind: HOTKEY,
          palette: true,
          slash: { name: "voice", aliases: ["dictate"] },
          run: async () => {
            await toggle();
          },
        },
      ],
    }));

    ctx.ui.slot({
      append: "prompt.footer.status",
      render: () => {
        const current = state();
        if (current === "idle") return null as any;
        return (
          <text fg={ctx.theme.text.base} wrapMode="none">
            {current === "recording" ? "● REC" : "… transcribing"}
          </text>
        );
      },
    });

    return () => {
      disposed = true;
      if (recorder) {
        const { proc, file } = recorder;
        recorder = null;
        proc.kill("SIGINT");
        setTimeout(() => rmSync(file, { force: true }), 500);
      }
    };
  },
});
