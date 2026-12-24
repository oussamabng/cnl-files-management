// The explorer of folders and of groups: where we are, and the cards of what is inside.
import { ArrowLeft, Edit, type LucideIcon, MoreHorizontal, Trash2 } from "lucide-react";
import { type DragEvent, Fragment, type ReactNode } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { TreeRow } from "./api.ts";
import { useDrop } from "./pages/Folders.tsx";

export function TreeBrowser({
  rows,
  here,
  visit,
  icon,
  top,
  badges,
  edit,
  remove,
  actions,
  drop,
}: {
  rows: TreeRow[];
  here?: TreeRow;
  visit: (id: string) => void;
  icon: LucideIcon /** Name of the first level. */;
  top: string;
  badges: (r: TreeRow) => string[];
  edit?: (r: TreeRow) => void;
  remove?: (r: TreeRow) => void;
  actions?: ReactNode;
  drop?: (e: DragEvent, to: TreeRow | null) => void;
}) {
  const trail: TreeRow[] = [];
  for (let r = here; r; ) {
    trail.unshift(r);
    const up: string | null = r.parentId;
    r = up ? rows.find((x) => x.id === up) : undefined;
  }
  const kids = rows.filter((r) => (r.parentId ?? "") === (here?.id ?? ""));
  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {here && (
          <Button variant="outline" size="sm" onClick={() => visit(here.parentId ?? "")}>
            <ArrowLeft />
            Retour
          </Button>
        )}
        <Breadcrumb className="min-w-0 flex-1">
          <BreadcrumbList>
            <BreadcrumbItem>
              {here ? (
                <BreadcrumbLink asChild>
                  <button type="button" onClick={() => visit("")}>
                    {top}
                  </button>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{top}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {trail.map((r) => (
              <Fragment key={r.id}>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  {r === here ? (
                    <BreadcrumbPage className="font-medium">{r.name}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <button type="button" onClick={() => visit(r.id)}>
                        {r.name}
                      </button>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        {actions}
      </div>
      {kids.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3" data-tree>
          {kids.map((r) => (
            <Card key={r.id} row={r} icon={icon} visit={visit} badges={badges} edit={edit} remove={remove} drop={drop} />
          ))}
        </div>
      )}
    </>
  );
}

function Card({
  row: r,
  icon: Icon,
  visit,
  badges,
  edit,
  remove,
  drop,
}: Pick<Parameters<typeof TreeBrowser>[0], "icon" | "visit" | "badges" | "edit" | "remove" | "drop"> & { row: TreeRow }) {
  const target = useDrop(drop, r);
  return (
    <div
      {...target.on}
      className={cn(
        "relative rounded-lg border transition-colors hover:bg-muted/50",
        target.over && "border-primary bg-blue-100",
      )}
    >
      <button type="button" className="flex w-full items-center gap-3 px-3 py-2.5 text-left" onClick={() => visit(r.id)}>
        <Icon className="size-6 shrink-0 text-blue-600" />
        <span className="min-w-0 flex-1 pr-7">
          <span className="block truncate font-medium" title={r.name}>
            {r.name}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{badges(r).join(", ")}</span>
        </span>
      </button>
      {(edit || remove) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="absolute top-2 right-2 size-8 p-0"
              title="Actions"
              aria-label={`Actions : ${r.name}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {edit && (
              <DropdownMenuItem onSelect={() => edit(r)}>
                <Edit />
                Renommer ou déplacer
              </DropdownMenuItem>
            )}
            {remove && (
              <DropdownMenuItem variant="destructive" onSelect={() => remove(r)}>
                <Trash2 />
                Supprimer
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
