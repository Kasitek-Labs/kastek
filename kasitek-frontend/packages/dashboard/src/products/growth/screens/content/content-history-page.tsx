import { Download } from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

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
          <Table className="lab-data-table">
            <TableHeader>
              <TableRow className="border-0">
                <TableHead className="whitespace-normal">Post</TableHead>
                <TableHead className="whitespace-normal">Channels</TableHead>
                <TableHead className="whitespace-normal">Published</TableHead>
                <TableHead className="whitespace-normal">Likes</TableHead>
                <TableHead className="whitespace-normal">Comments</TableHead>
                <TableHead className="whitespace-normal">Reach</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {published.map((post) => (
                <TableRow
                  key={post.id}
                  className="is-clickable border-0"
                  onClick={() => navigate(`/growth/content?edit=${post.id}`)}
                >
                  <TableCell className="whitespace-normal">
                    <span className="lab-cell-title line-clamp-2">{post.content}</span>
                    <div className="lab-secondary">{post.author}</div>
                  </TableCell>
                  <TableCell className="whitespace-normal text-xs text-muted-foreground">
                    {post.channels.join(", ")}
                  </TableCell>
                  <TableCell className="whitespace-normal text-xs text-muted-foreground">
                    {post.scheduledAt ? formatDate(post.scheduledAt) : "—"}
                  </TableCell>
                  <TableCell className="lab-cell-num whitespace-normal">
                    {post.engagement?.likes ?? 0}
                  </TableCell>
                  <TableCell className="lab-cell-num whitespace-normal">
                    {post.engagement?.comments ?? 0}
                  </TableCell>
                  <TableCell className="lab-cell-num whitespace-normal">
                    {post.engagement?.reach.toLocaleString("en-US") ?? "0"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </LabTableSurface>
      </LabPage>
    </LabPageLayout>
  );
}
