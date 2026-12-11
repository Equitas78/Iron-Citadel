export interface MobileEnvSignals {
  userAgent: string;
  maxTouchPoints: number;
  hasCoarsePointer: boolean;
  innerWidth: number;
  innerHeight: number;
  search: string;
}

const PHONE_UA_RE =
  /Android.*Mobile|iPhone|iPod|Windows Phone|webOS|BlackBerry|Opera Mini|IEMobile|Mobile/i;

export function isPhoneDevice(signals: MobileEnvSignals): boolean {
  const params = new URLSearchParams(signals.search);
  const override = params.get('mobile');
  if (override === '1' || override === 'true') return true;
  if (override === '0' || override === 'false') return false;

  if (PHONE_UA_RE.test(signals.userAgent)) {
    return true;
  }

  const shortSide = Math.min(signals.innerWidth, signals.innerHeight);
  const hasTouch = signals.hasCoarsePointer || signals.maxTouchPoints > 0;
  if (hasTouch && shortSide > 0 && shortSide <= 900) {
    return true;
  }

  return false;
}

export function detectCurrentPhoneDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const hasCoarsePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(any-pointer: coarse)').matches
      : false;

  return isPhoneDevice({
    userAgent: navigator.userAgent || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    hasCoarsePointer,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    search: window.location.search || '',
  });
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export function isCurrentlyFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function requestAppFullscreen(
  target?: HTMLElement | null
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isCurrentlyFullscreen()) return true;

  const el = (target ?? document.documentElement) as WebkitElement;
  try {
    if (typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen({ navigationUI: 'hide' }).catch(() => el.requestFullscreen());
      return true;
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Some mobile browsers (e.g. iOS Safari or restricted iframes) disallow Fullscreen API
  }
  return false;
}

export async function exitAppFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as WebkitDocument;
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (
      doc.webkitFullscreenElement &&
      typeof doc.webkitExitFullscreen === 'function'
    ) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore errors when exiting fullscreen
  }
}
