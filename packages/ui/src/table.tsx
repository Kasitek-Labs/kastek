import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";
import * as React from "react";

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  const kit = useDesignPilotKit();
  return (
    <div
      data-slot="table-container"
      className={cn(
        "relative w-full overflow-x-auto",
        kit && "kt-table-shell kt-scroll kt-table-scroll",
      )}
    >
      <table
        data-slot="table"
        className={cn(
          kit ? "kt-table kt-surface-table w-full caption-bottom" : "w-full caption-bottom text-sm",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  const kit = useDesignPilotKit();
  return (
    <thead
      data-slot="table-header"
      className={cn(!kit && "[&_tr]:border-b", className)}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  const kit = useDesignPilotKit();
  return (
    <tbody
      data-slot="table-body"
      className={cn(!kit && "[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

export function TableFooter({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  const kit = useDesignPilotKit();
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        kit
          ? "kt-surface-table-footer"
          : "bg-muted/50 border-t font-medium [&>tr]:last:border-b-0",
        className,
      )}
      {...props}
    />
  );
}

export function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  const kit = useDesignPilotKit();
  return (
    <tr
      data-slot="table-row"
      className={cn(
        kit
          ? "kt-surface-table-row transition-colors"
          : "hover:bg-muted/50 data-[state=selected]:bg-muted data-[selected=true]:bg-muted border-b transition-colors",
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  const kit = useDesignPilotKit();
  return (
    <th
      data-slot="table-head"
      className={cn(
        kit
          ? "text-left align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]"
          : "text-foreground h-10 px-2 text-left align-middle font-medium whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  const kit = useDesignPilotKit();
  return (
    <td
      data-slot="table-cell"
      className={cn(
        kit
          ? "align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]"
          : "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className,
      )}
      {...props}
    />
  );
}

export function TableCaption({ className, ...props }: React.HTMLAttributes<HTMLTableCaptionElement>) {
  const kit = useDesignPilotKit();
  return (
    <caption
      data-slot="table-caption"
      className={cn(
        kit ? "kt-surface-table-caption" : "text-muted-foreground mt-4 text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { DataTable } from "./data-table.js";
export type {
  Column,
  DataTableProps,
  Sort,
  TableAlign,
  TableBulkAction,
  TableBulkActions,
  TableColumnVisibility,
  TableDensity,
  TableDensityControl,
  TableErrorInfo,
  TableFilter,
  TableFilterOption,
  TablePagination,
  TablePartialFailure,
  TableSearch,
  TableSelection,
} from "./data-table.js";
