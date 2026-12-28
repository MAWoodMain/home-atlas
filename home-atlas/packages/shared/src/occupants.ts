import type { Occupant, OccupantConfidence, OccupantKind } from "./types.js";

export interface OccupantKindCount {
  kind: OccupantKind;
  label: string;
  hasUncertainty: boolean;
}

export interface OccupantSummary {
  totalActiveEntries: number;
  formerCount: number;
  hasUncertainty: boolean;
  countBadges: OccupantKindCount[];
  namesPreview: string;
}

export const OCCUPANT_KIND_LABELS: Record<OccupantKind, { singular: string; plural: string }> = {
  adult: { singular: "adult", plural: "adults" },
  child: { singular: "child", plural: "children" },
  pet: { singular: "pet", plural: "pets" }
};

export const OCCUPANT_CONFIDENCE_LABELS: Record<
  OccupantConfidence,
  { label: string; symbol: string; shortLabel: string }
> = {
  confirmed: { label: "Confirmed", symbol: "✓", shortLabel: "Confirmed" },
  likely: { label: "Likely", symbol: "~", shortLabel: "Likely" },
  unsure: { label: "Unsure", symbol: "?", shortLabel: "Unsure" }
};

export function formatOccupantPrimaryLabel(occupant: Occupant): string {
  const name = occupant.name?.trim();
  if (name) return name;

  const desc = occupant.description?.trim();
  if (desc) return desc;

  const role = occupant.roleOrSpecies?.trim();
  if (role) return role;

  if (occupant.kind === "child") return "Unnamed child";
  if (occupant.kind === "pet") return "Unnamed pet";
  return "Unnamed person";
}

function parseExactCount(count?: string): number | null {
  if (!count) return 1;
  const trimmed = count.trim();
  if (!trimmed) return 1;
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    return parsed > 0 ? parsed : 1;
  }
  return null;
}

function isCountUncertain(count?: string): boolean {
  if (!count) return false;
  const trimmed = count.trim();
  if (!trimmed) return false;
  return !/^\d+$/.test(trimmed);
}

function formatKindCountLabel(kind: OccupantKind, items: Occupant[]): OccupantKindCount {
  const labels = OCCUPANT_KIND_LABELS[kind];
  let exactTotal = 0;
  const fuzzyParts: string[] = [];
  let hasUncertainty = false;

  for (const item of items) {
    if (item.confidence !== "confirmed" || !item.name?.trim() || isCountUncertain(item.count)) {
      hasUncertainty = true;
    }
    const exact = parseExactCount(item.count);
    if (exact !== null) {
      exactTotal += exact;
    } else if (item.count?.trim()) {
      fuzzyParts.push(item.count.trim());
    }
  }

  let countStr: string;
  let isSingular = false;
  if (fuzzyParts.length === 0) {
    countStr = String(exactTotal);
    isSingular = exactTotal === 1;
  } else if (exactTotal === 0 && fuzzyParts.length === 1) {
    countStr = fuzzyParts[0];
    isSingular = false;
  } else {
    const combined = exactTotal > 0 ? [String(exactTotal), ...fuzzyParts] : fuzzyParts;
    countStr = combined.join("+");
    isSingular = false;
  }

  const noun = isSingular ? labels.singular : labels.plural;
  return {
    kind,
    label: `${countStr} ${noun}`,
    hasUncertainty
  };
}

export function summarizeOccupants(occupants?: Occupant[]): OccupantSummary {
  if (!occupants || occupants.length === 0) {
    return {
      totalActiveEntries: 0,
      formerCount: 0,
      hasUncertainty: false,
      countBadges: [],
      namesPreview: ""
    };
  }

  const active = occupants.filter((o) => !o.former);
  const formerCount = occupants.length - active.length;

  const byKind: Record<OccupantKind, Occupant[]> = {
    adult: [],
    child: [],
    pet: []
  };
  for (const occ of active) {
    byKind[occ.kind].push(occ);
  }

  const countBadges: OccupantKindCount[] = [];
  for (const kind of ["adult", "child", "pet"] as const) {
    if (byKind[kind].length > 0) {
      countBadges.push(formatKindCountLabel(kind, byKind[kind]));
    }
  }

  const hasUncertainty = active.some(
    (occ) =>
      occ.confidence !== "confirmed" ||
      !occ.name?.trim() ||
      isCountUncertain(occ.count)
  );

  const previewParts: string[] = [];
  for (const occ of active) {
    const base = formatOccupantPrimaryLabel(occ);
    const countSuffix =
      occ.count?.trim() && occ.count.trim() !== "1" ? ` (${occ.count.trim()})` : "";
    const uncertaintySuffix =
      occ.confidence === "unsure"
        ? " (?)"
        : occ.confidence === "likely"
          ? " (~)"
          : "";
    previewParts.push(`${base}${countSuffix}${uncertaintySuffix}`);
  }

  return {
    totalActiveEntries: active.length,
    formerCount,
    hasUncertainty,
    countBadges,
    namesPreview: previewParts.join(", ")
  };
}

export function getOccupantSearchText(occupants?: Occupant[]): string {
  if (!occupants || occupants.length === 0) return "";
  const tokens: string[] = [];
  for (const occ of occupants) {
    tokens.push(occ.kind, occ.confidence);
    if (occ.kind === "child") tokens.push("kid", "kids", "children");
    if (occ.kind === "pet") tokens.push("pets", "animal");
    if (occ.kind === "adult") tokens.push("person", "people", "resident");
    if (occ.former) tokens.push("former", "moved out");
    if (occ.name) tokens.push(occ.name);
    if (occ.description) tokens.push(occ.description);
    if (occ.roleOrSpecies) tokens.push(occ.roleOrSpecies);
    if (occ.approxAge) tokens.push(occ.approxAge);
    if (occ.count) tokens.push(occ.count);
    if (occ.contact) tokens.push(occ.contact);
    if (occ.notes) tokens.push(occ.notes);
  }
  return tokens.join(" ");
}
