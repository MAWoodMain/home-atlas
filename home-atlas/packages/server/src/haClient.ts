import type { HaStateSnapshot, HaStatesResponse } from "@home-atlas/shared";
import { ValidationError } from "./store.js";

export const HA_ENTITY_ID_REGEX = /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/;

export function isValidHaEntityId(entityId: string): boolean {
  return HA_ENTITY_ID_REGEX.test(entityId);
}

export interface HomeAssistantClientOptions {
  supervisorToken?: string;
  haUrl?: string;
  haToken?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface RawHaStatePayload {
  entity_id?: unknown;
  state?: unknown;
  attributes?: unknown;
  last_changed?: unknown;
  last_updated?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class HomeAssistantClient {
  private readonly baseUrl: string | null;
  private readonly token: string | null;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: HomeAssistantClientOptions = {}) {
    const supervisorToken =
      "supervisorToken" in options ? options.supervisorToken : process.env.SUPERVISOR_TOKEN;
    const haUrl = "haUrl" in options ? options.haUrl : process.env.HA_URL;
    const haToken = "haToken" in options ? options.haToken : process.env.HA_TOKEN;

    if (supervisorToken && supervisorToken.trim().length > 0) {
      this.baseUrl = "http://supervisor/core/api";
      this.token = supervisorToken.trim();
    } else if (haUrl && haUrl.trim().length > 0 && haToken && haToken.trim().length > 0) {
      this.baseUrl = `${haUrl.trim().replace(/\/+$/, "")}/api`;
      this.token = haToken.trim();
    } else {
      this.baseUrl = null;
      this.token = null;
    }

    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  isConfigured(): boolean {
    return this.baseUrl !== null && this.token !== null;
  }

  async fetchStates(entityIds: string[]): Promise<HaStatesResponse> {
    const invalidIds = entityIds.filter((id) => !isValidHaEntityId(id));
    if (invalidIds.length > 0) {
      throw new ValidationError(
        `Invalid Home Assistant entity ID(s): ${invalidIds.join(", ")}`,
        invalidIds.map((id) => `Invalid entityId: ${id}`)
      );
    }

    if (!this.baseUrl || !this.token) {
      return { connected: false, states: {} };
    }

    const uniqueIds = Array.from(new Set(entityIds));
    if (uniqueIds.length === 0) {
      return { connected: true, states: {} };
    }

    const states: Record<string, HaStateSnapshot> = {};
    let anyReachableResponse = false;

    await Promise.all(
      uniqueIds.map(async (id) => {
        try {
          const url = `${this.baseUrl}/states/${encodeURIComponent(id)}`;
          const res = await this.fetchImpl(url, {
            method: "GET",
            headers: {
              Authorization: `Bearer ${this.token}`,
              Accept: "application/json"
            },
            signal: AbortSignal.timeout(this.timeoutMs)
          });

          if (res.status === 404) {
            anyReachableResponse = true;
            return;
          }
          if (!res.ok) {
            return;
          }

          const raw = (await res.json()) as RawHaStatePayload;
          anyReachableResponse = true;
          const attributes = isPlainObject(raw.attributes) ? raw.attributes : {};
          const entityId = typeof raw.entity_id === "string" ? raw.entity_id : id;

          states[id] = {
            entityId,
            state: raw.state === undefined || raw.state === null ? "unknown" : String(raw.state),
            attributes,
            ...(typeof raw.last_changed === "string" ? { lastChanged: raw.last_changed } : {}),
            ...(typeof raw.last_updated === "string" ? { lastUpdated: raw.last_updated } : {}),
            ...(typeof attributes.friendly_name === "string"
              ? { friendlyName: attributes.friendly_name }
              : {}),
            ...(typeof attributes.unit_of_measurement === "string"
              ? { unitOfMeasurement: attributes.unit_of_measurement }
              : {})
          };
        } catch {
          // Degrade cleanly when Home Assistant is unreachable or times out.
        }
      })
    );

    if (!anyReachableResponse) {
      return { connected: false, states: {} };
    }

    return {
      connected: true,
      states
    };
  }
}
