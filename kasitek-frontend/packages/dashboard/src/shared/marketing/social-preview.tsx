import * as React from "react";

import type { MarketingDeliverable as Item, ResolvedTarget } from "./marketing-types";
import type { LabState } from "./lab-state";
import {
  socialAccountLabel as accountLabel,
  socialMediaPoster as prototypeMediaPoster,
  socialMediaUrl as prototypeMediaUrl,
  resolvedSocialTargets as resolvedTargets,
} from "./social-studio";

function aspectValue(crop: string) {
  if (crop === "4:5") return "4 / 5";
  if (crop === "1:1") return "1 / 1";
  if (crop === "9:16") return "9 / 16";
  if (crop === "1.91:1") return "1.91 / 1";
  return "4 / 5";
}

function MediaSlide({
  state,
  mediaId,
  index,
  total,
  crop,
}: {
  state: LabState;
  mediaId: string;
  index: number;
  total: number;
  crop: string;
}) {
  const meta = state.mediaMeta[mediaId];
  const asset = state.media.find((entry) => entry.id === mediaId);
  const url = prototypeMediaUrl(state, mediaId);
  const poster = prototypeMediaPoster(state, mediaId);
  const isVideo = meta?.tag === "video" || asset?.kind === "Video";
  return (
    <div
      className="cs-preview-slide"
      data-slide-index={index + 1}
      aria-label={`Slide ${index + 1} of ${total}`}
      style={{ aspectRatio: aspectValue(crop) }}
    >
      {poster ? (
        <img src={isVideo ? poster : url} alt={meta?.alt || asset?.name || "Media preview"} />
      ) : (
        <div className="cs-preview-media-empty">No media selected</div>
      )}
      {isVideo ? (
        <span className="cs-preview-video-badge">
          ▶ Video{meta?.duration ? ` · ${meta.duration}` : ""}
        </span>
      ) : null}
      {total > 1 ? (
        <span className="cs-preview-slide-index">
          {index + 1}/{total}
        </span>
      ) : null}
    </div>
  );
}

