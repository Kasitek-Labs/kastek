import * as React from "react";

import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";

export type LabCommand = {
  id: string;
  label: string;
  description?: string;
  group: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
};

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: LabCommand[];
};

type DesignPilotKit = NonNullable<ReturnType<typeof useDesignPilotKit>>;

export function CommandPalette(props: CommandPaletteProps) {
  const kit = useDesignPilotKit();
  if (!kit) return null;
  return <PilotCommandPalette kit={kit} {...props} />;
}

function PilotCommandPalette({
  kit,
  open,
  onOpenChange,
  commands,
}: CommandPaletteProps & { kit: DesignPilotKit }) {
  const items = React.useMemo(
    () =>
      commands.map((command) => {
        const Icon = command.icon;
        return {
          id: command.id,
          label: command.label,
          description: command.description,
          group: command.group,
          keywords: command.keywords,
          icon: <Icon className="size-4 shrink-0" aria-hidden="true" />,
          onSelect: command.run,
        };
      }),
    [commands],
  );

  return (
    <kit.CommandPalette
      open={open}
      onClose={() => onOpenChange(false)}
      items={items}
      label="Command menu"
      inputLabel="Search records and actions"
      placeholder="Search screens, records and actions…"
      emptyMessage="Try a different search."
      resetQueryOnOpen
    />
  );
}
