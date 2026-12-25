// 右侧多屏画布：支持单屏、左右分屏、上下分屏、3 列分屏、上下左右 4 屏网格。
// 支持拖拽分隔条实时调整比例，以及从左侧融合工作区树拖放任意 Session 至任意窗格（含单屏边缘自动分屏热区）。
import { useRef, useState, type DragEvent, type PointerEvent } from "react";
import { Columns2, Rows2, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEFAULT_COL3_RATIOS } from "../mock-data";
import type { TokimekiViewerClient } from "../../viewer/client";
import type { SessionMetaPatch } from "../hooks/use-workbench-store";
import {
  paneSlotBadge,
  type LocalSessionItem,
  type PaneSlot,
  type SplitLayoutMode,
  type TerminalLine,
  type WorkbenchWorkspace,
} from "../types";
import { TerminalPaneLive } from "./terminal-pane-live";
import { TerminalPaneMock } from "./terminal-pane-mock";

export const DRAG_SESSION_MIME = "application/x-tokimeki-session-id";

type DropIntent =
  | { readonly slot: PaneSlot; readonly autoLayout?: SplitLayoutMode; readonly label: string }
  | null;

type ResizeTarget = "split-x" | "split-y" | "col3-0" | "col3-1" | null;

interface SplitCanvasProps {
  readonly workspace: WorkbenchWorkspace;
  readonly sessionById: ReadonlyMap<string, LocalSessionItem>;
  readonly workspaceSessions: readonly LocalSessionItem[];
  readonly transcripts: Record<string, TerminalLine[]>;
  readonly draggingSessionId: string | null;
  readonly isTouchDevice: boolean;
  readonly onSetLayout: (mode: SplitLayoutMode) => void;
  readonly onSetSplitRatio: (ratio: number) => void;
  readonly onSetSplitRatioY: (ratio: number) => void;
  readonly onSetCol3Ratios: (ratios: readonly [number, number, number]) => void;
  readonly onFocusPane: (slot: PaneSlot) => void;
  readonly onDropSession: (
    sessionId: string,
    slot: PaneSlot,
    autoLayout?: SplitLayoutMode,
  ) => void;
  readonly onClosePane: (slot: PaneSlot) => void;
  readonly onToggleConnection: (sessionId: string) => void;
  readonly onUnlockPasscode: (sessionId: string) => void;
  readonly onRequestSpawnShell: (session: LocalSessionItem) => void;
  readonly onRunCommand: (sessionId: string, command: string) => void;
  readonly onUpdateSessionMeta: (sessionId: string, patch: SessionMetaPatch) => void;
  readonly onRegisterLiveClient: (
    sessionId: string,
    client: TokimekiViewerClient | null,
  ) => void;
  readonly onOpenAttach: () => void;
  readonly onOpenHost: () => void;
  readonly onLoadDemo: () => void;
}

function slotDropLabel(layout: SplitLayoutMode, slot: PaneSlot): string {
  if (layout === "split-horizontal") return slot === "p1" ? "Left pane" : "Right pane";
  if (layout === "split-vertical") return slot === "p1" ? "Top pane" : "Bottom pane";
  if (layout === "split-3col") {
    if (slot === "p1") return "Column 1";
    if (slot === "p2") return "Column 2";
    return "Column 3";
  }
  if (layout === "grid-2x2") {
    if (slot === "p1") return "Top-left";
    if (slot === "p2") return "Top-right";
    if (slot === "p3") return "Bottom-left";
    return "Bottom-right";
  }
  return "Main pane";
}

