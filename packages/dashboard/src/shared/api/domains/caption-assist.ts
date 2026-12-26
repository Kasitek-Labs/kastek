import { growthApiRequest, growthApiUpload } from "../http";
import { growthApiRoutes } from "../routes";
import type {
  CaptionAssistDraft,
  CaptionAssistRequest,
} from "../../marketing/caption-assistant";

export type CaptionAssistResponse = {
  captions?: CaptionAssistDraft[];
  provider?: string;
};

export const captionAssistApi = {
  generate: (request: CaptionAssistRequest, signal?: AbortSignal) =>
    growthApiRequest<CaptionAssistResponse>(growthApiRoutes.captionAssist.generate, {
      method: "POST",
      body: request,
      signal,
    }),
  transcribe: (audio: Blob, signal?: AbortSignal) => {
    const form = new FormData();
    form.append("audio", audio, "direction.webm");
    return growthApiUpload<{ transcript?: string }>(
      growthApiRoutes.captionAssist.transcribe,
      form,
      { signal },
    );
  },
};
