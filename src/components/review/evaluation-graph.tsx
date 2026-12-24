"use client";

import { memo, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { useKeyPace } from "@/components/use-step-keys";
import {
  selectGraphPositionIndex,
  toEvaluationGraphGaps,
  toEvaluationGraphSegments,
  type EvaluationGraph,
  type EvaluationGraphPoint,
} from "@/lib/review/evaluation-graph";
import type { KeyMoment } from "@/lib/review/game-summary";

import { formatGraphPointValue } from "./review-format";
import styles from "./evaluation-graph.module.css";

/**
 * Internal SVG units, stretched to whatever box the layout gives the plot.
 * Strokes opt out of scaling, and round marks are HTML so they stay round.
 */
const VIEW_WIDTH = 600;
const VIEW_HEIGHT = 200;

/** Left and Right Arrow are missing because they work on the whole page. */
const KEY_STEPS: Record<string, number> = {
  ArrowUp: 1,
  ArrowDown: -1,
  PageUp: 10,
  PageDown: -10,
  Home: -Infinity,
  End: Infinity,
};

export interface EvaluationGraphViewProps {
  graph: EvaluationGraph;
  /** Moves to mark and to offer as shortcuts. */
  moments: readonly KeyMoment[];
  /** Canonical selected position index shared with the board and move list. */
  selectedIndex: number;
  onSelectPosition: (positionIndex: number) => void;
}

/** Fractions of the plot from its left and top edges. */
function across(positionIndex: number, lastIndex: number): number {
  return lastIndex <= 0 ? 0.5 : positionIndex / lastIndex;
}
function down(displayValue: number, boundPawns: number): number {
  const ratio = Math.max(-1, Math.min(1, displayValue / boundPawns));
  return (1 - ratio) / 2;
}
const percent = (fraction: number) => `${fraction * 100}%`;

function describePoint(point: EvaluationGraphPoint): string {
  return `${point.label}, ${formatGraphPointValue(point)}`;
}

function pointState(point: EvaluationGraphPoint | undefined): string {
  if (!point) return "unavailable";
  if (point.evaluation) return "engine";
  return point.terminal ? "terminal" : "unavailable";
}

function EvaluationGraphViewComponent({
  graph,
  moments,
  selectedIndex,
  onSelectPosition,
}: EvaluationGraphViewProps) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const lastIndex = graph.points.length - 1;

  const segments = useMemo(() => {
    const last = graph.points.length - 1;
    return toEvaluationGraphSegments(graph).map(({ points }) => {
      const coordinates = points.map((point) => ({
        x: across(point.positionIndex, last) * VIEW_WIDTH,
        y: down(point.displayValue, graph.boundPawns) * VIEW_HEIGHT,
      }));
      const line = coordinates
        .map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x} ${y}`)
        .join(" ");
      return {
        key: points[0].positionIndex,
        line,
        // White's share of the plot is everything below the evaluation line,
        // so an even position reads as an even split. A lone plottable point
        // has no run to fill, only a marker.
        whiteArea:
          coordinates.length > 1
            ? `M${coordinates[0].x} ${VIEW_HEIGHT} ${line.slice(1)} L${coordinates[coordinates.length - 1].x} ${VIEW_HEIGHT} Z`
            : null,
        single: points.length === 1 ? points[0] : null,
      };
    });
  }, [graph]);

  // Unknown stretches are drawn as explicit neutral bands rather than being
  // left dark, which would otherwise read as a Black advantage.
  const gaps = useMemo(() => {
    const last = graph.points.length - 1;
    return toEvaluationGraphGaps(graph).map((gap) => {
      const left = gap.startIndex === 0 ? 0 : across(gap.startIndex - 1, last);
      const right = gap.endIndex === last ? 1 : across(gap.endIndex + 1, last);
      return {
        key: gap.startIndex,
        x: left * VIEW_WIDTH,
        width: Math.max((right - left) * VIEW_WIDTH, 1),
      };
    });
  }, [graph]);

  const selectedPoint = graph.points[selectedIndex] ?? graph.points[0];
  const hoveredPoint =
    hoveredIndex === null ? null : (graph.points[hoveredIndex] ?? null);
  const readoutPoint = hoveredPoint ?? selectedPoint;
  const selectedX = across(selectedPoint?.positionIndex ?? 0, lastIndex);

  const pace = useKeyPace();
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = KEY_STEPS[event.key];
    const { altKey, ctrlKey, metaKey, shiftKey } = event;
    if (!step || altKey || ctrlKey || metaKey || shiftKey) return;
    event.preventDefault();
    const index = Math.max(0, Math.min(selectedIndex + step, lastIndex));
    pace(event, () => onSelectPosition(index));
  }

  function positionIndexAt(clientX: number): number | null {
    const bounds = surfaceRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width === 0) return null;
    return selectGraphPositionIndex(
      graph,
      (clientX - bounds.left) / bounds.width,
    );
  }

  return (
    <div className={styles.graph} data-evaluation-graph>
      <div className={styles.readout}>
        <span className={styles.readoutMove} data-graph-readout-move>
          {readoutPoint?.label ?? "—"}
        </span>
        <span
          className={styles.readoutValue}
          data-graph-readout-value
          data-graph-state={pointState(readoutPoint)}
        >
          {readoutPoint ? formatGraphPointValue(readoutPoint) : "—"}
        </span>
      </div>
      <div
        ref={surfaceRef}
        className={styles.surface}
        role="slider"
        tabIndex={0}
        aria-label={`Game evaluation graph. Values above zero favor White and below zero favor Black, bounded at ${graph.boundPawns.toFixed(2)} pawns. Left and right arrow keys move through the game.`}
        aria-valuemin={0}
        aria-valuemax={lastIndex}
        aria-valuenow={selectedPoint?.positionIndex ?? 0}
        aria-valuetext={selectedPoint ? describePoint(selectedPoint) : "—"}
        aria-orientation="horizontal"
        data-selected-position={selectedPoint?.positionIndex ?? 0}
        onClick={(event) => {
          const index = positionIndexAt(event.clientX);
          if (index !== null) onSelectPosition(index);
        }}
        onKeyDown={handleKeyDown}
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          setHoveredIndex(positionIndexAt(event.clientX));
        }}
        onPointerLeave={() => setHoveredIndex(null)}
        onPointerCancel={() => setHoveredIndex(null)}
      >
        <svg
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          {segments.map(
            ({ key, whiteArea }) =>
              whiteArea && (
                <path key={key} d={whiteArea} className={styles.white} />
              ),
          )}
          {gaps.map(({ key, width, x }) => (
            <rect
              key={key}
              x={x}
              y={0}
              width={width}
              height={VIEW_HEIGHT}
              className={styles.gap}
            />
          ))}
          <line
            x1={0}
            y1={VIEW_HEIGHT / 2}
            x2={VIEW_WIDTH}
            y2={VIEW_HEIGHT / 2}
            className={styles.zeroLine}
          />
          {segments.map(({ key, line }) => (
            <path key={key} d={line} className={styles.line} />
          ))}
        </svg>
        {segments.map(
          ({ single }) =>
            single && (
              <span
                key={single.positionIndex}
                className={styles.singlePoint}
                style={{
                  left: percent(across(single.positionIndex, lastIndex)),
                  top: percent(down(single.displayValue, graph.boundPawns)),
                }}
              />
            ),
        )}
        {hoveredPoint && hoveredPoint !== selectedPoint && (
          <span
            className={styles.hoverLine}
            style={{
              left: percent(across(hoveredPoint.positionIndex, lastIndex)),
            }}
          />
        )}
        <span
          className={styles.selectedLine}
          style={{ left: percent(selectedX) }}
        />
        {typeof selectedPoint?.displayValue === "number" && (
          <span
            className={styles.selectedPoint}
            style={{
              left: percent(selectedX),
              top: percent(down(selectedPoint.displayValue, graph.boundPawns)),
            }}
          />
        )}
      </div>
      {moments.length > 0 && (
        <>
          <div className={styles.marks} aria-hidden="true">
            {moments.map(({ decisive, move }) => (
              <span
                key={move.ply}
                data-decisive={decisive || undefined}
                style={{ left: percent(across(move.ply, lastIndex)) }}
              />
            ))}
          </div>
          <div className={styles.moments} role="group" aria-label="Key moments">
            <span aria-hidden="true">Key moments</span>
            {moments.map(({ label, move }) => (
              <button
                key={move.ply}
                type="button"
                aria-current={move.ply === selectedIndex || undefined}
                onClick={() => onSelectPosition(move.ply)}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      <p className={styles.caption}>
        White is better above the dashed line, Black below it. Values are in
        pawns, not win probability.
        {graph.unavailablePointCount > 0
          ? ` ${graph.unavailablePointCount} position${graph.unavailablePointCount === 1 ? "" : "s"} without engine evidence ${graph.unavailablePointCount === 1 ? "is" : "are"} left unplotted.`
          : ""}
      </p>
    </div>
  );
}

export const EvaluationGraphView = memo(EvaluationGraphViewComponent);
