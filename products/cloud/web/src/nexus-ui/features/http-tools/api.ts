import { apiV1 } from "../../api";
import type {
  CurlImportPreviewResponse,
  CurlPromotion,
  HttpActionDraft,
  HttpActionTestResponse,
  HttpActionValidateResponse,
  HttpCapabilitiesResponse,
  HttpConnectionDeleteResponse,
  HttpConnectionDependencies,
  HttpConnectionPayload,
  HttpConnectionRotateResponse,
  HttpConnectionTestResult,
  HttpConnectionView,
  HttpToolCreateResponse,
  HttpToolDetailResponse,
  HttpToolRecord,
  HttpToolVersionCreateResponse,
  HttpToolsCapabilitiesState,
  HttpToolsListResponse,
  HttpToolsRequest,
  ImportCommitRequest,
  ImportCommitResponse,
  OpenApiImportPreviewResponse,
  SecretRefCreatePayload,
  SecretRefView,
} from "./types";

export const defaultHttpToolsRequest: HttpToolsRequest = async (method, path, body, options) =>
  apiV1(method, path, body, options);

function connectionRequestBody(payload: HttpConnectionPayload): Record<string, unknown> {
  return {
    name: payload.name,
    baseUrl: payload.baseUrl,
    healthPath: payload.healthPath ?? null,
    ...(payload.auth ? { auth: payload.auth } : {}),
  };
}

export interface HttpToolsApi {
  capabilities: (signal?: AbortSignal) => Promise<HttpToolsCapabilitiesState>;
  listConnections: (signal?: AbortSignal) => Promise<HttpConnectionView[]>;
  getConnection: (id: string, signal?: AbortSignal) => Promise<HttpConnectionView>;
  createConnection: (
    payload: HttpConnectionPayload,
    signal?: AbortSignal,
  ) => Promise<HttpConnectionView>;
  updateConnection: (
    id: string,
    payload: HttpConnectionPayload,
    revision: number,
    signal?: AbortSignal,
  ) => Promise<HttpConnectionView>;
  deleteConnection: (id: string) => Promise<HttpConnectionDeleteResponse>;
  connectionDependencies: (
    id: string,
    signal?: AbortSignal,
  ) => Promise<HttpConnectionDependencies>;
  testConnection: (
    id: string,
    input: { path?: string; method?: "GET" | "HEAD" },
    signal?: AbortSignal,
  ) => Promise<HttpConnectionTestResult>;
  rotateConnection: (
    id: string,
    input: { auth?: unknown; testPath?: string },
    revision: number,
    signal?: AbortSignal,
  ) => Promise<HttpConnectionRotateResponse>;
  validateAction: (
    draft: HttpActionDraft,
    signal?: AbortSignal,
  ) => Promise<HttpActionValidateResponse>;
  testAction: (
    draft: HttpActionDraft,
    input: { sampleArgs: Record<string, unknown>; executeLive: boolean; confirmWrite: boolean },
    signal?: AbortSignal,
  ) => Promise<HttpActionTestResponse>;
  previewOpenApi: (
    input: { specText?: string; specUrl?: string; search?: string; method?: string; tag?: string },
    signal?: AbortSignal,
  ) => Promise<OpenApiImportPreviewResponse>;
  previewCurl: (
    input: {
      command: string;
      promoteInputs?: CurlPromotion[];
      name?: string;
      description?: string;
    },
    signal?: AbortSignal,
  ) => Promise<CurlImportPreviewResponse>;
  commitImport: (
    input: ImportCommitRequest,
    signal?: AbortSignal,
  ) => Promise<ImportCommitResponse>;
  listTools: (signal?: AbortSignal) => Promise<HttpToolRecord[]>;
  getTool: (id: string, signal?: AbortSignal) => Promise<HttpToolDetailResponse>;
  createTool: (input: Record<string, unknown>) => Promise<HttpToolCreateResponse>;
  createToolVersion: (
    id: string,
    input: Record<string, unknown>,
  ) => Promise<HttpToolVersionCreateResponse>;
  listSecretRefs: (signal?: AbortSignal) => Promise<SecretRefView[]>;
  createSecretRef: (payload: SecretRefCreatePayload) => Promise<SecretRefView>;
}

