import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  clampNormalized,
  normalizedToPixel,
  type BootstrapPayload,
  type Entity,
  type EntityPosition,
  type LayerAnchor,
  type LayerDefinition,
  type RoofPeelResult,
  type ViewportState
} from "@home-atlas/shared";
import { assetUrl } from "../api.js";
import type { FloorOverride } from "./FloorSwitcher.js";

const MIN_SCALE = 0.75;

export interface DynamicZoomMetrics {
  homeAnchor: LayerAnchor | undefined;
  fitHomeScale: number;
  maxScale: number;
  targetHomeScale: number;
}

export function getDynamicZoomMetrics(
  bootstrap: BootstrapPayload,
  anchorOverride?: LayerAnchor
): DynamicZoomMetrics {
  const interiorLayers = bootstrap.layers.filter((l) => l.levelGroup === "interior");
  const defaultFloor =
    interiorLayers.find((l) => l.defaultOnZoomIn) ?? interiorLayers[0] ?? null;
  const homeAnchor =
    anchorOverride ??
    defaultFloor?.anchor ??
    interiorLayers.find((l) => l.anchor)?.anchor;
  const { peelFullScale } = bootstrap.manifest.zoomTransitions;

  const fitHomeScale = homeAnchor
    ? Math.min(
        0.46 / Math.max(0.01, homeAnchor.width),
        0.46 / Math.max(0.01, homeAnchor.height)
      )
    : peelFullScale + 0.6;
  const maxScale = Math.max(
    12,
    Math.min(20, Math.ceil(Math.max(fitHomeScale * 1.9, peelFullScale + 0.6)))
  );
  const targetHomeScale = Math.min(
    maxScale,
    Math.max(peelFullScale + 0.6, fitHomeScale)
  );

  return { homeAnchor, fitHomeScale, maxScale, targetHomeScale };
}

export interface ViewportChangeMeta {
  programmatic?: boolean;
}

export interface SpatialCanvasProps {
  bootstrap: BootstrapPayload;
  activeVariantId: string;
  activeFloorId: string | null;
  onActiveFloorChange?: (floorId: string) => void;
  selectedEntityId: string | null;
  onSelectEntity: (entity: Entity | null) => void;
  editMode: boolean;
  onMoveEntityPin?: (entity: Entity, newPos: EntityPosition) => void;
  viewport: ViewportState;
  onViewportChange: (next: ViewportState, meta?: ViewportChangeMeta) => void;
  peelState: RoofPeelResult;
  floorOverride: FloorOverride;
  onFloorOverrideChange?: (next: FloorOverride) => void;
  anchorOverride?: LayerAnchor;
  dataVersion?: number;
}

export interface SpatialCanvasHandle {
  zoomToStreet: () => void;
  zoomToHome: () => void;
  animateToViewport: (target: ViewportState, durationMs?: number) => void;
}

