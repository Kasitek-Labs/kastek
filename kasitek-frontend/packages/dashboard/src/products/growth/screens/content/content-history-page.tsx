import { Download } from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import {
  LabPage,
  LabPageLayout,
  LabTableSurface,
} from "@/shared/components/lab-page";
import { formatDate } from "@/shared/lib/format";
import { growthPosts } from "../../data/growth-data";
import { ContentNav } from "./content-nav";

export function ContentHistoryPage() {
  const navigate = useNavigate();
  const published = growthPosts.filter((post) => post.status === "PUBLISHED");

  return (
    <LabPageLayout>
      <LabPage
        title="History"
        description="Published posts and their performance."
        actions={
          <Button variant="outline" onClick={() => toast.info("History export is unavailable in the demo.")}>
            <Download className="size-4" />
            Export
          </Button>
        }
        toolbar={<ContentNav />}
      >
        <LabTableSurface footer={`${published.length} published ${published.length === 1 ? "post" : "posts"}`}>
          <div className="lab-data-table-wrap">
            <table className="lab-data-table">
              <thead>
                <tr>
                  <th>Post</th>
                  <th>Channels</th>
                  <th>Published</th>
                  <th>Likes</th>
                  <th>Comments</th>
                  <th>Reach</th>
                </tr>
              </thead>
              <tbody>
                {published.map((post) => (
                  <tr
                    key={post.id}
                    className="is-clickable"
                    onClick={() => navigate(`/growth/content?edit=${post.id}`)}
                  >
                    <td>
                      <span className="lab-cell-title line-clamp-2">{post.content}</span>
                      <div className="lab-secondary">{post.author}</div>
                    </td>
                    <td className="text-xs text-muted-foreground">{post.channels.join(", ")}</td>
                    <td className="text-xs text-muted-foreground">
                      {post.scheduledAt ? formatDate(post.scheduledAt) : "—"}
                    </td>
                    <td className="lab-cell-num">{post.engagement?.likes ?? 0}</td>
                    <td className="lab-cell-num">{post.engagement?.comments ?? 0}</td>
                    <td className="lab-cell-num">
                      {post.engagement?.reach.toLocaleString("en-US") ?? "0"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </LabTableSurface>
      </LabPage>
    </LabPageLayout>
  );
}
