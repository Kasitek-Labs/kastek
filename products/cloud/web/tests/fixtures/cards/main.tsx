import { createRoot } from "react-dom/client";
import "../../../src/styles/nexus.css";
import { FixtureFoundation } from "../foundation";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@kasitek-labs/ui/card";

createRoot(document.getElementById("root")!).render(
  <FixtureFoundation theme="dark">
    <Card data-testid="ordinary" className="card card-pad"><h2>Ordinary card</h2><p>Content</p></Card>
    <Card data-testid="compound">
      <CardHeader><CardTitle>Compound card</CardTitle></CardHeader>
      <CardContent>Content</CardContent><CardFooter>Footer</CardFooter>
    </Card>
    <Card data-testid="flush" className="p-0">Explicit flush card</Card>
    <Card data-testid="custom" className="p-4">Explicit inset</Card>
    <Card data-testid="nested"><Card data-testid="nested-child"><CardContent>Nested compound</CardContent></Card></Card>
  </FixtureFoundation>,
);