export function SplitCanvas({
  workspace,
  sessionById,
  workspaceSessions,
  transcripts,
  draggingSessionId,
  isTouchDevice,
  onSetLayout,
  onSetSplitRatio,
  onSetSplitRatioY,
  onSetCol3Ratios,
  onFocusPane,
  onDropSession,
  onClosePane,
  onToggleConnection,
  onUnlockPasscode,
  onRequestSpawnShell,
  onRunCommand,
  onUpdateSessionMeta,
  onRegisterLiveClient,
  onOpenAttach,
  onOpenHost,
  onLoadDemo,
}: SplitCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dropIntent, setDropIntent] = useState<DropIntent>(null);
  const [resizeTarget, setResizeTarget] = useState<ResizeTarget>(null);

  const getSession = (slot: PaneSlot): LocalSessionItem | null => {
    const id = workspace.panes[slot];
    return id !== null ? (sessionById.get(id) ?? null) : null;
  };

  const resolveDraggedId = (event: DragEvent): string | null => {
    const fromData =
      event.dataTransfer.getData(DRAG_SESSION_MIME) ||
      event.dataTransfer.getData("text/plain");
    return fromData || draggingSessionId;
  };

  const handlePaneDragOver = (slot: PaneSlot, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = (event.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (event.clientY - rect.top) / Math.max(1, rect.height);

    if (workspace.layout === "single") {
      if (relX >= 0.68 && relY < 0.78) {
        setDropIntent({
          slot: "p2",
          autoLayout: "split-horizontal",
          label: "Split left / right",
        });
        return;
      }
      if (relY >= 0.68) {
        setDropIntent({
          slot: "p2",
          autoLayout: "split-vertical",
          label: "Split top / bottom",
        });
        return;
      }
      setDropIntent({ slot: "p1", label: "Main pane" });
      return;
    }

    setDropIntent({
      slot,
      label: slotDropLabel(workspace.layout, slot),
    });
  };

  const handlePaneDrop = (slot: PaneSlot, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const sessionId = resolveDraggedId(event);
    const intent = dropIntent;
    setDropIntent(null);
    if (!sessionId) return;
    if (intent !== null) {
      onDropSession(sessionId, intent.slot, intent.autoLayout);
    } else {
      onDropSession(sessionId, slot);
    }
  };

  const startResize =
    (target: Exclude<ResizeTarget, null>) => (event: PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setResizeTarget(target);
    };

  const moveResize = (event: PointerEvent<HTMLDivElement>) => {
    if (!resizeTarget || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = (event.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (event.clientY - rect.top) / Math.max(1, rect.height);

    if (resizeTarget === "split-x") {
      onSetSplitRatio(relX);
      return;
    }
    if (resizeTarget === "split-y") {
      if (workspace.layout === "split-vertical") {
        onSetSplitRatio(relY);
      } else {
        onSetSplitRatioY(relY);
      }
      return;
    }
    if (resizeTarget === "col3-0") {
      const [r0, r1, r2] = workspace.col3Ratios;
      const sum01 = r0 + r1;
      const next0 = Math.min(sum01 - 0.18, Math.max(0.18, relX));
      const next1 = Math.max(0.18, sum01 - next0);
      onSetCol3Ratios([next0, next1, r2]);
      return;
    }
    if (resizeTarget === "col3-1") {
      const [r0, r1, r2] = workspace.col3Ratios;
      const sum12 = r1 + r2;
      const next1 = Math.min(sum12 - 0.18, Math.max(0.18, relX - r0));
      const next2 = Math.max(0.18, sum12 - next1);
      onSetCol3Ratios([r0, next1, next2]);
    }
  };

  const stopResize = (event: PointerEvent<HTMLDivElement>) => {
    if (!resizeTarget) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizeTarget(null);
  };

  const renderDropOverlay = (slot: PaneSlot) => {
    if (dropIntent === null) return null;
    if (workspace.layout === "single" && slot === "p1") {
      const isRightEdge = dropIntent.autoLayout === "split-horizontal";
      const isBottomEdge = dropIntent.autoLayout === "split-vertical";
      return (
        <div className="pointer-events-none absolute inset-0 z-20" aria-hidden="true">
          <div
            className={cn(
              "absolute flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/15 text-xs font-medium text-primary transition-all duration-150",
              isRightEdge
                ? "inset-y-1 right-1 left-1/2"
                : isBottomEdge
                  ? "inset-x-1 bottom-1 top-1/2"
                  : "inset-1",
            )}
          >
            <span className="inline-flex items-center gap-1.5 rounded-md bg-background/95 px-2.5 py-1 shadow">
              {isRightEdge ? (
                <Columns2 className="size-3.5" />
              ) : isBottomEdge ? (
                <Rows2 className="size-3.5" />
              ) : (
                <Square className="size-3.5" />
              )}
              {dropIntent.label}
            </span>
          </div>
        </div>
      );
    }

    if (dropIntent.slot !== slot) return null;
    return (
      <div
        className="pointer-events-none absolute inset-1 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/15 text-xs font-medium text-primary"
        aria-hidden="true"
      >
        <span className="rounded-md bg-background/95 px-2.5 py-1 shadow">
          {dropIntent.label}
        </span>
      </div>
    );
  };

  const renderPane = (slot: PaneSlot, style?: React.CSSProperties, extraClass?: string) => {
    const session = getSession(slot);
    const isMulti = workspace.layout !== "single";
    const slotTag = paneSlotBadge(workspace.layout, slot);
    return (
      <div
        key={slot}
        onDragOver={(e) => handlePaneDragOver(slot, e)}
        onDrop={(e) => handlePaneDrop(slot, e)}
        style={style}
        className={cn("relative min-h-0 min-w-0", extraClass)}
      >
        {session !== null && session.isMock !== true ? (
          <TerminalPaneLive
            key={session.id}
            slot={slot}
            slotTag={isMulti ? slotTag : undefined}
            session={session}
            focused={workspace.focusedPane === slot}
            canExpandToSingle={isMulti}
            isTouchDevice={isTouchDevice}
            onFocus={() => onFocusPane(slot)}
            onExpandToSingle={() => onDropSession(session.id, "p1", "single")}
            onClosePane={() => onClosePane(slot)}
            onToggleConnection={onToggleConnection}
            onRequestSpawnShell={onRequestSpawnShell}
            onUpdateSessionMeta={onUpdateSessionMeta}
            onRegisterLiveClient={onRegisterLiveClient}
          />
        ) : (
          <TerminalPaneMock
            slot={slot}
            slotTag={isMulti ? slotTag : undefined}
            session={session}
            lines={session ? (transcripts[session.id] ?? []) : []}
            focused={workspace.focusedPane === slot}
            canExpandToSingle={isMulti}
            isTouchDevice={isTouchDevice}
            availableSessions={workspaceSessions}
            onFocus={() => onFocusPane(slot)}
            onExpandToSingle={() => {
              if (session) {
                onDropSession(session.id, "p1", "single");
              } else {
                onSetLayout("single");
              }
            }}
            onClosePane={() => onClosePane(slot)}
            onToggleConnection={onToggleConnection}
            onUnlockPasscode={onUnlockPasscode}
            onRequestSpawnShell={onRequestSpawnShell}
            onRunCommand={onRunCommand}
            onPickSession={(id) => onDropSession(id, slot)}
            onOpenAttach={onOpenAttach}
            onOpenHost={onOpenHost}
            onLoadDemo={onLoadDemo}
          />
        )}
        {renderDropOverlay(slot)}
      </div>
    );
  };

  const renderDivider = (
    orientation: "vertical" | "horizontal",
    target: Exclude<ResizeTarget, null>,
    valueNow: number,
    onReset: () => void,
    onNudge: (delta: number) => void,
  ) => (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label="Resize split panes"
      aria-valuenow={Math.round(valueNow * 100)}
      aria-valuemin={18}
      aria-valuemax={82}
      onPointerDown={startResize(target)}
      onPointerMove={moveResize}
      onPointerUp={stopResize}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          onNudge(-0.05);
        } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          onNudge(0.05);
        }
      }}
      className={cn(
        "group relative flex shrink-0 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        orientation === "vertical" ? "w-2 cursor-col-resize" : "h-2 cursor-row-resize",
      )}
    >
      <span
        className={cn(
          "rounded-full bg-border transition-colors group-hover:bg-primary",
          orientation === "vertical" ? "h-8 w-1" : "h-1 w-8",
          resizeTarget === target && "bg-primary",
        )}
      />
    </div>
  );

  const p1Pct = `${(workspace.splitRatio * 100).toFixed(2)}%`;
  const p2Pct = `${((1 - workspace.splitRatio) * 100).toFixed(2)}%`;
  const row1Pct = `${(workspace.splitRatioY * 100).toFixed(2)}%`;
  const row2Pct = `${((1 - workspace.splitRatioY) * 100).toFixed(2)}%`;
  const [c0, c1, c2] = workspace.col3Ratios;

  return (
    <div
      ref={containerRef}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropIntent(null);
        }
      }}
      className={cn(
        "relative flex min-h-0 flex-1 overflow-hidden p-2 sm:p-2.5",
        workspace.layout === "split-horizontal" || workspace.layout === "split-3col"
          ? "flex-row"
          : "flex-col",
        resizeTarget !== null && "select-none",
      )}
    >
      {/* 1. 单屏 */}
      {workspace.layout === "single" && renderPane("p1", undefined, "flex-1")}

      {/* 2. 左右 2 列分屏 */}
      {workspace.layout === "split-horizontal" && (
        <>
          {renderPane("p1", { width: p1Pct })}
          {renderDivider(
            "vertical",
            "split-x",
            workspace.splitRatio,
            () => onSetSplitRatio(0.5),
            (d) => onSetSplitRatio(workspace.splitRatio + d),
          )}
          {renderPane("p2", { width: p2Pct })}
        </>
      )}

      {/* 3. 上下 2 行分屏 */}
      {workspace.layout === "split-vertical" && (
        <>
          {renderPane("p1", { height: p1Pct })}
          {renderDivider(
            "horizontal",
            "split-y",
            workspace.splitRatio,
            () => onSetSplitRatio(0.5),
            (d) => onSetSplitRatio(workspace.splitRatio + d),
          )}
          {renderPane("p2", { height: p2Pct })}
        </>
      )}

      {/* 4. 3 列分屏 */}
      {workspace.layout === "split-3col" && (
        <>
          {renderPane("p1", { width: `${(c0 * 100).toFixed(2)}%` })}
          {renderDivider(
            "vertical",
            "col3-0",
            c0,
            () => onSetCol3Ratios(DEFAULT_COL3_RATIOS),
            (d) => onSetCol3Ratios([c0 + d, c1 - d, c2]),
          )}
          {renderPane("p2", { width: `${(c1 * 100).toFixed(2)}%` })}
          {renderDivider(
            "vertical",
            "col3-1",
            c0 + c1,
            () => onSetCol3Ratios(DEFAULT_COL3_RATIOS),
            (d) => onSetCol3Ratios([c0, c1 + d, c2 - d]),
          )}
          {renderPane("p3", { width: `${(c2 * 100).toFixed(2)}%` })}
        </>
      )}

      {/* 5. 上下左右 4 屏（2×2 网格，同步十字分隔条） */}
      {workspace.layout === "grid-2x2" && (
        <>
          <div style={{ height: row1Pct }} className="flex min-h-0 w-full flex-row">
            {renderPane("p1", { width: p1Pct })}
            {renderDivider(
              "vertical",
              "split-x",
              workspace.splitRatio,
              () => onSetSplitRatio(0.5),
              (d) => onSetSplitRatio(workspace.splitRatio + d),
            )}
            {renderPane("p2", { width: p2Pct })}
          </div>
          {renderDivider(
            "horizontal",
            "split-y",
            workspace.splitRatioY,
            () => onSetSplitRatioY(0.5),
            (d) => onSetSplitRatioY(workspace.splitRatioY + d),
          )}
          <div style={{ height: row2Pct }} className="flex min-h-0 w-full flex-row">
            {renderPane("p3", { width: p1Pct })}
            {renderDivider(
              "vertical",
              "split-x",
              workspace.splitRatio,
              () => onSetSplitRatio(0.5),
              (d) => onSetSplitRatio(workspace.splitRatio + d),
            )}
            {renderPane("p4", { width: p2Pct })}
          </div>
        </>
      )}
    </div>
  );
}