export function createHttpToolsApi(request: HttpToolsRequest): HttpToolsApi {
  return {
    async capabilities(signal) {
      const response = await request<HttpCapabilitiesResponse>("GET", "/v1/capabilities", undefined, {
        signal,
      });
      const block = response.tools && typeof response.tools === "object" ? response.tools : null;
      const importers =
        block && Array.isArray(block.httpImporters) ? block.httpImporters : [];
      return {
        loaded: true,
        serverVersion: response.serverVersion ?? null,
        apiVersion: response.apiVersion ?? null,
        httpConnections: block?.httpConnections === true,
        httpActionBuilder: block?.httpActionBuilder === true,
        openapiImporter: block !== null && importers.includes("openapi"),
        curlImporter: block !== null && importers.includes("curl"),
        raw: block,
      };
    },

    async listConnections(signal) {
      const connections: HttpConnectionView[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 20; page += 1) {
        const query = cursor
          ? `/v1/http-connections?limit=100&cursor=${encodeURIComponent(cursor)}`
          : "/v1/http-connections?limit=100";
        const response = await request<{ connections: HttpConnectionView[]; nextCursor?: string }>(
          "GET",
          query,
          undefined,
          { signal },
        );
        connections.push(...(response.connections ?? []));
        if (!response.nextCursor) break;
        cursor = response.nextCursor;
      }
      return connections;
    },

    async getConnection(id, signal) {
      const response = await request<{ connection: HttpConnectionView }>(
        "GET",
        `/v1/http-connections/${encodeURIComponent(id)}`,
        undefined,
        { signal },
      );
      return response.connection;
    },

    async createConnection(payload, signal) {
      const response = await request<{ connection: HttpConnectionView }>(
        "POST",
        "/v1/http-connections",
        connectionRequestBody(payload),
        { signal },
      );
      return response.connection;
    },

    async updateConnection(id, payload, revision, signal) {
      const response = await request<{ connection: HttpConnectionView }>(
        "PATCH",
        `/v1/http-connections/${encodeURIComponent(id)}`,
        { ...connectionRequestBody(payload), revision },
        { signal, headers: { "if-match": `"${revision}"` } },
      );
      return response.connection;
    },

    async deleteConnection(id) {
      return request<HttpConnectionDeleteResponse>(
        "DELETE",
        `/v1/http-connections/${encodeURIComponent(id)}`,
      );
    },

    async connectionDependencies(id, signal) {
      const response = await request<{ dependencies: HttpConnectionDependencies }>(
        "GET",
        `/v1/http-connections/${encodeURIComponent(id)}/dependencies`,
        undefined,
        { signal },
      );
      return response.dependencies;
    },

    async testConnection(id, input, signal) {
      const response = await request<{ result: HttpConnectionTestResult }>(
        "POST",
        `/v1/http-connections/${encodeURIComponent(id)}/test`,
        {
          ...(input.path && input.path.trim() ? { path: input.path.trim() } : {}),
          ...(input.method ? { method: input.method } : {}),
        },
        { signal },
      );
      return response.result;
    },

    async rotateConnection(id, input, revision, signal) {
      return request<HttpConnectionRotateResponse>(
        "POST",
        `/v1/http-connections/${encodeURIComponent(id)}/rotate`,
        {
          ...(input.auth ? { auth: input.auth } : {}),
          ...(input.testPath && input.testPath.trim() ? { testPath: input.testPath.trim() } : {}),
          expectedRevision: revision,
        },
        { signal, headers: { "if-match": `"${revision}"` } },
      );
    },

    async validateAction(draft, signal) {
      return request<HttpActionValidateResponse>(
        "POST",
        "/v1/tools/http/validate",
        { draft },
        { signal },
      );
    },

    async testAction(draft, input, signal) {
      return request<HttpActionTestResponse>(
        "POST",
        "/v1/tools/http/test",
        {
          draft,
          sampleArgs: input.sampleArgs,
          executeLive: input.executeLive,
          confirmWrite: input.confirmWrite,
        },
        { signal },
      );
    },

    async previewOpenApi(input, signal) {
      const body: Record<string, unknown> = {};
      if (input.specText !== undefined) body.specText = input.specText;
      if (input.specUrl !== undefined) body.specUrl = input.specUrl;
      if (input.search) body.search = input.search;
      if (input.method) body.method = input.method;
      if (input.tag) body.tag = input.tag;
      return request<OpenApiImportPreviewResponse>(
        "POST",
        "/v1/tools/http/import/openapi/preview",
        body,
        { signal },
      );
    },

    async previewCurl(input, signal) {
      return request<CurlImportPreviewResponse>(
        "POST",
        "/v1/tools/http/import/curl/preview",
        {
          command: input.command,
          ...(input.promoteInputs && input.promoteInputs.length > 0
            ? { promoteInputs: input.promoteInputs }
            : {}),
          ...(input.name ? { name: input.name } : {}),
          ...(input.description ? { description: input.description } : {}),
        },
        { signal },
      );
    },

    async commitImport(input, signal) {
      const body: Record<string, unknown> = {
        operations: input.operations,
        ...(input.connectionId ? { connectionId: input.connectionId } : {}),
        ...(input.connection ? { connection: connectionRequestBody(input.connection) } : {}),
      };
      return request<ImportCommitResponse>("POST", "/v1/tools/http/import/commit", body, {
        signal,
      });
    },

    async listTools(signal) {
      const response = await request<HttpToolsListResponse>("GET", "/v1/tools", undefined, {
        signal,
      });
      return response.tools ?? [];
    },

    async getTool(id, signal) {
      return request<HttpToolDetailResponse>(
        "GET",
        `/v1/tools/${encodeURIComponent(id)}`,
        undefined,
        { signal },
      );
    },

    async createTool(input) {
      return request<HttpToolCreateResponse>("POST", "/v1/tools", input);
    },

    async createToolVersion(id, input) {
      return request<HttpToolVersionCreateResponse>(
        "POST",
        `/v1/tools/${encodeURIComponent(id)}/versions`,
        input,
      );
    },

    async listSecretRefs(signal) {
      const response = await request<{ secretRefs: SecretRefView[] }>(
        "GET",
        "/v1/secret-refs",
        undefined,
        { signal },
      );
      return response.secretRefs ?? [];
    },

    async createSecretRef(payload) {
      return request<SecretRefView>("POST", "/v1/secret-refs", {
        name: payload.name,
        provider: payload.provider,
        reference: payload.reference,
      });
    },
  };
}
