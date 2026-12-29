import { useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/styles/nexus.css";
import { FixtureFoundation } from "../foundation";
import { PlaygroundModelPicker } from "../../../src/nexus-ui/features/PlaygroundModelPicker";
import { PLAYGROUND_FIXTURE_MODELS } from "../../../src/nexus-ui/features/playgroundModels";
import type { PlaygroundModelSelection } from "../../../src/nexus-ui/types";

// Explicit test metadata, independent of real provider/model capabilities.
PLAYGROUND_FIXTURE_MODELS.pc_fixture_openai = [
  { id: "fixture-reasoner", reasoningEfforts: ["low", "high"] },
  { id: "fixture-plain" },
];
function App() {
  const [selection, setSelection] = useState<PlaygroundModelSelection | null>({
    connectionId: "pc_fixture_openai", model: "fixture-reasoner",
  });
  const [writes, setWrites] = useState(0);
  return <FixtureFoundation theme="dark">
    <PlaygroundModelPicker mode="draft" runtimeMode="fixture"
      agentModel={{ connectionId: "pc_fixture_openai", model: "fixture-reasoner" }}
      selection={selection} onChange={async (next) => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        setWrites((count) => count + 1);
        setSelection(next);
      }} />
    <output data-testid="selection">{JSON.stringify(selection)}</output>
    <output data-testid="writes">{writes}</output>
  </FixtureFoundation>;
}
createRoot(document.getElementById("root")!).render(<App />);
