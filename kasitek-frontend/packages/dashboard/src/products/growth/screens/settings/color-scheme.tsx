import { Check } from "@/shared/icons";
import { useTheme, type LabTheme } from "@/shared/theme";

function WorkspacePreview({ mode }: { mode: LabTheme }) {
  return (
    <span className="scheme-workspace" data-mode={mode}>
      <span className="scheme-rail">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="scheme-bar" />
      <span className="scheme-body">
        <span className="scheme-stats">
          <i />
          <i />
          <i />
        </span>
        <span className="scheme-list">
          <i />
          <i />
          <i />
        </span>
      </span>
    </span>
  );
}

export function ColorScheme() {
  const { themePreference, setTheme } = useTheme();
  return (
    <div role="group" aria-label="Color scheme">
      <h2 className="settings-label">Color scheme</h2>
      <div className="scheme-options">
        {(["system", "light", "dark"] as const).map((mode) => {
          const selected = themePreference === mode;
          return (
            <button
              type="button"
              key={mode}
              className="scheme-choice"
              aria-pressed={selected}
              onClick={() => setTheme(mode)}
            >
              <span className="scheme-preview" aria-hidden="true">
                {mode !== "dark" && <WorkspacePreview mode="light" />}
                {mode !== "light" && <WorkspacePreview mode="dark" />}
              </span>
              <span className="scheme-caption">
                {mode[0].toUpperCase() + mode.slice(1)}
                {selected && <Check aria-hidden="true" className="size-4" strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
