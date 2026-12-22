import { Plugin } from "@opencode/plugin/tui";

const JUMP_TO_LATEST = "session-jump-to-latest";
const PRE_DELAY_MS = 70;
const BASE_ANIMATION_MS = 240;
const PER_ROW_MS = 6;
const MAX_ANIMATION_MS = 800;
const VERIFY_MS = 120;
const DEADLINE_MS = 2400;
const MAX_SLACK_PUSHES = 24;
const MAX_PATCH_WAIT_FRAMES = 40;

type Message = {
  id?: string;
  type?: string;
  text?: string;
};

type SceneNode = {
  y?: unknown;
  height?: unknown;
  parent?: unknown;
  viewport?: { y?: unknown; height?: unknown };
  findDescendantById?: unknown;
};

type ScrollLike = {
  scrollTo: (position: any) => void;
  scrollTop: number;
  scrollHeight: number;
  stickyScroll?: boolean;
  viewport?: { y?: number; height?: number };
};

type Patch = {
  original: any;
  own: boolean;
  count: number;
  position?: number;
  restored: boolean;
};

type Task = {
  sessionID: string;
  target: string;
  enqueuedAt: number;
  started: number;
  phase: "delay" | "align" | "animating" | "verify";
  scroll?: ScrollLike;
  patch?: Patch;
  targetY?: number;
  slackPushes?: number;
  waitFrames?: number;
  animFrom?: number;
  animTo?: number;
  animStart?: number;
  animFrames?: number;
  lastApplied?: number;
  verifyUntil?: number;
  verifyFrames?: number;
  lastDispatch?: number;
};

function rootOf(ctx: { renderer: unknown }): SceneNode | undefined {
  try {
    const root = (ctx.renderer as { root?: unknown } | undefined)?.root;
    return root && typeof root === "object" ? (root as SceneNode) : undefined;
  } catch {
    return undefined;
  }
}

function findByID(ctx: { renderer: unknown }, id: string): SceneNode | undefined {
  const root = rootOf(ctx);
  if (!root || typeof root.findDescendantById !== "function") return undefined;
  try {
    const node = (root.findDescendantById as (value: string) => unknown).call(root, id);
    return node && typeof node === "object" ? (node as SceneNode) : undefined;
  } catch {
    return undefined;
  }
}

function scrollBoxOf(node: SceneNode | undefined): SceneNode | undefined {
  let current = node?.parent as SceneNode | undefined;
  for (let depth = 0; current && typeof current === "object" && depth < 64; depth++) {
    if (
      typeof (current as any).scrollTo === "function" ||
      typeof (current as any).scrollBy === "function" ||
      typeof (current as any).scrollChildIntoView === "function"
    )
      return current;
    current = current.parent as SceneNode | undefined;
  }
  return undefined;
}

function isUserWithText(message: Message | undefined): boolean {
  return message?.type === "user" && (message.text ?? "").trim().length > 0;
}

function hasUser(messages: readonly Message[], id: string): boolean {
  return messages.some((message) => message?.id === id && isUserWithText(message));
}

function lastUserID(messages: readonly Message[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (isUserWithText(message) && message?.id) return message.id;
  }
  return undefined;
}

