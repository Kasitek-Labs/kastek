import { useEffect, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { toast } from "sonner";
import { useMarketingStore } from "./marketing-store";
import { assetUrl, type Library } from "./editorial";
import { CHANNEL_META } from "./marketing-fixtures";

type LibraryWithMediaMeta = Library & {
  mediaMeta?: Record<string, { altText?: string }>;
};

export function mediaAltText(library: Library, mediaId: string) {
  return (library as LibraryWithMediaMeta).mediaMeta?.[mediaId]?.altText ?? "";
}

function MediaAltField({
  mediaId,
  name,
  value: initial,
  writable,
}: {
  mediaId: string;
  name: string;
  value: string;
  writable: boolean;
}) {
  const { mutate } = useMarketingStore();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  useEffect(() => {
    setValue(initial);
    setSaved(initial);
  }, [initial, mediaId]);
  function save() {
    if (!writable || value === saved) return;
    if (
      mutate("Updated alt text · " + name, (d) => {
        const lib = d.library as LibraryWithMediaMeta;
        lib.mediaMeta ??= {};
        lib.mediaMeta[mediaId] = {
          ...(lib.mediaMeta[mediaId] ?? {}),
          altText: value.trim() || undefined,
        };
      })
    )
      setSaved(value);
  }
  return (
    <label className="grid gap-1 text-[11px] text-muted-foreground">
      Accessibility description
      <Input
        className="h-8 text-xs"
        disabled={!writable}
        aria-label={"Alt text for " + name}
        placeholder="Describe this media"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function EditorialLibrary({
  templates = false,
  useTemplate,
}: {
  templates?: boolean;
  useTemplate: (id: string) => void;
}) {
  const { media, library, actor, mutate, deliverables } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const [tab, setTab] = useState(templates ? "Templates" : "Media");
  const [query, setQuery] = useState("");
  const [brand, setBrand] = useState(library.brand);
  const [error, setError] = useState("");
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const writable = actor === "owner" || actor === "editor";
  const matches = (s: string) => s.toLowerCase().includes(query.toLowerCase());
  const [busy, setBusy] = useState(false);
  function upload(file: File) {
    setError("");
    if (
      !["image/png", "image/jpeg", "image/webp", "video/mp4"].includes(file.type) ||
      file.size > 200 * 1024
    ) {
      setFailedFile(null);
      setError("Choose a PNG, JPEG, WebP or MP4 up to 200 KB.");
      return;
    }
    const reader = new FileReader();
    setBusy(true);
    reader.onerror = () => {
      setBusy(false);
      setFailedFile(file);
      setError("File could not be read. Retry or choose another file.");
    };
    reader.onloadend = () => {
      if (reader.error) return;
      setBusy(false);
      const content = reader.result;
      if (typeof content !== "string") {
        setFailedFile(file);
        setError("File could not be read. Retry or choose another file.");
        return;
      }
      if (
        mutate("Uploaded " + file.name, (d) => {
          const id = crypto.randomUUID();
          d.media.unshift({
            id,
            name: file.name,
            kind: file.type === "video/mp4" ? "Video" : "Image",
            dimensions: Math.ceil(file.size / 1024) + " KB",
            tone: "stone",
            usedIn: [],
            updatedAt: new Date(d.now).toLocaleDateString(),
          });
          d.library.files[id] = content;
        })
      ) {
        setFailedFile(null);
        toast.success("Media saved");
      } else {
        setFailedFile(file);
        setError("Upload failed. Free storage and try again.");
      }
    };
    reader.readAsDataURL(file);
  }
  return (
    <div className="lab-glass-card space-y-4">
      <div className="flex flex-wrap gap-2">
        {["Media", "Templates", "Brand kit", "Archived"].map((t) => (
          <Button
            key={t}
            variant={t === tab ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setTab(t);
              setQuery("");
            }}
          >
            {t}
          </Button>
        ))}
      </div>
      {tab === "Brand kit" ? (
        <>
          <div className="editorial-fields">
            <label>
              Logo
              <Select
                value={brand.Logo || "none"}
                onValueChange={(value) =>
                  setBrand({ ...brand, Logo: value === "none" ? "" : value })
                }
              >
                <SelectTrigger className="w-full" aria-label="Logo" disabled={!writable}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No logo</SelectItem>
                  {media
                    .filter((m) => m.kind === "Image" && !library.archived.includes(m.id))
                    .map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </label>
            {["Fonts", "Colours", "Voice", "Preferred terms", "Claims to verify"].map((k) => (
              <label key={k}>
                {k}
                <Input
                  disabled={!writable}
                  value={brand[k] ?? ""}
                  onChange={(e) => setBrand({ ...brand, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {writable && (
            <Button
              onClick={() => {
                if (
                  mutate("Updated brand kit", (d) => {
                    d.library.brand = brand;
                  })
                )
                  toast.success("Brand kit saved");
              }}
            >
              Save brand kit
            </Button>
          )}
        </>
      ) : (
        <>
          <Input
            aria-label="Search library"
            placeholder="Search library"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {tab === "Media" && writable && (
            <label className="grid gap-2 text-xs">
              Upload · PNG, JPEG, WebP or MP4 up to 200 KB
              <Input
                type="file"
                disabled={busy}
                accept="image/png,image/jpeg,image/webp,video/mp4"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) upload(file);
                  e.target.value = "";
                }}
              />
            </label>
          )}
          {error && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
              {failedFile && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => upload(failedFile)}
                  >
                    Retry upload · {failedFile.name}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setFailedFile(null);
                      setError("");
                    }}
                  >
                    Dismiss
                  </Button>
                </>
              )}
            </div>
          )}
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))]">
            {tab === "Templates"
              ? library.templates
                  .filter((t) => matches(t.name + " " + t.body))
                  .map((t) => (
                    <div key={t.id} className="space-y-3 rounded-xl border p-4 text-sm">
                      <strong>{t.name}</strong>
                      <p className="text-xs text-muted-foreground">
                        {CHANNEL_META[t.format].label}
                      </p>
                      <p className="line-clamp-3 whitespace-pre-wrap">{t.body}</p>
                      {writable && (
                        <Button size="sm" variant="outline" onClick={() => useTemplate(t.id)}>
                          Use template
                        </Button>
                      )}
                    </div>
                  ))
              : media
                  .filter(
                    (m) =>
                      matches(m.name + " " + m.kind) &&
                      library.archived.includes(m.id) === (tab === "Archived"),
                  )
                  .map((m) => {
                    const uses = [
                      ...new Set([
                        ...m.usedIn,
                        ...deliverables
                          .filter((i) => i.editorial?.mediaIds?.includes(m.id))
                          .map((i) => i.title),
                        ...library.templates
                          .filter((t) => t.mediaIds?.includes(m.id))
                          .map((t) => t.name),
                        ...Object.values(library.autosaves ?? {})
                          .filter((d) => d.editorial?.mediaIds?.includes(m.id))
                          .map((d) => d.title || "Unsaved draft"),
                        ...(library.brand.Logo === m.id ? ["Brand kit"] : []),
                      ]),
                    ];
                    const url = assetUrl(m, library);
                    const alt = mediaAltText(library, m.id);
                    return (
                      <div
                        key={m.id}
                        className="space-y-2 rounded-xl border p-3 text-sm [overflow-wrap:anywhere]"
                      >
                        {url &&
                          (url.startsWith("data:video") ? (
                            <video controls src={url} className="h-32 w-full rounded-lg" />
                          ) : (
                            <img
                              src={url}
                              alt={alt || m.name}
                              className="h-32 w-full rounded-lg object-cover"
                            />
                          ))}
                        <strong className="block">{m.name}</strong>
                        <p className="text-xs text-muted-foreground">
                          {m.kind} · {m.dimensions} · {m.updatedAt}
                        </p>
                        {tab !== "Archived" && (writable || alt) && (
                          <MediaAltField
                            mediaId={m.id}
                            name={m.name}
                            value={alt}
                            writable={writable}
                          />
                        )}
                        <p className="text-xs">
                          {uses.length ? "Used in " + uses.join(", ") : "Unused"}
                        </p>
                        {writable && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!!uses.length && tab !== "Archived"}
                            onClick={async () => {
                              const archive = tab !== "Archived";
                              if (
                                archive &&
                                !(await confirm({
                                  title: "Archive media?",
                                  description: m.name,
                                  confirmLabel: "Archive",
                                }))
                              )
                                return;
                              mutate((archive ? "Archived " : "Restored ") + m.name, (d) => {
                                d.library.archived = archive
                                  ? [...d.library.archived, m.id]
                                  : d.library.archived.filter((id) => id !== m.id);
                              });
                            }}
                          >
                            {tab === "Archived" ? "Restore" : "Archive"}
                          </Button>
                        )}
                      </div>
                    );
                  })}
            <span className="hidden only:block text-sm text-muted-foreground">
              No matching items
            </span>
          </div>
        </>
      )}
    </div>
  );
}
