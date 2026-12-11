// Agentic fork: what the dock and the panel's own picture share in one frame.
// The picture is drawn by this extension instead of OpenChamber, so OpenChamber
// never holds the page for a person and never refuses the agent; the service
// keeps who holds control, and every request names the panel's viewer.

export type ControlState = {
  controller: "none" | "user" | "agent";
  viewerInControl: boolean;
};

type Identity = { id: string; frameSeq: number };

let identity: Identity | null = null;

/** The panel's viewer and the frame it last drew, or null before the picture starts. */
export const ownViewer = (): Identity | null => identity;

export const setOwnViewer = (id: string | null): void => {
  identity = id ? { id, frameSeq: 0 } : null;
};

export const setOwnFrameSeq = (frameSeq: number): void => {
  if (identity) identity.frameSeq = frameSeq;
};

/** A viewer id the service accepts: `viewer-` and hex, without needing a secure context. */
export const makeViewerId = (): string => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `viewer-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
};

const listeners = new Set<(state: ControlState) => void>();
let last: ControlState | null = null;

/** The dock passes on each state it reads; the picture shows who holds control from it. */
export const publishControl = (state: ControlState): void => {
  last = state;
  for (const listener of listeners) listener(state);
};

/** Called at once with the last state, as the host's own subscriptions are. */
export const subscribeControl = (listener: (state: ControlState) => void): (() => void) => {
  listeners.add(listener);
  if (last) listener(last);
  return () => listeners.delete(listener);
};
