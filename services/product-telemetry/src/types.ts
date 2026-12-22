import type { ProductTelemetryEvent } from "@kasitek-labs/contracts";

export interface StoredTelemetryEvent extends ProductTelemetryEvent {
  receivedAt: string;
  receivedDay: string;
}

export interface ProductTelemetryDailyBucket {
  day: string;
  events: number;
  activeInstalls: number;
}

export interface ProductTelemetryErrorEntry {
  errorCode: string;
  errorName: string;
  errorMessage: string;
  count: number;
  lastSeen: string;
}

export interface ProductTelemetrySummary {
  windowDays: number;
  generatedAt: string;
  totals: {
    events: number;
    activeInstalls: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costUsd: number;
    errorEvents: number;
  };
  daily: ProductTelemetryDailyBucket[];
  byProduct: Record<string, number>;
  byVersion: Record<string, number>;
  byDeployment: Record<string, number>;
  byOs: Record<string, number>;
  byNodeVersion: Record<string, number>;
  byEvent: Record<string, number>;
  byAdapter: Record<string, number>;
  byModelFamily: Record<string, number>;
  byProviderType: Record<string, number>;
  featureAdoption: Record<string, number>;
  topErrors: ProductTelemetryErrorEntry[];
}

export interface ProductTelemetryStore {
  insertEvents(events: readonly ProductTelemetryEvent[]): Promise<number>;
  querySummary(days: number, now?: Date): Promise<ProductTelemetrySummary>;
  close(): Promise<void>;
}
