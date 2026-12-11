export interface MouseLookTracker {
  lastClientX: number | null;
  lastClientY: number | null;
  activeInViewport: boolean;
  normX: number; // -1 (left edge) .. +1 (right edge)
  edgeActive: boolean;
}

export function createMouseLookTracker(): MouseLookTracker {
  return {
    lastClientX: null,
    lastClientY: null,
    activeInViewport: false,
    normX: 0,
    edgeActive: false,
  };
}

export function resetMouseLookTracker(tracker: MouseLookTracker): void {
  tracker.lastClientX = null;
  tracker.lastClientY = null;
  tracker.activeInViewport = false;
  tracker.normX = 0;
  tracker.edgeActive = false;
}

export interface MouseMoveSample {
  isPointerLocked: boolean;
  movementX: number;
  movementY?: number;
  clientX: number;
  clientY?: number;
  rectLeft: number;
  rectTop?: number;
  rectWidth: number;
  rectHeight?: number;
}

/**
 * Computes horizontal & vertical look deltas in pixels for both Pointer Lock and non-locked
 * (iframe / free-cursor) mouse look modes without sudden jumps on first entry.
 */
export function processMouseMove2D(
  tracker: MouseLookTracker,
  sample: MouseMoveSample
): { dx: number; dy: number } {
  if (sample.isPointerLocked) {
    tracker.activeInViewport = true;
    tracker.lastClientX = null;
    tracker.lastClientY = null;
    tracker.normX = 0;
    tracker.edgeActive = false;
    const mx = Math.abs(sample.movementX) > 220 ? 0 : sample.movementX;
    const rawMy = sample.movementY ?? 0;
    const my = Math.abs(rawMy) > 220 ? 0 : rawMy;
    return { dx: mx, dy: my };
  }

  if (sample.clientX === 0 && (sample.clientY === undefined || sample.clientY === 0)) {
    return { dx: 0, dy: 0 };
  }

  const width = Math.max(1, sample.rectWidth);
  const norm = ((sample.clientX - sample.rectLeft) / width) * 2 - 1;
  tracker.normX = Math.max(-1, Math.min(1, norm));
  tracker.activeInViewport = true;

  const clientY = sample.clientY ?? null;

  if (tracker.lastClientX === null) {
    tracker.lastClientX = sample.clientX;
    tracker.lastClientY = clientY;
    tracker.edgeActive = false;
    return { dx: 0, dy: 0 };
  }

  const rawDeltaX = sample.clientX - tracker.lastClientX;
  tracker.lastClientX = sample.clientX;

  let rawDeltaY = 0;
  if (clientY !== null) {
    if (tracker.lastClientY !== null) {
      rawDeltaY = clientY - tracker.lastClientY;
    }
    tracker.lastClientY = clientY;
  }

  const edgeThreshold = 0.8;
  if (tracker.normX >= edgeThreshold && rawDeltaX >= 0) {
    tracker.edgeActive = true;
  } else if (tracker.normX <= -edgeThreshold && rawDeltaX <= 0) {
    tracker.edgeActive = true;
  } else if (Math.abs(tracker.normX) < edgeThreshold) {
    tracker.edgeActive = false;
  }

  return {
    dx: Math.max(-140, Math.min(140, rawDeltaX)),
    dy: Math.max(-110, Math.min(110, rawDeltaY)),
  };
}

/**
 * Backward-compatible horizontal delta helper.
 */
export function processMouseMove(
  tracker: MouseLookTracker,
  sample: MouseMoveSample
): number {
  return processMouseMove2D(tracker, sample).dx;
}

export function handleMouseLeaveViewport(
  tracker: MouseLookTracker,
  sample: {
    isPointerLocked: boolean;
    clientX: number;
    clientY: number;
    rectLeft: number;
    rectTop: number;
    rectWidth: number;
    rectHeight: number;
  }
): void {
  if (sample.isPointerLocked) return;

  const leftEdge = sample.clientX <= sample.rectLeft + 8;
  const rightEdge = sample.clientX >= sample.rectLeft + sample.rectWidth - 8;
  const withinVerticalBand =
    sample.clientY > sample.rectTop + 8 &&
    sample.clientY < sample.rectTop + sample.rectHeight - 8;

  if ((leftEdge || rightEdge) && withinVerticalBand) {
    tracker.activeInViewport = true;
    tracker.normX = leftEdge ? -1 : 1;
    tracker.edgeActive = true;
    tracker.lastClientX = leftEdge
      ? sample.rectLeft
      : sample.rectLeft + sample.rectWidth;
    tracker.lastClientY = sample.clientY;
    return;
  }

  resetMouseLookTracker(tracker);
}

export function computeEdgeTurnPixels(
  tracker: MouseLookTracker,
  isPointerLocked: boolean,
  dt: number
): number {
  if (isPointerLocked || !tracker.activeInViewport || !tracker.edgeActive) return 0;
  const edgeThreshold = 0.8;
  const absX = Math.abs(tracker.normX);
  if (absX < edgeThreshold) return 0;

  const strength = Math.min(1, (absX - edgeThreshold) / (1 - edgeThreshold));
  const clampedStrength = Math.max(0.25, strength);
  return Math.sign(tracker.normX) * clampedStrength * 620 * dt;
}
