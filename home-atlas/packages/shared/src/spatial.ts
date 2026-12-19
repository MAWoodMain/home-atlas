import type {
  EntityPosition,
  LayerAnchor,
  RoofPeelResult,
  ViewportState,
  ZoomTransitions
} from "./types.js";

const DEFAULT_ANCHOR_PROXIMITY_MARGIN = 1.45;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function normalizedToPixel(
  pos: EntityPosition,
  size: { width: number; height: number }
): { x: number; y: number } {
  return {
    x: pos.x * size.width,
    y: pos.y * size.height
  };
}

export function pixelToNormalized(
  pt: { x: number; y: number },
  size: { width: number; height: number }
): EntityPosition {
  if (size.width <= 0 || size.height <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: pt.x / size.width,
    y: pt.y / size.height
  };
}

export function clampNormalized(pos: EntityPosition): EntityPosition {
  return {
    x: clamp01(pos.x),
    y: clamp01(pos.y)
  };
}

function isViewportCenteredNearAnchor(
  viewport: ViewportState,
  canvasSize: { width: number; height: number },
  homeAnchor: LayerAnchor,
  customProximityRadius?: number
): boolean {
  if (
    canvasSize.width <= 0 ||
    canvasSize.height <= 0 ||
    homeAnchor.width <= 0 ||
    homeAnchor.height <= 0 ||
    !Number.isFinite(viewport.centerX) ||
    !Number.isFinite(viewport.centerY)
  ) {
    return false;
  }

  if (
    customProximityRadius !== undefined &&
    Number.isFinite(customProximityRadius) &&
    customProximityRadius > 0
  ) {
    const dxPx = (viewport.centerX - homeAnchor.x) * canvasSize.width;
    const dyPx = (viewport.centerY - homeAnchor.y) * canvasSize.height;
    return (
      Math.hypot(dxPx, dyPx) <=
      customProximityRadius * Math.min(canvasSize.width, canvasSize.height)
    );
  }

  const dxPx = (viewport.centerX - homeAnchor.x) * canvasSize.width;
  const dyPx = (viewport.centerY - homeAnchor.y) * canvasSize.height;

  const rad = (-homeAnchor.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const localX = dxPx * cos - dyPx * sin;
  const localY = dxPx * sin + dyPx * cos;

  const rx = (homeAnchor.width * canvasSize.width * DEFAULT_ANCHOR_PROXIMITY_MARGIN) / 2;
  const ry = (homeAnchor.height * canvasSize.height * DEFAULT_ANCHOR_PROXIMITY_MARGIN) / 2;

  return (localX * localX) / (rx * rx) + (localY * localY) / (ry * ry) <= 1;
}

/**
 * Computes roof-peel cross-fade progress and interior context state from the
 * current normalized viewport center and zoom scale.
 *
 * When the viewport center lies outside the home anchor proximity ellipse/radius,
 * `peelProgress` remains 0 and `isInteriorContext` stays false regardless of zoom scale.
 */
export function computeRoofPeelState(
  viewport: ViewportState,
  canvasSize: { width: number; height: number },
  homeAnchor: LayerAnchor,
  transitions: ZoomTransitions
): RoofPeelResult {
  const isHomeFocused = isViewportCenteredNearAnchor(
    viewport,
    canvasSize,
    homeAnchor,
    transitions.homeProximityRadius
  );

  if (!isHomeFocused || !Number.isFinite(viewport.scale)) {
    return {
      peelProgress: 0,
      roofOpacity: 1,
      interiorOpacity: 0,
      isInteriorContext: false,
      isHomeFocused
    };
  }

  const { peelStartScale, peelFullScale } = transitions;
  let peelProgress: number;
  if (peelFullScale <= peelStartScale) {
    peelProgress = viewport.scale >= peelStartScale ? 1 : 0;
  } else {
    peelProgress = clamp01(
      (viewport.scale - peelStartScale) / (peelFullScale - peelStartScale)
    );
  }

  return {
    peelProgress,
    roofOpacity: 1 - peelProgress,
    interiorOpacity: peelProgress,
    isInteriorContext: peelProgress > 0,
    isHomeFocused
  };
}
