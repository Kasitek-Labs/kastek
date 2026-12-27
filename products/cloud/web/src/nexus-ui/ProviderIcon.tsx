import { Icon } from "@kasitek-labs/ui/icons";
import { brandInitials } from "./providerConnections";
import openaiIcon from "./provider-icons/openai.svg?raw";
import openrouterIcon from "./provider-icons/openrouter.svg?raw";
import anthropicIcon from "./provider-icons/anthropic.svg?raw";
import googleIcon from "./provider-icons/google.svg?raw";
import deepseekIcon from "./provider-icons/deepseek.svg?raw";
import opencodeIcon from "./provider-icons/opencode.svg?raw";
import groqIcon from "./provider-icons/groq.svg?raw";
import togetherIcon from "./provider-icons/together.svg?raw";
import fireworksIcon from "./provider-icons/fireworks.svg?raw";
import mistralIcon from "./provider-icons/mistral.svg?raw";
import xaiIcon from "./provider-icons/xai.svg?raw";
import perplexityIcon from "./provider-icons/perplexity.svg?raw";
import cerebrasIcon from "./provider-icons/cerebras.svg?raw";
import sambanovaIcon from "./provider-icons/sambanova.svg?raw";
import moonshotIcon from "./provider-icons/moonshot.svg?raw";
import qwenIcon from "./provider-icons/qwen.svg?raw";
import zhipuIcon from "./provider-icons/zhipu.svg?raw";
import minimaxIcon from "./provider-icons/minimax.svg?raw";
import nvidiaIcon from "./provider-icons/nvidia.svg?raw";
import nebiusIcon from "./provider-icons/nebius.svg?raw";
import hyperbolicIcon from "./provider-icons/hyperbolic.svg?raw";
import azureOpenaiIcon from "./provider-icons/azure-openai.svg?raw";
import ollamaIcon from "./provider-icons/ollama.svg?raw";
import vllmIcon from "./provider-icons/vllm.svg?raw";
import lmstudioIcon from "./provider-icons/lmstudio.svg?raw";
import nexusIcon from "./provider-icons/nexus.svg?raw";
import litellmIcon from "./provider-icons/litellm.png";

// Brand marks from @lobehub/icons-static-svg (MIT), except LiteLLM and Nexus.
const RAW_ICONS: Record<string, string> = {
  openai: openaiIcon,
  openrouter: openrouterIcon,
  anthropic: anthropicIcon,
  google: googleIcon,
  deepseek: deepseekIcon,
  opencode: opencodeIcon,
  "opencode-go": opencodeIcon,
  groq: groqIcon,
  together: togetherIcon,
  fireworks: fireworksIcon,
  mistral: mistralIcon,
  xai: xaiIcon,
  perplexity: perplexityIcon,
  cerebras: cerebrasIcon,
  sambanova: sambanovaIcon,
  moonshot: moonshotIcon,
  qwen: qwenIcon,
  zhipu: zhipuIcon,
  minimax: minimaxIcon,
  nvidia: nvidiaIcon,
  nebius: nebiusIcon,
  hyperbolic: hyperbolicIcon,
  "azure-openai": azureOpenaiIcon,
  ollama: ollamaIcon,
  vllm: vllmIcon,
  lmstudio: lmstudioIcon,
  kasitek: nexusIcon,
  nexus: nexusIcon,
};

const IMAGE_ICONS: Record<string, string> = {
  litellm: litellmIcon,
};

export function ProviderIcon({ brandId, name, size = 24 }: { brandId: string; name?: string; size?: number }) {
  const raw = RAW_ICONS[brandId];
  if (raw) {
    return (
      <span
        className="provider-icon"
        aria-hidden="true"
        style={{ width: size, height: size }}
        dangerouslySetInnerHTML={{ __html: raw }}
      />
    );
  }
  const image = IMAGE_ICONS[brandId];
  if (image) {
    return (
      <span className="provider-icon" aria-hidden="true" style={{ width: size, height: size }}>
        <img src={image} alt="" />
      </span>
    );
  }
  if (brandId === "custom") {
    return (
      <span className="provider-icon" aria-hidden="true" style={{ width: size, height: size }}>
        <Icon name="Plug" size={Math.round(size * 0.8)} strokeWidth={1.8} />
      </span>
    );
  }
  return (
    <span
      className="provider-icon provider-icon-fallback"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)) }}
    >
      {brandInitials(name ?? brandId)}
    </span>
  );
}