interface PinDragState {
  pointerId: number;
  entity: Entity;
  startClientX: number;
  startClientY: number;
  startPos: EntityPosition;
  isInterior: boolean;
  anchor?: LayerAnchor;
  moved: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function viewportsEqual(a: ViewportState, b: ViewportState): boolean {
  return a.scale === b.scale && a.centerX === b.centerX && a.centerY === b.centerY;
}

function computeDraggedPinPosition(
  drag: PinDragState,
  clientX: number,
  clientY: number,
  fitScale: number,
  baseWidth: number,
  baseHeight: number,
  viewportScale: number
): EntityPosition {
  const effectiveScale = fitScale * viewportScale;
  if (effectiveScale <= 0 || baseWidth <= 0 || baseHeight <= 0) {
    return clampNormalized(drag.startPos);
  }

  const dxStage = (clientX - drag.startClientX) / effectiveScale;
  const dyStage = (clientY - drag.startClientY) / effectiveScale;

  let dxNorm: number;
  let dyNorm: number;

  if (drag.isInterior && drag.anchor && drag.anchor.width > 0 && drag.anchor.height > 0) {
    const rad = (-drag.anchor.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const localDx = dxStage * cos - dyStage * sin;
    const localDy = dxStage * sin + dyStage * cos;
    dxNorm = localDx / (drag.anchor.width * baseWidth);
    dyNorm = localDy / (drag.anchor.height * baseHeight);
  } else {
    dxNorm = dxStage / baseWidth;
    dyNorm = dyStage / baseHeight;
  }

  return clampNormalized({
    x: drag.startPos.x + dxNorm,
    y: drag.startPos.y + dyNorm
  });
}

export function getStreetViewport(): ViewportState {
  return { scale: 1, centerX: 0.5, centerY: 0.5 };
}

export function getHomeViewport(
  bootstrap: BootstrapPayload,
  anchorOverride?: LayerAnchor
): ViewportState {
  const { homeAnchor, targetHomeScale } = getDynamicZoomMetrics(bootstrap, anchorOverride);

  const allEntities = Object.values(bootstrap.entities).flat();
  const homeEntity =
    allEntities.find((e) => e.id === bootstrap.manifest.homeEntityId) ??
    allEntities.find((e) => e.isHome);

  const targetX = homeAnchor?.x ?? homeEntity?.position?.x ?? 0.5;
  const targetY = homeAnchor?.y ?? homeEntity?.position?.y ?? 0.5;

  return {
    scale: Math.max(targetHomeScale, 1),
    centerX: targetX,
    centerY: targetY
  };
}

function getBaseLayer(bootstrap: BootstrapPayload): LayerDefinition {
  return (
    bootstrap.layers.find((l) => l.id === bootstrap.manifest.defaultLayerId) ??
    bootstrap.layers.find((l) => l.kind === "base") ??
    bootstrap.layers[0]
  );
}

export const SpatialCanvas = forwardRef<SpatialCanvasHandle, SpatialCanvasProps>(
  function SpatialCanvas(
    {
      bootstrap,
      activeVariantId,
      activeFloorId,
      selectedEntityId,
      onSelectEntity,
      editMode,
      onMoveEntityPin,
      viewport,
      onViewportChange,
      peelState,
      floorOverride,
      onFloorOverrideChange,
      anchorOverride,
      dataVersion
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const baseLayer = getBaseLayer(bootstrap);
    const baseWidth = baseLayer.dimensions.width;
    const baseHeight = baseLayer.dimensions.height;

    const interiorLayers = useMemo(
      () =>
        bootstrap.layers
          .filter((l) => l.levelGroup === "interior")
          .sort((a, b) => (b.floorOrder ?? 0) - (a.floorOrder ?? 0)),
      [bootstrap.layers]
    );

    const activeFloor = useMemo(() => {
      if (interiorLayers.length === 0) return null;
      return (
        interiorLayers.find((l) => l.id === activeFloorId) ??
        interiorLayers.find((l) => l.defaultOnZoomIn) ??
        interiorLayers[0]
      );
    }, [interiorLayers, activeFloorId]);

    const activeAnchor = anchorOverride ?? activeFloor?.anchor;
    const { maxScale: dynamicMaxScale } = useMemo(
      () => getDynamicZoomMetrics(bootstrap, activeAnchor),
      [bootstrap, activeAnchor]
    );

    const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
      width: baseWidth,
      height: baseHeight
    });
    const [isPanning, setIsPanning] = useState(false);
    const [dragPreview, setDragPreview] = useState<{
      entityId: string;
      pos: EntityPosition;
    } | null>(null);

    const viewportRef = useRef<ViewportState>(viewport);
    const prevViewportPropRef = useRef<ViewportState>(viewport);
    const lastEmittedViewportRef = useRef<ViewportState | null>(null);
    const externalViewportUpdateRef = useRef(false);
    if (!viewportsEqual(prevViewportPropRef.current, viewport)) {
      prevViewportPropRef.current = viewport;
      viewportRef.current = viewport;
      if (
        !lastEmittedViewportRef.current ||
        !viewportsEqual(lastEmittedViewportRef.current, viewport)
      ) {
        externalViewportUpdateRef.current = true;
      }
    }

    const onViewportChangeRef = useRef(onViewportChange);
    onViewportChangeRef.current = onViewportChange;

    const emitViewport = useCallback(
      (nextViewport: ViewportState, meta?: ViewportChangeMeta) => {
        viewportRef.current = nextViewport;
        lastEmittedViewportRef.current = nextViewport;
        if (meta) {
          onViewportChangeRef.current(nextViewport, meta);
        } else {
          onViewportChangeRef.current(nextViewport);
        }
      },
      []
    );

    const onMoveEntityPinRef = useRef(onMoveEntityPin);
    onMoveEntityPinRef.current = onMoveEntityPin;

    const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinDragRef = useRef<PinDragState | null>(null);
    const suppressClickIdRef = useRef<string | null>(null);
    const animFrameRef = useRef<number | null>(null);
    const floorImgRef = useRef<HTMLImageElement | null>(null);
    const prevFloorIdRef = useRef<string | null>(activeFloor?.id ?? null);

    const cancelAnimation = useCallback(() => {
      if (animFrameRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(animFrameRef.current);
      }
      animFrameRef.current = null;
    }, []);

    const cancelAnimationRef = useRef(cancelAnimation);
    cancelAnimationRef.current = cancelAnimation;

    useEffect(() => cancelAnimation, [cancelAnimation]);

    useLayoutEffect(() => {
      if (externalViewportUpdateRef.current) {
        externalViewportUpdateRef.current = false;
        cancelAnimation();
      }
    }, [viewport.scale, viewport.centerX, viewport.centerY, cancelAnimation]);

    useEffect(() => {
      const nextId = activeFloor?.id ?? null;
      const prevId = prevFloorIdRef.current;
      prevFloorIdRef.current = nextId;
      if (!prevId || !nextId || prevId === nextId) return;
      const img = floorImgRef.current;
      if (!img) return;
      img.style.animation = "none";
      void img.offsetWidth;
      img.style.animation = "";
    }, [activeFloor?.id]);

    const animateViewportTo = useCallback(
      (target: ViewportState, durationMs = 420) => {
        cancelAnimation();

        const prefersReducedMotion =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          Boolean(window.matchMedia("(prefers-reduced-motion: reduce)")?.matches);
        const isJsdom =
          typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent ?? "");

        if (
          !Number.isFinite(durationMs) ||
          durationMs <= 0 ||
          prefersReducedMotion ||
          isJsdom ||
          typeof requestAnimationFrame !== "function"
        ) {
          emitViewport(target, { programmatic: true });
          return;
        }

        const start = { ...viewportRef.current };
        if (viewportsEqual(start, target)) {
          return;
        }

        const startTime =
          typeof performance !== "undefined" ? performance.now() : Date.now();

        const step = (now: number) => {
          const currentNow =
            typeof now === "number"
              ? now
              : typeof performance !== "undefined"
                ? performance.now()
                : Date.now();
          const elapsed = Math.max(0, currentNow - startTime);
          const t = Math.min(1, elapsed / durationMs);
          const eased = 1 - Math.pow(1 - t, 3);

          const nextViewport: ViewportState =
            t >= 1
              ? target
              : {
                  scale: start.scale + (target.scale - start.scale) * eased,
                  centerX: start.centerX + (target.centerX - start.centerX) * eased,
                  centerY: start.centerY + (target.centerY - start.centerY) * eased
                };

          emitViewport(nextViewport, { programmatic: true });

          if (t < 1) {
            animFrameRef.current = requestAnimationFrame(step);
          } else {
            animFrameRef.current = null;
          }
        };

        animFrameRef.current = requestAnimationFrame(step);
      },
      [cancelAnimation, emitViewport]
    );

    useImperativeHandle(
      ref,
      () => ({
        zoomToStreet: () => {
          const nextViewport = getStreetViewport();
          onFloorOverrideChange?.("auto");
          animateViewportTo(nextViewport);
        },
        zoomToHome: () => {
          const nextViewport = getHomeViewport(bootstrap, activeAnchor);
          onFloorOverrideChange?.("auto");
          animateViewportTo(nextViewport);
        },
        animateToViewport: (target: ViewportState, durationMs?: number) => {
          animateViewportTo(target, durationMs);
        }
      }),
      [animateViewportTo, bootstrap, activeAnchor, onFloorOverrideChange]
    );

    const measureContainer = useCallback(() => {
      const el = containerRef.current;
      if (!el) return { width: baseWidth, height: baseHeight };
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return { width: rect.width, height: rect.height };
      }
      return { width: baseWidth, height: baseHeight };
    }, [baseWidth, baseHeight]);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      const updateSize = () => {
        const next = measureContainer();
        setContainerSize((prev) =>
          prev.width === next.width && prev.height === next.height ? prev : next
        );
      };

