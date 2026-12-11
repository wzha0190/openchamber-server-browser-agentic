// Agentic fork: the shared browser's picture, drawn by the panel itself.
//
// With `service.surface`, OpenChamber draws the picture, and while a person holds
// it OpenChamber refuses the agent's browser actions before they reach this
// extension. Drawing it here instead leaves OpenChamber without a surface to
// hold: the service decides who holds control, a person's input never blocks
// the agent when `agentTakesControl` is on, and "Hand back to agent" only tells a
// waiting agent the person is done. Frames, input, size and copy go through the
// host's `serviceRequest` to the service's `/viewer/*` routes.
import {
  SURFACE_DIMENSION_MAX,
  SURFACE_INPUT_BATCH_MAX,
  SURFACE_TEXT_MAX,
  type HostClient,
  type SurfaceInputEvent,
  type SurfaceModifiers,
} from "@openchamber/sdk";
import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";

import { t } from "../messages.ts";
import { withLocale } from "./service.ts";
import {
  makeViewerId,
  setOwnFrameSeq,
  setOwnViewer,
  subscribeControl,
  type ControlState,
} from "./viewer-bridge.ts";

// Under the host's 20 s limit for a text serviceRequest.
const FRAME_WAIT_MS = 10_000;
const RETRY_MS = 1_000;
const MIN_POLL_MS = 250;
const RESIZE_DEBOUNCE_MS = 120;
// A touch that moves this far (CSS px) scrolls the page instead of tapping it.
const TOUCH_SLOP = 8;
const WHEEL_LINE = 40;
const WHEEL_PAGE = 800;

type FrameMeta = {
  seq: number;
  width: number;
  height: number;
  mime: string;
  title?: string;
  agentActive?: boolean;
};

type Shown = { bitmap: ImageBitmap; width: number; height: number };
type Placement = { x: number; y: number; width: number; height: number };

/** The service's frame: what the host's headers said, and the picture in base64. */
export const readFrame = (body: string): { meta: FrameMeta; image: Uint8Array } | null => {
  try {
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object") return null;
    const { seq, width, height, mime, data } = value as Record<string, unknown>;
    if (
      !Number.isSafeInteger(seq) ||
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      typeof mime !== "string" ||
      typeof data !== "string"
    ) {
      return null;
    }
    const binary = atob(data);
    const image = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) image[index] = binary.charCodeAt(index);
    return { meta: value as FrameMeta, image };
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      // atob's refusal; not every DOM's DOMException is the global one.
      (error instanceof Error && error.name === "InvalidCharacterError")
    )
      return null;
    throw error;
  }
};

