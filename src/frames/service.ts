// What the frames share about the service: every request carries the language
// it answers in, and an error answer carries its message.
import type { GuestServiceRequest } from "@openchamber/sdk";
import { untrack } from "solid-js";

import { getLocale } from "../shared/i18n.ts";
import { ownViewer } from "./viewer-bridge.ts";

/**
 * The locale when the request is sent, never a dependency of what sent it. In the
 * panel, also the panel's own viewer and the frame it last drew (agentic fork).
 */
export const withLocale = <R extends GuestServiceRequest>(request: R): R => {
  const viewer = ownViewer();
  return {
    ...request,
    query: {
      ...request.query,
      locale: untrack(getLocale),
      ...(viewer ? { viewer: viewer.id, frameSeq: String(viewer.frameSeq) } : {}),
    },
  };
};

/** The service's `{ error }`, or null when the body has none. */
export const errorFromBody = (body: string): string | null => {
  try {
    const value: unknown = JSON.parse(body);
    const error = value && typeof value === "object" && "error" in value ? value.error : null;
    return typeof error === "string" && error ? error : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
};
