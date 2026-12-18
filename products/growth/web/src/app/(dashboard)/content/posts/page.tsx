import { PostsWorkspace } from "@/components/social/posts-workspace";

export function meta() { return [{ title: "Posts | Ripple" }, { name: "robots", content: "noindex, nofollow" }]; }

export default function ContentPostsPage() {
  return <PostsWorkspace view="history" />;
}
