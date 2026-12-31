import { parse as parseYaml } from "yaml";
import type { JsonObject } from "./types";

export function parseSuiteFile(text: string, filename: string): JsonObject {
  const yaml = /\.ya?ml$/i.test(filename);
  let value: unknown;
  try {
    value = yaml ? parseYaml(text) : JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid ${yaml ? "YAML" : "JSON"}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Suite file must contain an object.");
  }
  return value as JsonObject;
}
