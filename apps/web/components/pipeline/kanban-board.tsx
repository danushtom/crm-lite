"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import type { OpportunityRow } from "@dracara/types";
import { Badge, Skeleton, cn, enter, stagger } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/shared/avatar";
import { Pop } from "@/components/shared/count";
import { apiFetch } from "@/lib/api";
import { addTo, formatMoney, formatTotals, type CurrencyTotals } from "@/lib/money";
import {
  OPPORTUNITY_KANBAN_COLUMNS,
  columnForStage,
  type OpportunityKanbanColumn,
  type OpportunityKanbanColumnId,
} from "@/lib/opportunities-kanban-columns";
import { patchRowNow, settleQuietly } from "@/lib/optimistic";
import { ALL_OPPORTUNITIES, type OpportunityWithLead } from "@/lib/queries";
import { useApiMutation } from "@/lib/use-api-mutation";
import { useShown } from "@/lib/use-shown";

const PROJECT_BLURB: Record<string, string> = {
  mvp: "MVP build",
  saas: "SaaS",
  ai: "AI / ML",
  webapp: "Web app",
  erp: "ERP integration",
  other: "Engagement",
};

const MOVE = ["opportunity-move"];

const companyOf = (opp: OpportunityWithLead) => opp.leads?.companies?.name ?? "Unknown company";

function updatedOn(opp: OpportunityWithLead): string {
  try {
    return format(parseISO(opp.updated_at), "MMM d");
  } catch {
    return "";
  }
}

function OpportunityPreview({ opp, lifted }: { opp: OpportunityWithLead; lifted?: boolean }) {
  const kind = opp.leads?.project_type ?? "other";
  // Tags categorise the prospect, so they live on the lead; pursuits no longer carry a copy.
  const tag = opp.leads?.tags?.[0] as string | undefined;

  return (
    <div
      className={cn(
        "cursor-grab rounded-xl border border-border/70 bg-card p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-[box-shadow,border-color,transform] duration-200",
        lifted ? "rotate-2 scale-[1.03] cursor-grabbing border-primary/40 shadow-xl" : "hover:border-primary/30 hover:shadow-md"
      )}
    >
      <div className="flex gap-3">
        <Avatar name={companyOf(opp)} src={opp.leads?.companies?.logo_url} square className="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <Link
              href={`/opportunities/${opp.id}`}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="line-clamp-2 text-sm font-semibold leading-snug text-foreground hover:underline"
            >
              {companyOf(opp)}
            </Link>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{updatedOn(opp)}</span>
          </div>
          {tag ? <p className="truncate text-xs text-muted-foreground">{tag}</p> : null}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold tabular-nums text-foreground">
          {formatMoney(opp.quoted_value, opp.currency, { compact: true })}
        </span>
        <Badge variant="secondary" className="max-w-[130px] truncate text-[10px] font-medium">
          {PROJECT_BLURB[kind] ?? kind}
        </Badge>
      </div>
    </div>
  );
}

function DraggableOpportunity({ opp, index }: { opp: OpportunityWithLead; index: number }) {
  const router = useRouter();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: opp.id });

  return (
    <div className={enter} style={stagger(index)}>
      <div
        ref={setNodeRef}
        {...listeners}
        {...attributes}
        aria-label={`${companyOf(opp)}, ${formatMoney(opp.quoted_value, opp.currency)}`}
        onClick={() => router.push(`/opportunities/${opp.id}`)}
        className={cn(
          "touch-manipulation rounded-xl transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
          // The card itself stays as a faint placeholder; what moves is the copy in the overlay.
          isDragging && "opacity-30"
        )}
      >
        <OpportunityPreview opp={opp} />
      </div>
    </div>
  );
}

const columnShell =
  "flex min-h-[min(420px,70vh)] w-[min(100vw-3rem,280px)] shrink-0 flex-col rounded-2xl border border-border/60 bg-muted/40 xl:w-0 xl:min-w-[190px] xl:flex-1";

