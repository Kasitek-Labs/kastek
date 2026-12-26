import * as React from "react";

import { Button } from "@kasitek-labs/ui/button";

import { Facebook, Instagram, LinkedinBrand } from "@/shared/icons";
import type {
  MarketingDeliverable as Item,
  ResolvedTarget,
  SocialAccount,
} from "./marketing-types";
import type { LabState } from "./lab-state";
import {
  socialAccountLabel as accountLabel,
  socialMediaPoster as prototypeMediaPoster,
  socialMediaUrl as prototypeMediaUrl,
  resolvedSocialTargets as resolvedTargets,
} from "./social-studio";

function accountInitials(
  account?: { initials?: string; displayName?: string; handle?: string },
  fallback?: string,
) {
  const existing = account?.initials?.trim();
  if (existing) return existing;
  const source = (account?.displayName || account?.handle || fallback || "Account").replace(
    /^@/,
    "",
  );
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return "AC";
  return ((parts[0]?.[0] ?? "A") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase();
}

function PlatformIcon({
  provider,
  size = 12,
}: {
  provider: SocialAccount["provider"];
  size?: number;
}) {
  if (provider === "instagram") return <Instagram size={size} />;
  if (provider === "facebook") return <Facebook size={size} />;
  return <LinkedinBrand size={size} />;
}

function AccountAvatar({
  account,
  fallback,
  provider,
  small = false,
}: {
  account?: SocialAccount;
  fallback?: string;
  provider?: SocialAccount["provider"];
  small?: boolean;
}) {
  const avatarUrl = (account as (SocialAccount & { avatarUrl?: string }) | undefined)?.avatarUrl;
  const initials = accountInitials(
    account ?? {
      initials: "",
      displayName: fallback,
      handle: fallback ?? provider ?? "Account",
    },
    fallback,
  );
  return (
    <span className={"cs-avatar" + (small ? " cs-avatar-sm" : "")} aria-hidden="true">
      {avatarUrl ? <img src={avatarUrl} alt="" /> : initials}
    </span>
  );
}

function providerName(provider: SocialAccount["provider"], account?: SocialAccount) {
  if (account?.providerLabel) return account.providerLabel;
  if (provider === "linkedin") return "LinkedIn";
  if (provider === "facebook") return "Facebook Page";
  return "Instagram";
}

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
  const hasAuthoredContent = Boolean(
    item.title.trim() ||
      item.body.trim() ||
      item.editorial?.mediaIds?.length ||
      item.editorial?.targets?.some(
        (target) =>
          target.overrides.caption !== undefined ||
          (target.overrides.mediaIds?.length ?? 0) > 0,
      ),
  );
  const contentIssues =
    item.status !== "draft" || hasAuthoredContent
      ? resolved.blockers.filter((blocker) =>
          /caption|media|Carousel|carousel|crop|Story|Reel|link|format|supported|Facebook|Instagram|image|video|LinkedIn/i.test(
            blocker,
          ),
        )
      : [];
  const isFacebook = target.provider === "facebook";
  const isLinkCard = isFacebook && resolved.format === "Link card";
  const isDocument = target.provider === "linkedin" && resolved.format === "Document";
  const isCarousel = isDocument || resolved.format === "Carousel";
  const slides = isCarousel ? mediaIds : mediaIds.slice(0, 1);
  const handle = account?.handle ?? target.boundHandle;
  const providerLabel = providerName(target.provider, account);

  return (
    <article
      className="cs-preview-card"
      data-account={handle}
      data-format={resolved.format}
      data-crop={resolved.crop}
    >
      <header className="cs-preview-card-head">
        <AccountAvatar account={account} fallback={target.boundHandle} provider={target.provider} />
        <div className="min-w-0">
          <div className="cs-preview-handle">{handle}</div>
          <div className="cs-preview-sub cs-preview-platform">
            <PlatformIcon provider={target.provider} />
            <span>{providerLabel}</span>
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
              <Button
                type="button"
                variant="ghost"
                className="cs-btn cs-btn-ghost h-auto whitespace-normal"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? "Less" : "More"}
              </Button>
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
            <Button
              key={id}
              type="button"
              role="tab"
              variant="ghost"
              aria-selected={active}
              className={
                "cs-preview-tab h-auto min-h-0 justify-start whitespace-normal" +
                (active ? " is-active" : "")
              }
              onClick={() => onSelectAccount?.(id)}
            >
              <AccountAvatar
                account={entry.account}
                fallback={entry.target.boundHandle}
                provider={entry.target.provider}
                small
              />
              <span className="min-w-0">
                <span className="block truncate">{entry.account?.handle ?? entry.target.boundHandle}</span>
                <span className="cs-preview-tab-meta block truncate text-[11px] opacity-70">
                  <PlatformIcon provider={entry.target.provider} />
                  <span>
                    {providerName(entry.target.provider, entry.account)} · {entry.format}
                  </span>
                </span>
              </span>
            </Button>
          );
        })}
      </div>
      {selected ? <PreviewCard state={state} item={item} resolved={selected} /> : null}
    </div>
  );
}