export default Plugin.define({
  id: "scroll-anchor",
  setup(ctx) {
    let disposed = false;
    let task: Task | undefined;
    let frameHandler: (() => void) | undefined;
    let scheduled = false;

    const activeSession = () => {
      try {
        const route = ctx.ui.router.current();
        return route?.type === "session" ? route.sessionID : undefined;
      } catch {
        return undefined;
      }
    };

    const mode = () => {
      try {
        return ctx.keymap.mode.current();
      } catch {
        return "";
      }
    };

    const commandsReady = () => {
      const ids = new Set(ctx.keymap.commands().map((command) => command.id));
      return ids.has("session.messages_last_user");
    };

    const awayFromBottom = () => findByID(ctx, JUMP_TO_LATEST) !== undefined;

    const aligned = (target: string): boolean => {
      const node = findByID(ctx, target);
      if (!node) return false;
      if (typeof node.height !== "number" || node.height <= 0) return false;
      const box = scrollBoxOf(node);
      const viewportY = box?.viewport?.y;
      if (typeof viewportY !== "number" || typeof node.y !== "number") return false;
      const top = node.y - viewportY;
      return top >= -1 && top <= 2;
    };

    const dispatch = (id: string) => {
      try {
        ctx.keymap.dispatch(id);
        ctx.renderer.requestRender();
      } catch {}
    };

    const restorePatch = (current: Task) => {
      const patch = current.patch;
      const scroll = current.scroll;
      if (!patch || patch.restored || !scroll) return;
      patch.restored = true;
      try {
        if (patch.own) scroll.scrollTo = patch.original;
        else delete (scroll as any).scrollTo;
      } catch {}
    };

    const patchScroll = (scroll: ScrollLike): Patch | undefined => {
      const own = Object.prototype.hasOwnProperty.call(scroll, "scrollTo");
      const original = scroll.scrollTo;
      const patch: Patch = { original, own, count: 0, restored: false };
      try {
        scroll.scrollTo = function (position: unknown) {
          patch.count++;
          const y =
            typeof position === "number"
              ? position
              : position && typeof position === "object"
                ? (position as { y?: unknown }).y
                : undefined;
          if (typeof y === "number" && Number.isFinite(y)) patch.position = y;
        } as any;
        return patch;
      } catch {
        return undefined;
      }
    };

    const cancelFrame = () => {
      if (frameHandler) {
        try {
          ctx.renderer.off("frame", frameHandler);
        } catch {}
        frameHandler = undefined;
      }
      scheduled = false;
    };

    const finish = () => {
      if (task) restorePatch(task);
      cancelFrame();
      task = undefined;
    };

    const nextFrame = () => {
      if (disposed || scheduled || frameHandler) return;
      scheduled = true;
      try {
        ctx.renderer.requestRender();
        const handler = () => {
          frameHandler = undefined;
          scheduled = false;
          tick();
        };
        frameHandler = handler;
        ctx.renderer.once("frame", handler);
      } catch {
        frameHandler = undefined;
        scheduled = false;
      }
    };

    const beginVerify = (current: Task, now: number) => {
      current.lastDispatch = now;
      current.phase = "verify";
      current.verifyUntil = now + VERIFY_MS;
      current.verifyFrames = 0;
      dispatch("session.messages_last_user");
      nextFrame();
    };

    const tick = () => {
      const current = task;
      if (!current || disposed) return;
      const now = Date.now();
      if (now - current.started > DEADLINE_MS) return finish();
      const sessionID = activeSession();

      if (current.phase === "delay") {
        if (sessionID !== current.sessionID) return nextFrame();
        if (now - current.enqueuedAt < PRE_DELAY_MS) return nextFrame();
        if (mode() !== "base" || !commandsReady()) return nextFrame();
        const messages = ctx.data.session.message.list(current.sessionID) as unknown as readonly Message[] | undefined;
        if (!messages?.length) return nextFrame();
        if (!hasUser(messages, current.target)) return nextFrame();
        const last = lastUserID(messages);
        if (!last) return nextFrame();
        if (last !== current.target) current.target = last;
        const node = findByID(ctx, current.target);
        if (!node || typeof node.height !== "number" || node.height <= 0) return nextFrame();
        const scroll = scrollBoxOf(node) as unknown as ScrollLike | undefined;
        const viewportY = scroll?.viewport?.y;
        if (
          !scroll ||
          typeof scroll.scrollTo !== "function" ||
          typeof scroll.scrollTop !== "number" ||
          typeof scroll.scrollHeight !== "number" ||
          typeof viewportY !== "number" ||
          typeof node.y !== "number" ||
          typeof scroll.viewport?.height !== "number"
        ) {
          current.phase = "verify";
          return beginVerify(current, now);
        }
        const nodeTop = node.y - viewportY;
        current.scroll = scroll;
        if (nodeTop >= -1 && nodeTop <= 2) {
          current.phase = "verify";
          return beginVerify(current, now);
        }
        const patch = patchScroll(scroll);
        if (!patch) {
          current.phase = "verify";
          return beginVerify(current, now);
        }
        current.patch = patch;
        current.targetY = scroll.scrollTop + nodeTop;
        current.slackPushes = 1;
        current.waitFrames = 0;
        current.phase = "align";
        current.lastDispatch = now;
        dispatch("session.messages_last_user");
        return nextFrame();
      }

      if (sessionID !== current.sessionID) return finish();

      if (current.phase === "align") {
        const scroll = current.scroll!;
        const patch = current.patch!;
        current.waitFrames = (current.waitFrames ?? 0) + 1;
        if (patch.count < 1) {
          if (current.waitFrames > MAX_PATCH_WAIT_FRAMES) {
            restorePatch(current);
            current.phase = "verify";
            return beginVerify(current, now);
          }
          return nextFrame();
        }
        const maxScroll = Math.max(0, scroll.scrollHeight - (scroll.viewport?.height ?? 0));
        const targetY = patch.position ?? current.targetY ?? 0;
        current.targetY = targetY;
        if (maxScroll + 0.5 >= targetY || (current.slackPushes ?? 0) >= MAX_SLACK_PUSHES) {
          restorePatch(current);
          const from = scroll.scrollTop;
          current.animFrom = from;
          current.animTo = Math.min(targetY, maxScroll);
          current.animStart = now;
          current.animFrames = 0;
          current.lastApplied = from;
          current.phase = "animating";
          return nextFrame();
        }
        patch.count = 0;
        patch.position = undefined;
        current.slackPushes = (current.slackPushes ?? 0) + 1;
        current.waitFrames = 0;
        current.lastDispatch = now;
        dispatch("session.messages_last_user");
        return nextFrame();
      }

      if (current.phase === "animating") {
        const scroll = current.scroll!;
        if (scroll.stickyScroll) scroll.stickyScroll = false;
        const from = current.animFrom ?? 0;
        const to = current.animTo ?? from;
        const start = current.animStart ?? now;
        const duration = Math.min(MAX_ANIMATION_MS, BASE_ANIMATION_MS + Math.abs(to - from) * PER_ROW_MS);
        const progress = Math.min(1, Math.max(0, (now - start) / duration));
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * progress);
        const maxScroll = Math.max(0, scroll.scrollHeight - (scroll.viewport?.height ?? 0));
        const position = Math.min(maxScroll, from + (to - from) * eased);
        if ((current.animFrames ?? 0) > 0) {
          const expected = current.lastApplied ?? from;
          if (Math.abs(scroll.scrollTop - expected) > 2) return finish();
        }
        try {
          scroll.scrollTo(position);
        } catch {
          return finish();
        }
        current.lastApplied = position;
        current.animFrames = (current.animFrames ?? 0) + 1;
        ctx.renderer.requestRender();
        if (progress >= 1) {
          current.lastDispatch = now;
          current.phase = "verify";
          current.verifyUntil = now + VERIFY_MS;
          current.verifyFrames = 0;
        }
        return nextFrame();
      }

      const scroll = current.scroll;
      if (scroll && scroll.stickyScroll && awayFromBottom()) scroll.stickyScroll = false;
      if (aligned(current.target)) {
        if (!awayFromBottom() && now - (current.lastDispatch ?? 0) > 80) return finish();
        if (now >= (current.verifyUntil ?? 0)) return finish();
        return nextFrame();
      }
      if (!awayFromBottom() && now - (current.lastDispatch ?? 0) > 80) return finish();
      if (now >= (current.verifyUntil ?? 0)) {
        current.verifyFrames = (current.verifyFrames ?? 0) + 1;
        if (current.verifyFrames > 2) return finish();
        return beginVerify(current, now);
      }
      return nextFrame();
    };

    const stopEnqueued = ctx.data.on("session.inbox.enqueued", (event) => {
      if (disposed) return;
      const item = event.data.item;
      if (item.type !== "user") return;
      if (!item.payload.text.trim()) return;
      const sessionID = event.data.sessionID;
      const active = activeSession();
      if (active && active !== sessionID) return;
      finish();
      const now = Date.now();
      task = {
        sessionID,
        target: event.data.inboxID,
        enqueuedAt: now,
        started: now,
        phase: "delay",
      };
      nextFrame();
    });

    return () => {
      disposed = true;
      stopEnqueued();
      finish();
    };
  },
});
