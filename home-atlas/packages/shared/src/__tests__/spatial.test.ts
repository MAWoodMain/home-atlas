import { describe, expect, it } from "vitest";
import {
  computeRoofPeelState,
  normalizedToPixel,
  pixelToNormalized,
  clampNormalized
} from "../spatial.js";
import type { LayerAnchor, ZoomTransitions } from "../types.js";

const CANVAS_SIZE = { width: 800, height: 600 };

const HOME_ANCHOR: LayerAnchor = {
  x: 0.525,
  y: 0.74,
  width: 0.14,
  height: 0.14,
  rotationDeg: 15
};

const TRANSITIONS: ZoomTransitions = {
  peelStartScale: 2.8,
  peelFullScale: 4.2
};

describe("@home-atlas/shared spatial & roof-peel math", () => {
  describe("computeRoofPeelState", () => {
    it("returns peelProgress === 0 and roofOpacity === 1 below peelStartScale", () => {
      const res = computeRoofPeelState(
        { scale: 1.5, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(res.peelProgress).toBe(0);
      expect(res.roofOpacity).toBe(1);
      expect(res.interiorOpacity).toBe(0);
      expect(res.isInteriorContext).toBe(false);
      expect(res.isHomeFocused).toBe(true);
    });

    it("returns peelProgress === 0 right at peelStartScale", () => {
      const res = computeRoofPeelState(
        { scale: 2.8, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(res.peelProgress).toBe(0);
      expect(res.isInteriorContext).toBe(false);
    });

    it("smoothly interpolates 0..1 between peelStartScale and peelFullScale when centered on home", () => {
      const midScale = (TRANSITIONS.peelStartScale + TRANSITIONS.peelFullScale) / 2;
      const res = computeRoofPeelState(
        { scale: midScale, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(res.peelProgress).toBeCloseTo(0.5, 5);
      expect(res.roofOpacity).toBeCloseTo(0.5, 5);
      expect(res.interiorOpacity).toBeCloseTo(0.5, 5);
      expect(res.isInteriorContext).toBe(true);
      expect(res.isHomeFocused).toBe(true);
    });

    it("returns peelProgress === 1 at and above peelFullScale when centered on home", () => {
      const atFull = computeRoofPeelState(
        { scale: 4.2, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(atFull.peelProgress).toBe(1);
      expect(atFull.roofOpacity).toBe(0);
      expect(atFull.interiorOpacity).toBe(1);
      expect(atFull.isInteriorContext).toBe(true);

      const aboveFull = computeRoofPeelState(
        { scale: 6.5, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(aboveFull.peelProgress).toBe(1);
      expect(aboveFull.roofOpacity).toBe(0);
      expect(aboveFull.interiorOpacity).toBe(1);
      expect(aboveFull.isInteriorContext).toBe(true);
    });

    it("stays peeled when panning slightly within the home footprint", () => {
      const res = computeRoofPeelState(
        {
          scale: 4.5,
          centerX: HOME_ANCHOR.x + 0.04,
          centerY: HOME_ANCHOR.y - 0.03
        },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(res.isHomeFocused).toBe(true);
      expect(res.peelProgress).toBe(1);
      expect(res.isInteriorContext).toBe(true);
    });

    it("Review Focus #4: returns peelProgress === 0 and isInteriorContext === false at scale >= peelFullScale when focused on a distant neighbour", () => {
      // House 16 is at (0.2625, 0.74), well outside Home (0.525, 0.74)
      const neighbourWest = computeRoofPeelState(
        { scale: 5.0, centerX: 0.2625, centerY: 0.74 },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(neighbourWest.isHomeFocused).toBe(false);
      expect(neighbourWest.peelProgress).toBe(0);
      expect(neighbourWest.roofOpacity).toBe(1);
      expect(neighbourWest.interiorOpacity).toBe(0);
      expect(neighbourWest.isInteriorContext).toBe(false);

      // House 6 is across the street at (0.5, 0.26)
      const neighbourNorth = computeRoofPeelState(
        { scale: 4.8, centerX: 0.5, centerY: 0.26 },
        CANVAS_SIZE,
        HOME_ANCHOR,
        TRANSITIONS
      );
      expect(neighbourNorth.isHomeFocused).toBe(false);
      expect(neighbourNorth.peelProgress).toBe(0);
      expect(neighbourNorth.isInteriorContext).toBe(false);
    });

    it("respects anchor rotation for elongated footprints and includes all 4 anchor corners", () => {
      const squareCanvas = { width: 800, height: 800 };
      const point = { centerX: 0.5 + 0.08, centerY: 0.5 + 0.08, scale: 5.0 };

      const rotatedPos: LayerAnchor = {
        x: 0.5,
        y: 0.5,
        width: 0.2,
        height: 0.06,
        rotationDeg: 45
      };
      const inside = computeRoofPeelState(point, squareCanvas, rotatedPos, TRANSITIONS);
      expect(inside.isHomeFocused).toBe(true);
      expect(inside.peelProgress).toBe(1);

      const rotatedNeg: LayerAnchor = { ...rotatedPos, rotationDeg: -45 };
      const outside = computeRoofPeelState(point, squareCanvas, rotatedNeg, TRANSITIONS);
      expect(outside.isHomeFocused).toBe(false);
      expect(outside.peelProgress).toBe(0);
      expect(outside.isInteriorContext).toBe(false);

      // All 4 corners of an axis-aligned rectangle remain inside with 1.45 proximity margin
      const axisAligned: LayerAnchor = {
        x: 0.5,
        y: 0.5,
        width: 0.2,
        height: 0.1,
        rotationDeg: 0
      };
      for (const [cx, cy] of [
        [0.4, 0.45],
        [0.6, 0.45],
        [0.4, 0.55],
        [0.6, 0.55]
      ]) {
        const corner = computeRoofPeelState(
          { scale: 5.0, centerX: cx, centerY: cy },
          CANVAS_SIZE,
          axisAligned,
          TRANSITIONS
        );
        expect(corner.isHomeFocused).toBe(true);
      }
    });

    it("evaluates transitions.homeProximityRadius isotropically in pixel space on non-square canvases", () => {
      const wideCanvas = { width: 1600, height: 800 };
      const anchor: LayerAnchor = {
        x: 0.5,
        y: 0.5,
        width: 0.14,
        height: 0.14,
        rotationDeg: 0
      };
      const customTransitions: ZoomTransitions = {
        ...TRANSITIONS,
        homeProximityRadius: 0.1 // 0.1 * min(1600, 800) = 80px
      };

      // Y offset: 0.09 * 800 = 72px <= 80px -> inside
      expect(
        computeRoofPeelState(
          { scale: 5.0, centerX: 0.5, centerY: 0.59 },
          wideCanvas,
          anchor,
          customTransitions
        ).isHomeFocused
      ).toBe(true);

      // Y offset: 0.11 * 800 = 88px > 80px -> outside
      expect(
        computeRoofPeelState(
          { scale: 5.0, centerX: 0.5, centerY: 0.61 },
          wideCanvas,
          anchor,
          customTransitions
        ).isHomeFocused
      ).toBe(false);

      // X offset: 0.045 * 1600 = 72px <= 80px -> inside
      expect(
        computeRoofPeelState(
          { scale: 5.0, centerX: 0.545, centerY: 0.5 },
          wideCanvas,
          anchor,
          customTransitions
        ).isHomeFocused
      ).toBe(true);

      // X offset: 0.06 * 1600 = 96px > 80px -> outside (even though 0.06 < 0.1 in normalized X)
      expect(
        computeRoofPeelState(
          { scale: 5.0, centerX: 0.56, centerY: 0.5 },
          wideCanvas,
          anchor,
          customTransitions
        ).isHomeFocused
      ).toBe(false);
    });

    it("handles peelFullScale <= peelStartScale, non-finite scale, and zero canvasSize safely", () => {
      const stepTransitions: ZoomTransitions = {
        peelStartScale: 3.0,
        peelFullScale: 3.0
      };
      expect(
        computeRoofPeelState(
          { scale: 2.99, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
          CANVAS_SIZE,
          HOME_ANCHOR,
          stepTransitions
        ).peelProgress
      ).toBe(0);
      expect(
        computeRoofPeelState(
          { scale: 3.0, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
          CANVAS_SIZE,
          HOME_ANCHOR,
          stepTransitions
        ).peelProgress
      ).toBe(1);

      for (const badScale of [Number.NaN, Number.POSITIVE_INFINITY]) {
        const res = computeRoofPeelState(
          { scale: badScale, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
          CANVAS_SIZE,
          HOME_ANCHOR,
          TRANSITIONS
        );
        expect(res.peelProgress).toBe(0);
        expect(res.roofOpacity).toBe(1);
        expect(res.interiorOpacity).toBe(0);
        expect(res.isInteriorContext).toBe(false);
      }

      for (const badSize of [
        { width: 0, height: 600 },
        { width: 800, height: 0 }
      ]) {
        const res = computeRoofPeelState(
          { scale: 5.0, centerX: HOME_ANCHOR.x, centerY: HOME_ANCHOR.y },
          badSize,
          HOME_ANCHOR,
          TRANSITIONS
        );
        expect(res).toEqual({
          peelProgress: 0,
          roofOpacity: 1,
          interiorOpacity: 0,
          isInteriorContext: false,
          isHomeFocused: false
        });
      }
    });
  });

  describe("coordinate conversions and clamping", () => {
    it("converts normalized coordinates to pixel coordinates and back", () => {
      const norm = { x: 0.525, y: 0.74 };
      const px = normalizedToPixel(norm, CANVAS_SIZE);
      expect(px).toEqual({ x: 420, y: 444 });

      const roundTrip = pixelToNormalized(px, CANVAS_SIZE);
      expect(roundTrip.x).toBeCloseTo(norm.x, 8);
      expect(roundTrip.y).toBeCloseTo(norm.y, 8);
    });

    it("returns { x: 0, y: 0 } from pixelToNormalized when size has zero or negative dimensions", () => {
      expect(pixelToNormalized({ x: 100, y: 100 }, { width: 0, height: 600 })).toEqual({
        x: 0,
        y: 0
      });
      expect(pixelToNormalized({ x: 100, y: 100 }, { width: 800, height: -50 })).toEqual({
        x: 0,
        y: 0
      });
    });

    it("clamps normalized coordinates to [0, 1]", () => {
      expect(clampNormalized({ x: -0.25, y: 1.4 })).toEqual({ x: 0, y: 1 });
      expect(clampNormalized({ x: 0.3, y: 0.7 })).toEqual({ x: 0.3, y: 0.7 });
      expect(clampNormalized({ x: Number.NaN, y: Number.POSITIVE_INFINITY })).toEqual({
        x: 0,
        y: 0
      });
    });
  });
});