export function PreviewCard({
  state,
  item,
  resolved,
}: {
  state: LabState;
  item: Item;
  resolved: ResolvedTarget;
}) {
  const { account, target } = resolved;
  const [expanded, setExpanded] = React.useState(false);
  const caption = Array.from(resolved.caption);
  const clipped = caption.length > 140 && !expanded;
  const mediaIds = resolved.mediaIds;
  const timeLabel = resolved.time || "No time";
  const contentIssues = resolved.blockers.filter((blocker) =>
    /caption|media|Carousel|carousel|crop|Story|Reel|link|format|supported|Facebook|Instagram|image|video|LinkedIn/i.test(
      blocker,
    ),
  );
  const isFacebook = target.provider === "facebook";
  const isLinkCard = isFacebook && resolved.format === "Link card";
  const isDocument = target.provider === "linkedin" && resolved.format === "Document";
  const isCarousel = isDocument || resolved.format === "Carousel";
  const slides = isCarousel ? mediaIds : mediaIds.slice(0, 1);
  const handle = account?.handle ?? target.boundHandle;
  const providerLabel = account?.providerLabel ?? (target.provider === "linkedin" ? "LinkedIn" : isFacebook ? "Facebook Page" : "Instagram");

  return (
    <article
      className="cs-preview-card"
      data-account={handle}
      data-format={resolved.format}
      data-crop={resolved.crop}
    >
      <header className="cs-preview-card-head">
        <div className="cs-avatar" aria-hidden="true">
          {account?.initials ?? providerLabel.slice(0, 2)}
        </div>
        <div className="min-w-0">
          <div className="cs-preview-handle">{handle}</div>
          <div className="cs-preview-sub">
            {providerLabel}
            {account ? ` · ${account.connectionId} · ${account.externalId}` : ""}
          </div>
        </div>
        <span className="cs-pill cs-pill-muted">{resolved.format}</span>
      </header>

      <div className="cs-preview-meta">
        <span>{resolved.format}</span>
        <span aria-hidden="true">·</span>
        <span>{resolved.crop} crop</span>
        <span aria-hidden="true">·</span>
        <span>{timeLabel}</span>
      </div>

      {contentIssues.length ? (
        <div className="cs-alert cs-alert-warning" role="alert">
          <strong>Unsupported combination</strong>
          <ul>
            {contentIssues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {isLinkCard ? (
        <div className="cs-fb-card">
          <div className="cs-fb-card-media" style={{ aspectRatio: aspectValue(resolved.crop) }}>
            {slides[0] ? (
              <MediaSlide
                state={state}
                mediaId={slides[0]}
                index={0}
                total={1}
                crop={resolved.crop}
              />
            ) : (
              <div className="cs-preview-media-empty">No link image</div>
            )}
          </div>
          <div className="cs-fb-card-body">
            <div className="cs-fb-card-domain">
              {resolved.link ? new URL(resolved.link).hostname.replace(/^www\./, "") : "No link"}
            </div>
            <div className="cs-fb-card-headline">
              {item.headline || item.title || "Link headline"}
            </div>
            <div className="cs-fb-card-caption">{resolved.caption || "No caption yet"}</div>
            <div className="cs-fb-card-link">{resolved.link || "Add a link for the link card"}</div>
          </div>
        </div>
      ) : (
        <>
          <div className={isCarousel ? "cs-carousel" : "cs-single-media"}>
            {slides.length ? (
              slides.map((mediaId, index) => (
                <MediaSlide
                  key={`${mediaId}-${index}`}
                  state={state}
                  mediaId={mediaId}
                  index={index}
                  total={slides.length}
                  crop={resolved.crop}
                />
              ))
            ) : (
              <div
                className="cs-preview-media-empty"
                style={{ aspectRatio: aspectValue(resolved.crop) }}
              >
                No media selected
              </div>
            )}
          </div>
          {isCarousel ? (
            <div className="cs-carousel-order" aria-label={isDocument ? "Document page order" : "Carousel order"}>
              {slides.map((mediaId, index) => {
                const asset = state.media.find((entry) => entry.id === mediaId);
                return (
                  <span key={`${mediaId}-order-${index}`}>
                    {isDocument && (index === 0 ? "Cover · " : "Page ")}{index + 1}. {asset?.name ?? mediaId}
                  </span>
                );
              })}
            </div>
          ) : null}
          <p className="cs-preview-caption">
            {clipped ? caption.slice(0, 140).join("") + "…" : resolved.caption || <em>No caption yet</em>}
            {caption.length > 140 && (
              <button type="button" className="cs-btn cs-btn-ghost" aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}>
                {expanded ? "Less" : "More"}
              </button>
            )}
          </p>
          {resolved.link ? (
            <p className="cs-preview-link">
              Link · <span>{resolved.link}</span>
            </p>
          ) : null}
        </>
      )}

      <footer className="cs-preview-foot">
        <span className="cs-pill cs-pill-info">Simulated preview</span>
        <span className="cs-preview-approx">{resolved.approximation}</span>
      </footer>
      {account && account.status !== "connected" ? (
        <div className="cs-preview-account-state">
          {accountLabel(account)} · {account.statusReason ?? account.status}
        </div>
      ) : null}
      {resolved.identityChanged ? (
        <div className="cs-alert cs-alert-warning" role="alert">
          Account identity changed · {resolved.identityChangedLabel}. Work stays bound to the previous
          account until confirmed.
        </div>
      ) : null}
    </article>
  );
}

export function PreviewPanel({
  state,
  item,
  selectedAccountId,
  onSelectAccount,
}: {
  state: LabState;
  item: Item;
  selectedAccountId?: string;
  onSelectAccount?: (accountId: string) => void;
}) {
  const resolved = resolvedTargets(state, item);
  const selected =
    resolved.find((entry) => entry.target.accountId === selectedAccountId) ?? resolved[0];
  if (!resolved.length) {
    return (
      <div className="cs-preview-panel cs-preview-empty">
        <h3>Preview</h3>
        <p>Select an account to preview its post.</p>
      </div>
    );
  }
  return (
    <div className="cs-preview-panel">
      <div className="cs-preview-tabs" role="tablist" aria-label="Preview account">
        {resolved.map((entry) => {
          const id = entry.target.accountId;
          const active = selected?.target.accountId === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              className={"cs-preview-tab" + (active ? " is-active" : "")}
              onClick={() => onSelectAccount?.(id)}
            >
              <span className="cs-avatar cs-avatar-sm" aria-hidden="true">
                {entry.account?.initials ?? "??"}
              </span>
              <span className="min-w-0">
                <span className="block truncate">{entry.account?.handle ?? entry.target.boundHandle}</span>
                <span className="block truncate text-[11px] opacity-70">
                  {entry.account?.providerLabel ?? entry.target.provider} · {entry.format}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {selected ? <PreviewCard state={state} item={item} resolved={selected} /> : null}
    </div>
  );
}
