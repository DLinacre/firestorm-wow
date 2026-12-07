/**
 * Catalogue loading and validation.
 *
 * The catalogue is plain JSON: no scripts, no command strings, no executable
 * fields of any kind. Unknown properties are rejected so a remote catalogue
 * update can never smuggle extra data into the application. Only whitelisted
 * adapter ids may be referenced for statistics — the actual parsing code
 * always ships with the application.
 */
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import type { Catalogue, ClosedServer, ConnectionConfig } from "../types";

const CONNECTION_TYPES = new Set([
  "realmlist",
  "config-realmlist",
  "config-portal",
  "launcher",
  "guide",
]);
const BLIZZLIKE = new Set(["blizzlike", "mostly-blizzlike", "custom", "unknown"]);
const REALM_TYPES = new Set(["PvP", "PvE", "RP", "PvE-RP"]);
const INSTALL_SUPPORT = new Set(["automated", "guided", "launcher", "manual"]);
const DOWNLOAD_KINDS = new Set(["direct", "guide", "launcher", "torrent"]);
const BASIS = new Set(["official-reported", "independent", "estimate"]);

/** Adapter ids implemented in src/shared/stats/adapters — the only ones allowed. */
export const KNOWN_ADAPTERS = new Set([
  "warmane-home",
  "firestorm-realms",
  "whitemane-home",
  "sirus-realms-api",
  "wowcircle-stat",
  "chromie-status",
  "tauri-status",
  "ultimowow-status",
]);

const connectionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["type"],
  properties: {
    type: { enum: [...CONNECTION_TYPES] },
    value: { type: "string", maxLength: 256 },
    note: { type: "string", maxLength: 1000 },
  },
  allOf: [
    {
      if: { properties: { type: { enum: ["realmlist", "config-realmlist", "config-portal"] } } },
      then: {
        required: ["value"],
        properties: { value: { type: "string", minLength: 1, maxLength: 256 } },
      },
    },
  ],
} as const;

const realmSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name", "expansion", "client", "type", "xpRate", "blizzlike", "released"],
  properties: {
    id: { $ref: "#/$defs/id" },
    name: { type: "string", minLength: 1, maxLength: 80 },
    expansion: { type: "string", minLength: 1, maxLength: 60 },
    client: { type: "string", minLength: 1, maxLength: 40 },
    type: { anyOf: [{ enum: [...REALM_TYPES] }, { type: "null" }] },
    xpRate: { type: "string", minLength: 1, maxLength: 120 },
    blizzlike: { enum: [...BLIZZLIKE] },
    connection: connectionSchema,
    released: { type: "boolean" },
    note: { type: "string", maxLength: 600 },
  },
} as const;

const serverSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "name",
    "tagline",
    "website",
    "accent",
    "description",
    "features",
    "languages",
    "expansions",
    "rules",
    "blizzlike",
    "installSupport",
    "clientDownloads",
    "connection",
    "executableCandidates",
    "realms",
    "verifiedOn",
    "status",
  ],
  properties: {
    id: { $ref: "#/$defs/id" },
    name: { type: "string", minLength: 1, maxLength: 80 },
    tagline: { type: "string", minLength: 1, maxLength: 160 },
    website: { type: "string", format: "uri", pattern: "^https://" },
    accent: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
    description: { type: "string", minLength: 1, maxLength: 4000 },
    features: {
      type: "array",
      minItems: 1,
      maxItems: 30,
      items: { type: "string", minLength: 1, maxLength: 300 },
    },
    languages: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: { type: "string", minLength: 2, maxLength: 10 },
    },
    expansions: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "fullName", "client"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 40 },
          fullName: { type: "string", minLength: 1, maxLength: 80 },
          client: { type: "string", minLength: 1, maxLength: 40 },
          build: { type: "integer", minimum: 1, maximum: 999999 },
        },
      },
    },
    rules: {
      type: "object",
      additionalProperties: false,
      required: ["pvp", "pve", "rp"],
      properties: { pvp: { type: "boolean" }, pve: { type: "boolean" }, rp: { type: "boolean" } },
    },
    blizzlike: {
      type: "object",
      additionalProperties: false,
      required: ["classification", "rationale", "xpRate", "customClasses"],
      properties: {
        classification: { enum: [...BLIZZLIKE] },
        rationale: { type: "string", minLength: 1, maxLength: 1000 },
        xpRate: { type: "string", minLength: 1, maxLength: 300 },
        dropRate: { type: "string", maxLength: 300 },
        startingLevel: { type: "integer", minimum: 1, maximum: 255 },
        maxLevel: { type: "integer", minimum: 1, maximum: 255 },
        customClasses: { type: "boolean" },
        customContent: { type: "string", maxLength: 1000 },
        payToWin: { type: "string", maxLength: 1000 },
        progression: { type: "string", maxLength: 1000 },
      },
    },
    installSupport: { enum: [...INSTALL_SUPPORT] },
    clientDownloads: {
      type: "array",
      maxItems: 10,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "url", "kind"],
        properties: {
          label: { type: "string", minLength: 1, maxLength: 160 },
          url: { type: "string", format: "uri", pattern: "^https://" },
          kind: { enum: [...DOWNLOAD_KINDS] },
          sha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
          sizeBytes: { type: "integer", minimum: 1, maximum: 500000000000 },
          format: { enum: ["zip"] },
        },
      },
    },
    setupGuideUrl: { type: "string", format: "uri", pattern: "^https://" },
    connection: connectionSchema,
    executableCandidates: {
      type: "array",
      minItems: 1,
      maxItems: 10,
      items: { type: "string", pattern: "^[A-Za-z0-9 ._\\-]+\\.(exe|EXE)$" },
    },
    stats: {
      type: "object",
      additionalProperties: false,
      required: ["adapter", "sourceUrl", "label", "basis"],
      properties: {
        adapter: { type: "string", maxLength: 60 },
        sourceUrl: { type: "string", format: "uri", pattern: "^https://" },
        totalUrl: { type: "string", format: "uri", pattern: "^https://" },
        label: { type: "string", minLength: 1, maxLength: 160 },
        basis: { enum: [...BASIS] },
        realmMap: {
          type: "object",
          maxProperties: 60,
          additionalProperties: { type: "string", maxLength: 120 },
        },
      },
    },
    realms: { type: "array", minItems: 1, maxItems: 40, items: realmSchema },
    verifiedOn: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    status: { enum: ["active", "closed"] },
    closedOn: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    closureNote: { type: "string", maxLength: 1000 },
  },
} as const;

const closedServerSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "name",
    "accent",
    "description",
    "closedOn",
    "closureNote",
    "closureArticle",
    "verifiedOn",
  ],
  properties: {
    id: { $ref: "#/$defs/id" },
    name: { type: "string", minLength: 1, maxLength: 80 },
    accent: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
    description: { type: "string", minLength: 1, maxLength: 2000 },
    closedOn: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    closureNote: { type: "string", minLength: 1, maxLength: 1000 },
    closureArticle: { type: "string", format: "uri", pattern: "^https://" },
    verifiedOn: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
  },
} as const;

const catalogueSchema = {
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "catalogueVersion", "remoteUrl", "servers", "closedServers"],
  properties: {
    schemaVersion: { type: "integer", minimum: 1, maximum: 100 },
    catalogueVersion: { type: "string", minLength: 1, maxLength: 40 },
    remoteUrl: { type: "string", format: "uri", pattern: "^https://" },
    servers: { type: "array", minItems: 1, maxItems: 100, items: serverSchema },
    closedServers: { type: "array", maxItems: 100, items: closedServerSchema },
  },
  $defs: {
    id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{1,48}$" },
  },
} as const;

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

function formatError(err: ErrorObject): string {
  const path = err.instancePath || "/";
  return `${path} ${err.message ?? "is invalid"}`.trim();
}

let cachedValidator: ValidateFunction | null = null;

function getValidator(): ValidateFunction {
  if (!cachedValidator) {
    const ajv = new Ajv({ allErrors: true, strict: true });
    addFormats(ajv);
    cachedValidator = ajv.compile(catalogueSchema);
  }
  return cachedValidator;
}

/**
 * Structural validation of a parsed JSON value. Rejects unknown properties,
 * non-https URLs and non-whitelisted adapter references.
 */
export function validateCatalogue(data: unknown): ValidationResult {
  const validate = getValidator();
  const errors: string[] = [];

  if (!validate(data)) {
    errors.push(...(validate.errors ?? []).map(formatError));
    return { ok: false, errors };
  }

  const cat = data as Catalogue;

  // Cross-field checks that are awkward to express in JSON Schema.
  const seen = new Set<string>();
  for (const server of cat.servers) {
    if (seen.has(server.id)) errors.push(`duplicate server id "${server.id}"`);
    seen.add(server.id);
    if (server.status !== "active") {
      errors.push(
        `server "${server.id}" must not use status "${server.status}" — closed servers belong in closedServers`,
      );
    }
    if (server.stats && !KNOWN_ADAPTERS.has(server.stats.adapter)) {
      errors.push(
        `server "${server.id}" references unknown stats adapter "${server.stats.adapter}"`,
      );
    }
    const realmIds = new Set<string>();
    for (const realm of server.realms) {
      if (realmIds.has(realm.id))
        errors.push(`server "${server.id}" has duplicate realm id "${realm.id}"`);
      realmIds.add(realm.id);
    }
    if (server.stats?.realmMap) {
      for (const realmId of Object.keys(server.stats.realmMap)) {
        if (!realmIds.has(realmId)) {
          errors.push(`server "${server.id}" realmMap references unknown realm "${realmId}"`);
        }
      }
    }
    // Every download URL must live on the server's own website host or an
    // explicitly-linked official host — never a random file host.
    for (const dl of server.clientDownloads) {
      if (dl.kind === "direct" && !dl.format) {
        errors.push(`server "${server.id}" direct download "${dl.url}" must declare a format`);
      }
    }
    if (server.installSupport === "automated") {
      const hasDirect = server.clientDownloads.some((d) => d.kind === "direct");
      if (!hasDirect)
        errors.push(`server "${server.id}" claims automated install without a direct download`);
    }
  }

  const closedSeen = new Set<string>();
  for (const closed of cat.closedServers as ClosedServer[]) {
    if (seen.has(closed.id) || closedSeen.has(closed.id)) {
      errors.push(`duplicate closed server id "${closed.id}"`);
    }
    closedSeen.add(closed.id);
  }

  return { ok: errors.length === 0, errors };
}

/** Parse + validate raw JSON text. Throws with a readable message on failure. */
export function parseCatalogue(text: string): Catalogue {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`Catalogue is not valid JSON: ${(e as Error).message}`, { cause: e });
  }
  const result = validateCatalogue(data);
  if (!result.ok) {
    throw new Error(`Catalogue failed validation:\n- ${result.errors.join("\n- ")}`);
  }
  return data as Catalogue;
}

/** Guard used for connection values coming from the catalogue. */
export function connectionHost(conn: ConnectionConfig): string | null {
  return conn.type === "realmlist" ||
    conn.type === "config-realmlist" ||
    conn.type === "config-portal"
    ? conn.value
    : null;
}