function GroupColumn({ column, rows }: { column: OpportunityKanbanColumn; rows: OpportunityWithLead[] }) {
  const { setNodeRef, isOver, active } = useDroppable({ id: column.id });
  const [shown, end] = useShown(rows, 25);
  const totals = useMemo(() => {
    const sum: CurrencyTotals = {};
    for (const opp of rows) addTo(sum, Number(opp.quoted_value), opp.currency);
    return sum;
  }, [rows]);

  return (
    <section
      ref={setNodeRef}
      aria-label={column.label}
      className={cn(
        columnShell,
        "transition-[background-color,border-color,box-shadow] duration-200",
        active && "border-dashed border-border",
        isOver && "border-solid border-primary/50 bg-accent/50 ring-[3px] ring-primary/10"
      )}
    >
      <header className="flex items-center gap-2 px-3 pb-1.5 pt-3">
        <span className={cn("h-2 w-2 rounded-full", column.dot)} aria-hidden />
        <h2 className="text-sm font-semibold text-foreground">{column.label}</h2>
        <Pop value={rows.length} className="rounded-full bg-card px-2 text-xs font-medium leading-5 text-muted-foreground ring-1 ring-border/60" />
        <span className="ml-auto truncate text-xs font-medium tabular-nums text-muted-foreground">
          {Object.keys(totals).length ? formatTotals(totals) : null}
        </span>
      </header>
      <div className="flex flex-1 flex-col gap-2 p-2">
        {shown.map((opp, index) => (
          <DraggableOpportunity key={opp.id} opp={opp} index={index} />
        ))}
        {end}
        {rows.length === 0 ? (
          <p className="m-auto rounded-xl px-3 py-8 text-center text-xs text-muted-foreground">
            {active ? "Drop here" : "Nothing here"}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function KanbanSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden" aria-busy aria-label="Loading">
      {[3, 4, 2, 3, 1].map((cards, i) => (
        <div key={i} className={columnShell}>
          <div className="px-3 pb-1.5 pt-3">
            <Skeleton className="h-5 w-24" />
          </div>
          <div className="space-y-2 p-2">
            {Array.from({ length: cards }).map((_, j) => (
              <div key={j} className="rounded-xl border border-border/70 bg-card p-3">
                <div className="flex gap-3">
                  <Skeleton className="h-9 w-9 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                </div>
                <div className="mt-3 flex justify-between">
                  <Skeleton className="h-4 w-14" />
                  <Skeleton className="h-4 w-16 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Where the pointer is decides; with the keyboard, which column the card covers. */
const findColumn: CollisionDetection = (args) => {
  const under = pointerWithin(args);
  return under.length ? under : rectIntersection(args);
};

/** The arrow keys go from column to column. By default they move a card by 25 pixels. */
const byColumn: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
  const step = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0;
  const card = context.collisionRect;
  if (!step || !card) return undefined;
  event.preventDefault();
  const columns = OPPORTUNITY_KANBAN_COLUMNS.map((c) => context.droppableRects.get(c.id)).filter((r) => r !== undefined);
  const middle = card.left + card.width / 2;
  const at = columns.findIndex((rect) => middle >= rect.left && middle <= rect.left + rect.width);
  const next = columns[Math.min(Math.max(Math.max(at, 0) + step, 0), columns.length - 1)];
  return next ? { x: next.left + 8, y: currentCoordinates.y } : undefined;
};

export function KanbanBoard({ opportunities }: { opportunities: OpportunityWithLead[] }) {
  const qc = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    // By touch a card is picked up by holding it. A finger that moves at once wants to scroll.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: byColumn,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    })
  );

  const move = useApiMutation({
    errorTitle: "Could not move the card",
    mutationKey: MOVE,
    // One after the other, so that moving a card twice in a row sends the version that the
    // first move produced and not the one from before it.
    scope: { id: "opportunity-move" },
    // Stage belongs to the pursuit. This used to PATCH /leads/{id}/stage, which went away
    // when leads stopped carrying a mirrored copy of it.
    mutationFn: ({ id, stage }: { id: string; stage: OpportunityRow["stage"] }) => {
      const current = qc.getQueryData<OpportunityWithLead[]>(ALL_OPPORTUNITIES)?.find((o) => o.id === id);
      return apiFetch<OpportunityRow>(`/opportunities/${id}`, {
        method: "PATCH",
        headers: current ? { "If-Match": `"${current.version}"` } : undefined,
        body: JSON.stringify({ stage }),
      });
    },
    // The card is in its new column before the server knows about it.
    onMutate: ({ id, stage }) => patchRowNow(qc, ["opportunities"], id, { stage, updated_at: new Date().toISOString() }),
    onSuccess: (saved) => patchRowNow(qc, ["opportunities"], saved.id, { version: saved.version }),
    onSettled: () => settleQuietly(qc, MOVE, [["opportunities"], ["opportunity"], ["leads"], ["dashboard"]]),
  });

  const columns = useMemo(() => {
    const map = new Map<OpportunityKanbanColumnId, OpportunityWithLead[]>(
      OPPORTUNITY_KANBAN_COLUMNS.map((column) => [column.id, []])
    );
    for (const opp of [...opportunities].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) {
      const id = columnForStage(opp.stage);
      if (id) map.get(id)!.push(opp);
    }
    return map;
  }, [opportunities]);

  const find = (id: string | number) => opportunities.find((o) => o.id === String(id));

  function onDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    const target = OPPORTUNITY_KANBAN_COLUMNS.find((c) => c.id === over?.id);
    const opp = find(active.id);
    // Same column: the card already sits in this swimlane, so keep its granular stage.
    if (!target || !opp || target.stages.includes(opp.stage)) return;
    move.mutate({ id: opp.id, stage: target.dropStage });
  }

  // What a screen reader says. The default reads out database ids.
  const name = (id: string | number) => {
    const opp = find(id);
    return opp ? companyOf(opp) : "Card";
  };
  const place = (id?: string | number) => OPPORTUNITY_KANBAN_COLUMNS.find((c) => c.id === id)?.label;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${name(active.id)} is over ${place(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `${name(active.id)} is now in ${place(over.id)}.` : `${name(active.id)} was put back.`),
    onDragCancel: ({ active }) => `${name(active.id)} was put back.`,
  };

  const activeOpp = activeId ? find(activeId) : undefined;

  return (
    <DndContext
      // A fixed id: the generated one differs between the server and the browser.
      id="pipeline"
      sensors={sensors}
      collisionDetection={findColumn}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: "Press space to pick up a card, the left and right arrows to choose a column, and space again to drop it.",
        },
      }}
      onDragStart={(event) => setActiveId(String(event.active.id))}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={onDragEnd}
    >
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:px-0">
        {OPPORTUNITY_KANBAN_COLUMNS.map((column) => (
          <GroupColumn key={column.id} column={column} rows={columns.get(column.id) ?? []} />
        ))}
      </div>
      {/* No flight back: by the time the card is let go it is already in its new column. */}
      <DragOverlay dropAnimation={null}>{activeOpp ? <OpportunityPreview opp={activeOpp} lifted /> : null}</DragOverlay>
    </DndContext>
  );
}
