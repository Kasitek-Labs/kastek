import * as React from "react";
import {
  Check,
  Heart,
  MessageCircle,
  Pencil,
  Plus,
  SearchX,
  Trash2,
  Users,
} from "@/shared/icons";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";

import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
} from "@/shared/components/lab-page";
import { formatConversationTime, formatDate } from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  contentTemplates,
  growthPosts,
  type GrowthPost,
  type PostStatus,
} from "../../data/growth-data";
import { ContentNav } from "../content/content-nav";
import { PostFormDialog, type PostFormValues } from "./post-form";

type PostFilter = "ALL" | PostStatus;

const filters: { value: PostFilter; label: string }[] = [
  { value: "ALL", label: "All posts" },
  { value: "DRAFT", label: "Drafts" },
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "NEEDS_APPROVAL", label: "Needs review" },
  { value: "PUBLISHED", label: "Published" },
];

const statusTone: Record<PostStatus, "neutral" | "info" | "warning" | "success"> = {
  DRAFT: "neutral",
  SCHEDULED: "info",
  NEEDS_APPROVAL: "warning",
  PUBLISHED: "success",
};

function statusLabel(status: PostStatus) {
  if (status === "NEEDS_APPROVAL") return "Needs review";
  return status.charAt(0) + status.slice(1).toLowerCase();
}