      updateSize();

      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(updateSize);
        observer.observe(el);
        return () => observer.disconnect();
      }
      return undefined;
    }, [measureContainer]);

    const fitScale = useMemo(() => {
      if (
        containerSize.width <= 0 ||
        containerSize.height <= 0 ||
        baseWidth <= 0 ||
        baseHeight <= 0
      ) {
        return 1;
      }
      return Math.min(containerSize.width / baseWidth, containerSize.height / baseHeight);
    }, [containerSize.width, containerSize.height, baseWidth, baseHeight]);

    const effectiveScale = fitScale * viewport.scale;
    const pinInvScale = effectiveScale > 0 ? 1 / effectiveScale : 1;
    const translateX = containerSize.width / 2 - viewport.centerX * baseWidth * effectiveScale;
    const translateY = containerSize.height / 2 - viewport.centerY * baseHeight * effectiveScale;

    const metricsRef = useRef({
      containerWidth: containerSize.width,
      containerHeight: containerSize.height,
      fitScale,
      baseWidth,
      baseHeight,
      maxScale: dynamicMaxScale
    });
    metricsRef.current = {
      containerWidth: containerSize.width,
      containerHeight: containerSize.height,
      fitScale,
      baseWidth,
      baseHeight,
      maxScale: dynamicMaxScale
    };

    // Wheel zoom (non-passive so scrolling does not bubble outside the canvas)
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      const handleWheel = (e: WheelEvent) => {
        e.preventDefault();
        cancelAnimationRef.current();
        const rect = el.getBoundingClientRect();
        const {
          containerWidth,
          containerHeight,
          fitScale: curFit,
          baseWidth: bw,
          baseHeight: bh,
          maxScale
        } = metricsRef.current;
        const curViewport = viewportRef.current;
        const curEffective = curFit * curViewport.scale;
        if (curEffective <= 0 || bw <= 0 || bh <= 0) return;

        const px = rect.width > 0 ? e.clientX - rect.left : containerWidth / 2;
        const py = rect.height > 0 ? e.clientY - rect.top : containerHeight / 2;

        const curTx = containerWidth / 2 - curViewport.centerX * bw * curEffective;
        const curTy = containerHeight / 2 - curViewport.centerY * bh * curEffective;

        const worldX = (px - curTx) / (bw * curEffective);
        const worldY = (py - curTy) / (bh * curEffective);

        const deltaMultiplier =
          e.deltaMode === WheelEvent.DOM_DELTA_LINE
            ? 24
            : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
              ? 250
              : 1;
        const clampedDelta = clamp(e.deltaY * deltaMultiplier, -250, 250);
        const zoomFactor = Math.pow(1.0018, -clampedDelta);
        const nextScale = clamp(curViewport.scale * zoomFactor, MIN_SCALE, maxScale);
        const nextEffective = curFit * nextScale;

        const nextCenterX = clamp(
          worldX - (px - containerWidth / 2) / (bw * nextEffective),
          0,
          1
        );
        const nextCenterY = clamp(
          worldY - (py - containerHeight / 2) / (bh * nextEffective),
          0,
          1
        );

        const nextViewport: ViewportState = {
          scale: nextScale,
          centerX: nextCenterX,
          centerY: nextCenterY
        };
        emitViewport(nextViewport);
      };

      el.addEventListener("wheel", handleWheel, { passive: false });
      return () => {
        el.removeEventListener("wheel", handleWheel);
      };
    }, [emitViewport]);

    // Canvas pointer pan & 2-finger pinch zoom
    const handleCanvasPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      suppressClickIdRef.current = null;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest(".entity-pin")) return;

      cancelAnimationRef.current();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size === 1) {
        setIsPanning(true);
      }
    }, []);

    const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      const pointers = activePointersRef.current;
      if (!pointers.has(e.pointerId)) return;

      cancelAnimationRef.current();
      const prevPoints = Array.from(pointers.entries());
      const prevPt = pointers.get(e.pointerId)!;
      const nextPt = { x: e.clientX, y: e.clientY };

      const {
        containerWidth,
        containerHeight,
        fitScale: curFit,
        baseWidth: bw,
        baseHeight: bh,
        maxScale
      } = metricsRef.current;
      const curViewport = viewportRef.current;
      const curEffective = curFit * curViewport.scale;
      if (curEffective <= 0 || bw <= 0 || bh <= 0) return;

      if (pointers.size === 1) {
        const dx = nextPt.x - prevPt.x;
        const dy = nextPt.y - prevPt.y;
        pointers.set(e.pointerId, nextPt);
        if (dx === 0 && dy === 0) return;

        const nextViewport: ViewportState = {
          scale: curViewport.scale,
          centerX: clamp(curViewport.centerX - dx / (bw * curEffective), 0, 1),
          centerY: clamp(curViewport.centerY - dy / (bh * curEffective), 0, 1)
        };
        emitViewport(nextViewport);
        return;
      }

      if (pointers.size === 2) {
        const otherEntry = prevPoints.find(([id]) => id !== e.pointerId);
        pointers.set(e.pointerId, nextPt);
        if (!otherEntry) return;

        const otherPt = otherEntry[1];
        const prevDist = Math.hypot(prevPt.x - otherPt.x, prevPt.y - otherPt.y);
        const nextDist = Math.hypot(nextPt.x - otherPt.x, nextPt.y - otherPt.y);
        if (prevDist <= 0 || nextDist <= 0) return;

        const prevMidX = (prevPt.x + otherPt.x) / 2;
        const prevMidY = (prevPt.y + otherPt.y) / 2;
        const nextMidX = (nextPt.x + otherPt.x) / 2;
        const nextMidY = (nextPt.y + otherPt.y) / 2;

        const el = containerRef.current;
        const rect = el?.getBoundingClientRect();
        const pxPrev = rect && rect.width > 0 ? prevMidX - rect.left : containerWidth / 2;
        const pyPrev = rect && rect.height > 0 ? prevMidY - rect.top : containerHeight / 2;
        const pxNext = rect && rect.width > 0 ? nextMidX - rect.left : containerWidth / 2;
        const pyNext = rect && rect.height > 0 ? nextMidY - rect.top : containerHeight / 2;

        const curTx = containerWidth / 2 - curViewport.centerX * bw * curEffective;
        const curTy = containerHeight / 2 - curViewport.centerY * bh * curEffective;
        const worldX = (pxPrev - curTx) / (bw * curEffective);
        const worldY = (pyPrev - curTy) / (bh * curEffective);

        const nextScale = clamp(curViewport.scale * (nextDist / prevDist), MIN_SCALE, maxScale);
        const nextEffective = curFit * nextScale;

        const nextViewport: ViewportState = {
          scale: nextScale,
          centerX: clamp(worldX - (pxNext - containerWidth / 2) / (bw * nextEffective), 0, 1),
          centerY: clamp(worldY - (pyNext - containerHeight / 2) / (bh * nextEffective), 0, 1)
        };
        emitViewport(nextViewport);
      }
    }, [emitViewport]);

    const handleCanvasPointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size === 0) {
        setIsPanning(false);
      }
    }, []);

    // Edit-mode pin dragging via window listeners (reliable across real browsers & jsdom)
    useEffect(() => {
      const handleWindowMove = (e: PointerEvent) => {
        const drag = pinDragRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;
        if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;

        const { fitScale: curFit, baseWidth: bw, baseHeight: bh } = metricsRef.current;
        const curEffective = curFit * viewportRef.current.scale;
        if (curEffective <= 0 || bw <= 0 || bh <= 0) return;

        const dxScreen = e.clientX - drag.startClientX;
        const dyScreen = e.clientY - drag.startClientY;
        if (!drag.moved && Math.hypot(dxScreen, dyScreen) < 2) {
          return;
        }
        drag.moved = true;

        const nextPos = computeDraggedPinPosition(
          drag,
          e.clientX,
          e.clientY,
          curFit,
          bw,
          bh,
          viewportRef.current.scale
        );

        setDragPreview({ entityId: drag.entity.id, pos: nextPos });
      };

      const handleWindowUp = (e: PointerEvent) => {
        const drag = pinDragRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;

        pinDragRef.current = null;
        if (drag.moved) {
          const { fitScale: curFit, baseWidth: bw, baseHeight: bh } = metricsRef.current;
          const clientX = Number.isFinite(e.clientX) ? e.clientX : drag.startClientX;
          const clientY = Number.isFinite(e.clientY) ? e.clientY : drag.startClientY;
          const finalPos = computeDraggedPinPosition(
            drag,
            clientX,
            clientY,
            curFit,
            bw,
            bh,
            viewportRef.current.scale
          );

          suppressClickIdRef.current = drag.entity.id;
          setDragPreview(null);
          onMoveEntityPinRef.current?.(drag.entity, finalPos);
        } else {
          setDragPreview(null);
        }
      };

      const handleWindowCancel = (e: PointerEvent) => {
        const drag = pinDragRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;

        pinDragRef.current = null;
        setDragPreview(null);
      };

      window.addEventListener("pointermove", handleWindowMove);
      window.addEventListener("pointerup", handleWindowUp);
      window.addEventListener("pointercancel", handleWindowCancel);
      return () => {
        window.removeEventListener("pointermove", handleWindowMove);
        window.removeEventListener("pointerup", handleWindowUp);
        window.removeEventListener("pointercancel", handleWindowCancel);
      };
    }, []);

    const startPinDrag = useCallback(
      (
        e: React.PointerEvent<HTMLButtonElement>,
        entity: Entity,
        isInterior: boolean,
        anchor?: LayerAnchor
      ) => {
        suppressClickIdRef.current = null;
        if (!editMode || !entity.position) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.stopPropagation();

        pinDragRef.current = {
          pointerId: e.pointerId,
          entity,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPos: { ...entity.position },
          isInterior,
          anchor,
          moved: false
        };
      },
      [editMode]
    );

    const activeVariant =
      baseLayer.variants?.find((v) => v.id === activeVariantId) ?? baseLayer.variants?.[0];
    const baseAsset = activeVariant?.asset ?? baseLayer.asset ?? "";

    let effectiveInteriorOpacity = 0;
    if (activeFloor && activeAnchor) {
      if (floorOverride === "roof") {
        effectiveInteriorOpacity = 0;
      } else if (floorOverride !== "auto") {
        effectiveInteriorOpacity = peelState.isHomeFocused ? 1 : 0;
      } else {
        effectiveInteriorOpacity = peelState.interiorOpacity;
      }
    }

    const isPeeled = effectiveInteriorOpacity > 0.05;
    const showInteriorPins = effectiveInteriorOpacity > 0.25;

    const allEntities = useMemo(
      () => Object.values(bootstrap.entities).flat(),
      [bootstrap.entities]
    );

    const streetEntities = useMemo(
      () => allEntities.filter((entity) => entity.layerId === baseLayer.id),
      [allEntities, baseLayer.id]
    );

    const floorEntities = useMemo(
      () =>
        activeFloor ? allEntities.filter((entity) => entity.layerId === activeFloor.id) : [],
      [allEntities, activeFloor]
    );

    const handlePinClick = useCallback(
      (entity: Entity) => {
        if (suppressClickIdRef.current === entity.id) {
          suppressClickIdRef.current = null;
          return;
        }
        onSelectEntity(entity);
      },
      [onSelectEntity]
    );

    const renderPolygons = (entities: Entity[]) => {
      const polyEntities = entities.filter(
        (entity) => entity.polygon && entity.polygon.length >= 3
      );
      if (polyEntities.length === 0) return null;

      return (
        <svg
          className="spatial-polygon-overlay"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {polyEntities.map((entity) => {
            const points = entity
              .polygon!.map((pt) => `${pt.x * 100},${pt.y * 100}`)
              .join(" ");
            return (
              <polygon
                key={`poly-${entity.id}`}
                className="spatial-polygon-shape"
                points={points}
                data-selected={selectedEntityId === entity.id ? "true" : "false"}
                onClick={() => onSelectEntity(entity)}
              />
            );
          })}
        </svg>
      );
    };

    const renderPins = (entities: Entity[], isInterior: boolean, anchor?: LayerAnchor) => {
      return entities.map((entity) => {
        if (!entity.position) return null;
        const pos =
          dragPreview?.entityId === entity.id ? dragPreview.pos : entity.position;
        const isSelected = selectedEntityId === entity.id;
        const isHome = entity.isHome || entity.id === bootstrap.manifest.homeEntityId;
        const counterRotateDeg = isInterior && anchor ? -anchor.rotationDeg : 0;

        return (
          <button
            key={entity.id}
            type="button"
            className="entity-pin"
            aria-label={entity.title}
            title={entity.title}
            data-entity-id={entity.id}
            data-collection={entity.collection}
            data-interior={isInterior ? "true" : "false"}
            data-selected={isSelected ? "true" : "false"}
            data-home={isHome ? "true" : "false"}
            data-edit-mode={editMode ? "true" : "false"}
            style={
              {
                left: `${pos.x * 100}%`,
                top: `${pos.y * 100}%`,
                "--pin-rot": `${counterRotateDeg}deg`,
                "--pin-inv-scale": String(pinInvScale)
              } as React.CSSProperties
            }
            onPointerDown={(e) => startPinDrag(e, entity, isInterior, anchor)}
            onClick={() => handlePinClick(entity)}
          >
            {entity.shortLabel}
          </button>
        );
      });
    };

    const anchorCenterPx = activeAnchor
      ? normalizedToPixel(
          { x: activeAnchor.x, y: activeAnchor.y },
          { width: baseWidth, height: baseHeight }
        )
      : null;

    return (
      <div
        ref={containerRef}
        className="spatial-canvas"
        data-testid="spatial-canvas"
        data-panning={isPanning ? "true" : "false"}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerEnd}
        onPointerCancel={handleCanvasPointerEnd}
      >
        <div
          className="spatial-stage"
          data-testid="spatial-stage"
          style={{
            width: `${baseWidth}px`,
            height: `${baseHeight}px`,
            transform: `translate(${translateX}px, ${translateY}px) scale(${effectiveScale})`
          }}
        >
          {baseAsset && (
            <img
              className="spatial-layer-img"
              data-testid="base-layer-image"
              src={assetUrl(baseAsset, dataVersion)}
              alt={baseLayer.label}
              draggable={false}
            />
          )}

          {!showInteriorPins && renderPolygons(streetEntities)}
          {!showInteriorPins && renderPins(streetEntities, false)}

          {activeFloor && activeAnchor && anchorCenterPx && (
            <div
              className="interior-floor-overlay"
              data-testid="interior-floor-overlay"
              data-peeled={isPeeled ? "true" : "false"}
              data-floor-override={floorOverride !== "auto" ? "true" : "false"}
              aria-hidden={!isPeeled}
              style={{
                left: `${anchorCenterPx.x}px`,
                top: `${anchorCenterPx.y}px`,
                width: `${activeAnchor.width * baseWidth}px`,
                height: `${activeAnchor.height * baseHeight}px`,
                transform: `translate(-50%, -50%) rotate(${activeAnchor.rotationDeg}deg)`,
                opacity: effectiveInteriorOpacity,
                pointerEvents: isPeeled ? "auto" : "none"
              }}
            >
              {activeFloor.asset && (
                <img
                  ref={floorImgRef}
                  className="spatial-layer-img interior-floor-img"
                  data-testid="interior-floor-image"
                  data-floor-id={activeFloor.id}
                  src={assetUrl(activeFloor.asset, dataVersion)}
                  alt={activeFloor.label}
                  draggable={false}
                />
              )}
              {showInteriorPins && renderPolygons(floorEntities)}
              {showInteriorPins && renderPins(floorEntities, true, activeAnchor)}
            </div>
          )}
        </div>
        <div
          className="roof-focus-vignette"
          data-testid="roof-focus-vignette"
          data-floor-override={floorOverride !== "auto" ? "true" : "false"}
          aria-hidden="true"
          style={{ opacity: effectiveInteriorOpacity * 0.18 }}
        />
      </div>
    );
  }
);