const modifiersOf = (event: MouseEvent | KeyboardEvent | WheelEvent): SurfaceModifiers => ({
  alt: event.altKey,
  ctrl: event.ctrlKey,
  meta: event.metaKey,
  shift: event.shiftKey,
});

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const Viewer = (props: { host: HostClient }): JSX.Element => {
  const [control, setControl] = createSignal<ControlState | null>(null);
  const [agentActive, setAgentActive] = createSignal(false);
  const [hasFrame, setHasFrame] = createSignal(false);
  const [stale, setStale] = createSignal(false);

  let stage!: HTMLDivElement;
  let canvas!: HTMLCanvasElement;
  let keys!: HTMLTextAreaElement;

  const viewer = makeViewerId();
  let shown: Shown | null = null;
  let placement: Placement | null = null;
  let lastSeq = 0;
  let queue: SurfaceInputEvent[] = [];
  let sending = false;
  let staleTimer: ReturnType<typeof setTimeout> | undefined;

  const mine = (): boolean => control()?.viewerInControl === true;
  const message = (): string | null => {
    const current = control();
    if (current?.controller === "user")
      return t(current.viewerInControl ? "viewer.youControl" : "viewer.otherControls");
    return agentActive() ? t("viewer.agentActive") : null;
  };

  // The picture at its own size when it fits, scaled down when it does not, centred.
  const draw = (): void => {
    const ratio = window.devicePixelRatio || 1;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!shown) {
      placement = null;
      return;
    }
    const scale = Math.min(1, canvas.width / shown.width, canvas.height / shown.height);
    const drawnWidth = shown.width * scale;
    const drawnHeight = shown.height * scale;
    const x = Math.floor((canvas.width - drawnWidth) / 2);
    const y = Math.floor((canvas.height - drawnHeight) / 2);
    context.drawImage(shown.bitmap, x, y, drawnWidth, drawnHeight);
    placement = {
      x: x / ratio,
      y: y / ratio,
      width: drawnWidth / ratio,
      height: drawnHeight / ratio,
    };
  };

  // A position in the panel as frame pixels, or null outside the picture.
  const toFrame = (clientX: number, clientY: number): { x: number; y: number } | null => {
    if (!shown || !placement) return null;
    const box = canvas.getBoundingClientRect();
    const x = ((clientX - box.left - placement.x) * shown.width) / placement.width;
    const y = ((clientY - box.top - placement.y) * shown.height) / placement.height;
    if (x < 0 || y < 0 || x >= shown.width || y >= shown.height) return null;
    return { x: Math.round(x), y: Math.round(y) };
  };

  const showStale = (): void => {
    setStale(true);
    clearTimeout(staleTimer);
    staleTimer = setTimeout(() => setStale(false), 2_500);
  };

  // One batch at a time, in order, as the host sent them.
  const pump = async (): Promise<void> => {
    if (sending) return;
    sending = true;
    try {
      while (queue.length > 0) {
        const events = queue.slice(0, SURFACE_INPUT_BATCH_MAX);
        queue = queue.slice(events.length);
        try {
          const result = await props.host.serviceRequest(
            withLocale({
              method: "POST",
              path: "/viewer/input",
              body: JSON.stringify({ viewer, frameSeq: lastSeq, events }),
            }),
          );
          if (result.status === 409) showStale();
        } catch {
          // The service restarts or is gone; the next input tries again.
        }
      }
    } finally {
      sending = false;
    }
  };

  const send = (event: SurfaceInputEvent): void => {
    const previous = queue.at(-1);
    // Moves queued behind one another only need the last.
    if (
      event.type === "pointer" &&
      event.action === "move" &&
      previous?.type === "pointer" &&
      previous.action === "move" &&
      previous.buttons === event.buttons
    ) {
      queue[queue.length - 1] = event;
    } else {
      queue.push(event);
    }
    void pump();
  };

  const copy = async (): Promise<void> => {
    await pump();
    try {
      const result = await props.host.serviceRequest(
        withLocale({ method: "GET", path: "/viewer/clipboard" }),
      );
      if (result.status !== 200) return;
      const text: unknown = JSON.parse(result.body).text;
      if (typeof text === "string" && text) await props.host.writeClipboard(text);
    } catch {
      // Nothing to copy, or the host's window is not focused.
    }
  };

  const handBack = async (): Promise<void> => {
    keys.blur();
    await pump();
    await props.host
      .serviceRequest(
        withLocale({ method: "POST", path: "/viewer/release", body: JSON.stringify({ viewer }) }),
      )
      .catch(() => {});
  };

  onSettled(() => {
    setOwnViewer(viewer);
    let alive = true;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    let reportedSize = "";
    let touch: { id: number; x: number; y: number; scrolling: boolean } | null = null;

    const stopControl = subscribeControl((state) => setControl(state));

    const reportSize = (): void => {
      const ratio = window.devicePixelRatio || 1;
      const width = Math.min(SURFACE_DIMENSION_MAX, Math.round(stage.clientWidth * ratio));
      const height = Math.min(SURFACE_DIMENSION_MAX, Math.round(stage.clientHeight * ratio));
      if (width < 1 || height < 1) return;
      const size = `${width}x${height}`;
      if (size === reportedSize) return;
      reportedSize = size;
      void props.host
        .serviceRequest(
          withLocale({
            method: "POST",
            path: "/viewer/resize",
            body: JSON.stringify({ width, height }),
          }),
        )
        .then(
          (result) => {
            if (result.status !== 200) reportedSize = "";
          },
          () => {
            reportedSize = "";
          },
        );
    };
    const resized = new ResizeObserver(() => {
      draw();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(reportSize, RESIZE_DEBOUNCE_MS);
    });
    resized.observe(stage);

    // Long polls for the next frame, one at a time, like the host's own viewer.
    const frames = async (): Promise<void> => {
      while (alive) {
        const asked = Date.now();
        try {
          const result = await props.host.serviceRequest(
            withLocale({
              method: "GET",
              path: "/viewer/frame",
              query: { after: String(lastSeq), wait: String(FRAME_WAIT_MS) },
            }),
          );
          if (!alive) return;
          if (result.status === 204) {
            // A service that answers at once instead of waiting is not polled in a tight loop.
            if (Date.now() - asked < MIN_POLL_MS) await delay(MIN_POLL_MS);
            continue;
          }
          const packed = result.status === 200 ? readFrame(result.body) : null;
          if (!packed) {
            await delay(RETRY_MS);
            continue;
          }
          const bitmap = await createImageBitmap(
            new Blob([packed.image as Uint8Array<ArrayBuffer>], { type: packed.meta.mime }),
          );
          if (!alive) {
            bitmap.close();
            return;
          }
          shown?.bitmap.close();
          shown = { bitmap, width: packed.meta.width, height: packed.meta.height };
          lastSeq = packed.meta.seq;
          setOwnFrameSeq(lastSeq);
          setAgentActive(packed.meta.agentActive === true);
          setHasFrame(true);
          draw();
        } catch {
          if (!alive) return;
          await delay(RETRY_MS);
        }
      }
    };

    let frameLoop: Promise<void> | null = null;
    const stopReady = props.host.onReady(() => {
      if (frameLoop) return;
      frameLoop = frames();
      reportSize();
    });

    const pointer = (
      event: PointerEvent,
      action: "down" | "up" | "move",
      position = toFrame(event.clientX, event.clientY),
    ): void => {
      if (!position) return;
      send({
        type: "pointer",
        action,
        x: position.x,
        y: position.y,
        button: Math.max(0, event.button),
        buttons: event.buttons,
        modifiers: modifiersOf(event),
      });
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === "touch") {
        touch = { id: event.pointerId, x: event.clientX, y: event.clientY, scrolling: false };
        return;
      }
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      keys.focus({ preventScroll: true });
      pointer(event, "down");
    };
    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerType === "touch") {
        if (!touch || touch.id !== event.pointerId) return;
        const dx = event.clientX - touch.x;
        const dy = event.clientY - touch.y;
        if (!touch.scrolling && Math.hypot(dx, dy) < TOUCH_SLOP) return;
        touch.scrolling = true;
        touch.x = event.clientX;
        touch.y = event.clientY;
        const position = toFrame(event.clientX, event.clientY);
        if (position) {
          send({
            type: "wheel",
            ...position,
            deltaX: -dx,
            deltaY: -dy,
            modifiers: modifiersOf(event),
          });
        }
        return;
      }
      // Hovering is looking: it goes only while this viewer holds the page or a button is down.
      if (event.buttons === 0 && !mine()) return;
      pointer(event, "move");
    };
    const onPointerUp = (event: PointerEvent): void => {
      if (event.pointerType === "touch") {
        const tap = touch && touch.id === event.pointerId && !touch.scrolling;
        touch = null;
        if (!tap) return;
        const position = toFrame(event.clientX, event.clientY);
        if (!position) return;
        const base = { type: "pointer", ...position, button: 0, modifiers: modifiersOf(event) };
        send({ ...base, action: "down", buttons: 1 } as SurfaceInputEvent);
        send({ ...base, action: "up", buttons: 0 } as SurfaceInputEvent);
        return;
      }
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      pointer(event, "up");
    };
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const position = toFrame(event.clientX, event.clientY);
      if (!position) return;
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? WHEEL_LINE
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? WHEEL_PAGE
            : 1;
      send({
        type: "wheel",
        ...position,
        deltaX: event.deltaX * unit,
        deltaY: event.deltaY * unit,
        modifiers: modifiersOf(event),
      });
    };
    const onContextMenu = (event: MouseEvent): void => event.preventDefault();

    // Keys go from a hidden field over the picture, so pasting and composing work.
    const chord = (event: KeyboardEvent, letter: string): boolean =>
      (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === letter;
    const key = (event: KeyboardEvent, action: "down" | "up"): void => {
      if (event.isComposing || event.key === "Process" || event.key === "Dead") return;
      // The paste chord stays with the browser, which then fires paste with the text.
      if (chord(event, "v")) return;
      event.preventDefault();
      send({
        type: "key",
        action,
        key: event.key,
        code: event.code,
        ...(event.keyCode > 0 && event.keyCode <= 255 ? { keyCode: event.keyCode } : {}),
        modifiers: modifiersOf(event),
      });
      if (action === "down" && chord(event, "c")) void copy();
    };
    const onKeyDown = (event: KeyboardEvent): void => key(event, "down");
    const onKeyUp = (event: KeyboardEvent): void => key(event, "up");
    const onPaste = (event: ClipboardEvent): void => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (text) send({ type: "text", text: text.slice(0, SURFACE_TEXT_MAX) });
    };
    const onCompositionEnd = (event: CompositionEvent): void => {
      if (event.data) send({ type: "text", text: event.data.slice(0, SURFACE_TEXT_MAX) });
      keys.value = "";
    };
    const onInput = (): void => {
      if (!keys.matches(":focus") || keys.value === "") return;
      // Text a key did not send (a mobile keyboard's suggestion, for one).
      const text = keys.value;
      keys.value = "";
      send({ type: "text", text: text.slice(0, SURFACE_TEXT_MAX) });
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", onContextMenu);
    keys.addEventListener("keydown", onKeyDown);
    keys.addEventListener("keyup", onKeyUp);
    keys.addEventListener("paste", onPaste);
    keys.addEventListener("compositionend", onCompositionEnd);
    keys.addEventListener("input", onInput);

    return () => {
      alive = false;
      stopReady();
      stopControl();
      resized.disconnect();
      clearTimeout(resizeTimer);
      clearTimeout(staleTimer);
      shown?.bitmap.close();
      shown = null;
      setOwnViewer(null);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      keys.removeEventListener("keydown", onKeyDown);
      keys.removeEventListener("keyup", onKeyUp);
      keys.removeEventListener("paste", onPaste);
      keys.removeEventListener("compositionend", onCompositionEnd);
      keys.removeEventListener("input", onInput);
    };
  });

  return (
    <>
      <div class="viewer-bar" hidden={!message() && !stale()} role="status">
        <span class="viewer-message">{stale() ? t("viewer.stale") : message()}</span>
        <Show when={mine()}>
          <button
            type="button"
            class="dialog-button viewer-hand-back"
            title={t("viewer.handBackTitle")}
            onClick={() => void handBack()}
          >
            {t("viewer.handBack")}
          </button>
        </Show>
      </div>
      <div
        class="viewer-stage"
        ref={(node) => (stage = node)}
        data-agent-active={agentActive() ? "true" : "false"}
      >
        <canvas
          class="viewer-canvas"
          ref={(node) => (canvas = node)}
          role="img"
          aria-label={t("viewer.label")}
        />
        <textarea
          class="viewer-keys"
          ref={(node) => (keys = node)}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          aria-label={t("viewer.label")}
        />
        <p class="viewer-empty" hidden={hasFrame()}>
          {t("viewer.empty")}
        </p>
      </div>
    </>
  );
};