export function PostsPage() {
  const { state } = useDemoStore();
  const { confirm } = useConfirmationDialog();
  const [searchParams, setSearchParams] = useSearchParams();
  const [posts, setPosts] = React.useState<GrowthPost[]>(growthPosts);
  const [filter, setFilter] = React.useState<PostFilter>("ALL");
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<GrowthPost | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<GrowthPost | null>(null);
  const [composerSeed, setComposerSeed] = React.useState<{
    content: string;
    channels: string[];
  } | null>(null);

  React.useEffect(() => {
    const editId = searchParams.get("edit");
    const newParam = searchParams.get("new");
    const templateId = searchParams.get("template");
    if (editId) {
      const post = posts.find((item) => item.id === editId);
      if (post) setSelected(post);
      setSearchParams({}, { replace: true });
      return;
    }
    if (newParam === "1") {
      const template = templateId
        ? contentTemplates.find((item) => item.id === templateId)
        : null;
      setComposerSeed(
        template ? { content: template.content, channels: template.channels } : null,
      );
      setEditing(null);
      setFormOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [posts, searchParams, setSearchParams]);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return posts.filter((post) => {
      if (filter !== "ALL" && post.status !== filter) return false;
      if (!needle) return true;
      return [post.content, post.author, ...post.channels]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [filter, posts, query]);

  function countFor(value: PostFilter) {
    return value === "ALL"
      ? posts.length
      : posts.filter((post) => post.status === value).length;
  }

  function upsertPost(values: PostFormValues) {
    if (editing) {
      setPosts((current) =>
        current.map((post) =>
          post.id === editing.id
            ? {
                ...post,
                content: values.content,
                channels: values.channels,
                status: values.status,
                scheduledAt: values.scheduledAt,
              }
            : post,
        ),
      );
      setSelected((current) =>
        current && current.id === editing.id
          ? {
              ...current,
              content: values.content,
              channels: values.channels,
              status: values.status,
              scheduledAt: values.scheduledAt,
            }
          : current,
      );
      toast.success("Post updated.");
      setEditing(null);
      return;
    }
    const post: GrowthPost = {
      id: `post_${Date.now()}`,
      content: values.content,
      channels: values.channels,
      status: values.status,
      scheduledAt: values.scheduledAt,
      author: state.user.name,
      engagement: null,
    };
    setPosts((current) => [post, ...current]);
    toast.success("Post created.");
  }

  async function deletePost(post: GrowthPost) {
    const confirmed = await confirm({
      title: "Delete post?",
      description: "This removes the post from the demo workspace.",
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    setPosts((current) => current.filter((item) => item.id !== post.id));
    setSelected(null);
    toast.success("Post deleted.");
  }

  function approvePost(post: GrowthPost) {
    setPosts((current) =>
      current.map((item) => (item.id === post.id ? { ...item, status: "PUBLISHED" } : item)),
    );
    setSelected((current) => (current ? { ...current, status: "PUBLISHED" } : current));
    toast.success("Post approved.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Posts"
        description={`${posts.length} posts across Instagram, Facebook and LinkedIn`}
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setComposerSeed(null);
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" />
            New post
          </Button>
        }
        toolbar={
          <>
            <ContentNav />
            <nav className="lab-tabs" aria-label="Post views">
              {filters.map((item) => (
                <Button
                  key={item.value}
                  type="button"
                  variant="ghost"
                  className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${filter === item.value ? " is-active" : ""}`}
                  aria-current={filter === item.value ? "page" : undefined}
                  onClick={() => setFilter(item.value)}
                >
                  {item.label}
                  <span className="lab-tab-count">{countFor(item.value)}</span>
                </Button>
              ))}
            </nav>
            <div className="lab-toolbar">
              <LabSearch
                value={query}
                onChange={setQuery}
                placeholder="Search posts…"
                ariaLabel="Search posts"
              />
              <span className="ml-auto text-[11px] text-muted-foreground">
                {filtered.length} shown
              </span>
            </div>
          </>
        }
      >
        {filtered.length ? (
          <div className="lab-card-grid">
            {filtered.map((post) => (
              <Button
                key={post.id}
                type="button"
                variant="ghost"
                className="lab-card block h-auto min-h-0 w-full whitespace-normal text-left font-normal text-foreground"
                onClick={() => setSelected(post)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap gap-1">
                    {post.channels.map((channel) => (
                      <span key={channel} className="lab-pill">
                        {channel}
                      </span>
                    ))}
                  </div>
                  <LabPill tone={statusTone[post.status]}>{statusLabel(post.status)}</LabPill>
                </div>
                <p className="mt-4 line-clamp-3 text-sm leading-5 text-foreground">{post.content}</p>
                <div className="mt-5 flex items-center justify-between gap-3 border-t border-[var(--lab-line)] pt-3 text-[11px] text-muted-foreground">
                  <span>
                    {post.scheduledAt
                      ? `${post.status === "PUBLISHED" ? "Published" : "Scheduled"} ${formatConversationTime(post.scheduledAt)}`
                      : "Draft"}
                  </span>
                  {post.engagement ? (
                    <span className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="size-3" />
                        {post.engagement.likes}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="size-3" />
                        {post.engagement.comments}
                      </span>
                    </span>
                  ) : (
                    <span>{post.author}</span>
                  )}
                </div>
              </Button>
            ))}
          </div>
        ) : (
          <LabEmptyState
            icon={SearchX}
            title={posts.length ? "No matching posts" : "No posts yet"}
            description={
              posts.length
                ? "Try a different search or status."
                : "Create the first post for this workspace."
            }
            action={
              posts.length ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setFilter("ALL");
                  }}
                >
                  Clear filters
                </Button>
              ) : (
                <Button onClick={() => setFormOpen(true)}>
                  <Plus className="size-4" />
                  New post
                </Button>
              )
            }
          />
        )}
      </LabPage>

      <PostFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) {
            setEditing(null);
            setComposerSeed(null);
          }
        }}
        post={editing}
        initialContent={editing ? undefined : composerSeed?.content}
        initialChannels={editing ? undefined : composerSeed?.channels}
        onSubmit={upsertPost}
      />

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title="Post"
        description={selected ? `${selected.author} · ${selected.channels.join(", ")}` : undefined}
        footer={
          selected ? (
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => void deletePost(selected)}
              >
                <Trash2 className="size-4" />
                Delete
              </Button>
              <div className="flex gap-2">
                {selected.status === "NEEDS_APPROVAL" ? (
                  <Button onClick={() => approvePost(selected)}>
                    <Check className="size-4" />
                    Approve
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditing(selected);
                    setSelected(null);
                    setFormOpen(true);
                  }}
                >
                  <Pencil className="size-4" />
                  Edit
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <LabPill tone={statusTone[selected.status]}>{statusLabel(selected.status)}</LabPill>
              {selected.channels.map((channel) => (
                <span key={channel} className="lab-pill">
                  {channel}
                </span>
              ))}
            </div>

            <div className="rounded-xl border bg-secondary/20 p-4 text-sm leading-6 text-foreground">
              {selected.content}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Author
                </p>
                <p className="mt-1 text-sm">{selected.author}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  {selected.status === "PUBLISHED" ? "Published" : "Scheduled"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selected.scheduledAt ? formatDate(selected.scheduledAt) : "Not scheduled"}
                </p>
              </div>
            </div>

            {selected.engagement ? (
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: "Likes", value: selected.engagement.likes, icon: Heart },
                  { label: "Comments", value: selected.engagement.comments, icon: MessageCircle },
                  { label: "Reach", value: selected.engagement.reach, icon: Users },
                ].map((metric) => {
                  const Icon = metric.icon;
                  return (
                    <div key={metric.label} className="rounded-lg border bg-background/60 px-3 py-2.5">
                      <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Icon className="size-3" />
                        {metric.label}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums">
                        {metric.value.toLocaleString("en-US")}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
