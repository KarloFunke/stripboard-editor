"use client";

import { useState, useRef } from "react";
import { useProjectStore } from "@/store/useProjectStore";
import { Component } from "@/types";
import { resolveComponentDef } from "@/utils/resolveComponentDef";
import SymbolRenderer, { getSymbolBounds, getRotatedPinPositions } from "./SymbolRenderer";
import { getSymbolDef } from "@/data/symbolDefs";
import { confirmAction } from "@/lib/dialog";
import { defaultPackageId, suggestedPackage } from "@/components/stripboard/packageBodies";

interface Props {
  component: Component;
  isSelected: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onPinMouseDown?: (componentId: string, pinId: string, e: React.MouseEvent) => void;
  getSVGPoint?: (e: React.MouseEvent) => { x: number; y: number };
  readOnly?: boolean;
  part?: "all" | "symbol" | "labels";
}

export default function SchematicComponentBlock({
  component,
  isSelected,
  onMouseDown,
  onPinMouseDown,
  getSVGPoint,
  readOnly = false,
  part = "all",
}: Props) {
  const componentDefs = useProjectStore((s) => s.componentDefs);
  const netAssignments = useProjectStore((s) => s.netAssignments);
  const nets = useProjectStore((s) => s.nets);
  const updateLabel = useProjectStore((s) => s.updateLabel);
  const updateComponentValue = useProjectStore((s) => s.updateComponentValue);
  const transact = useProjectStore((s) => s.transact);
  const setComponentPackage = useProjectStore((s) => s.setComponentPackage);
  const updatePinName = useProjectStore((s) => s.updatePinName);
  const updateLabelOffset = useProjectStore((s) => s.updateLabelOffset);
  const updatePinLabelOffset = useProjectStore((s) => s.updatePinLabelOffset);
  const pushSnapshot = useProjectStore((s) => s.pushSnapshot);
  const wireDrawMode = useProjectStore((s) => s.schematicWireDrawMode);
  const labelsLocked = useProjectStore((s) => s.labelMovement === false);
  // A part or net picked in either editor: this part is it, is on it, or
  // steps back with the rest of the sheet. Read here rather than passed in,
  // so every place that draws a piece of the part agrees.
  const focus = useProjectStore((s) => {
    if (!s.showHighlights) return "none";
    if (s.highlightedPartId && s.components.some((c) => c.id === s.highlightedPartId)) {
      return s.highlightedPartId === component.id ? "picked" : "dim";
    }
    const net = s.highlightedNetId;
    if (net && s.nets.some((n) => n.id === net)) {
      return s.netAssignments.some((a) => a.componentId === component.id && a.netId === net) ? "none" : "dim";
    }
    return "none";
  });
  const highlighted = focus === "picked";
  const dimmed = focus === "dim";

  const [editingLabel, setEditingLabel] = useState(false);
  const [editLabelValue, setEditLabelValue] = useState("");
  const [editValueValue, setEditValueValue] = useState("");
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [editPinValue, setEditPinValue] = useState("");
  const [draggingLabel, setDraggingLabel] = useState(false);
  const [didDragLabel, setDidDragLabel] = useState(false);
  const suggesting = useRef(false);
  const pinLabelSnapshotPushed = useRef(false);
  const labelSnapshotPushed = useRef(false);
  const lockedLabelDown = useRef<{ x: number; y: number } | null>(null);

  const def = resolveComponentDef(component, componentDefs);
  if (!def) return null;
  const allowsValue = def.hasValue ?? false;
  const showSymbol = part !== "labels";
  const showLabels = part !== "symbol";

  const rotation = component.schematicRotation ?? 0;
  const mirrored = component.schematicMirrored ?? false;
  const symbolDef = getSymbolDef(def.symbol);
  const symbolLabelYOffset = symbolDef?.labelYOffset ?? 0;
  const bounds = getSymbolBounds(def.symbol, rotation, mirrored);

  // Label position: default above component, offset by user drag
  const defaultLabelX = (bounds.minX + bounds.maxX) / 2;
  const defaultLabelY = bounds.minY - 6 - symbolLabelYOffset;
  const labelOff = component.labelOffset ?? { x: 0, y: 0 };
  const labelX = defaultLabelX + labelOff.x;
  const labelY = defaultLabelY + labelOff.y;
  const hasCustomOffset = labelOff.x !== 0 || labelOff.y !== 0;

  // Build pin color map
  const pinColors: Record<string, string> = {};
  for (const a of netAssignments) {
    if (a.componentId === component.id) {
      const net = nets.find((n) => n.id === a.netId);
      if (net) pinColors[a.pinId] = net.color;
    }
  }

  const pinNames: Record<string, string> = {};
  for (const pin of def.pins) {
    pinNames[pin.id] = pin.name;
  }

  const handleLabelClick = (e: React.MouseEvent) => {
    if (readOnly || wireDrawMode || didDragLabel) {
      setDidDragLabel(false);
      lockedLabelDown.current = null;
      return;
    }

    if (labelsLocked && lockedLabelDown.current) {
      const dx = e.clientX - lockedLabelDown.current.x;
      const dy = e.clientY - lockedLabelDown.current.y;
      lockedLabelDown.current = null;
      if (Math.sqrt(dx * dx + dy * dy) > 3) return;
    }

    e.stopPropagation();
    // locked labels open on the release instead, see handleLockedLabelDown
    if (labelsLocked) return;
    openLabelEditor();
  };

  const openLabelEditor = () => {
    setEditLabelValue(component.label);
    setEditValueValue(component.value ?? "");
    setEditingLabel(true);
  };

  // A locked label passes its press on to the part, which selects it and
  // draws it last. That moves it in the page between press and release, and
  // the browser may then drop the click (often on flags), so the editor
  // opens on the release.
  const handleLockedLabelDown = (e: React.MouseEvent) => {
    const start = { x: e.clientX, y: e.clientY };
    lockedLabelDown.current = start;
    const up = (me: MouseEvent) => {
      window.removeEventListener("mouseup", up);
      if (readOnly || wireDrawMode || me.button !== 0) return;
      if (Math.hypot(me.clientX - start.x, me.clientY - start.y) > 3) return;
      openLabelEditor();
    };
    window.addEventListener("mouseup", up);
  };

  // A value like S8050 names a part whose legs may be ordered differently from
  // the package it is drawn as. Ask rather than switch: switching moves pins.
  const suggestLegOrder = async (value: string) => {
    if (!def || suggesting.current) return;
    const current = component.package ?? defaultPackageId(def, component.value);
    const option = suggestedPackage(def, value, current);
    if (!option) return;
    // Not inside the Enter keydown that committed the value: the dialog's
    // focused button would take that same Enter as a click and confirm itself.
    suggesting.current = true;
    await new Promise((resolve) => setTimeout(resolve, 150));
    const ok = await confirmAction(
      "Different leg order",
      `${value} is usually ${option.name}. Switch this part to it? Its legs change places in the board holes, so check any wires on it afterwards.`,
      "Switch",
    );
    suggesting.current = false;
    if (ok) setComponentPackage(component.id, option.id, "one");
  };

  const commitLabel = () => {
    const trimmedLabel = editLabelValue.trim();
    const trimmedValue = editValueValue.trim();
    const labelChanged = !!trimmedLabel && trimmedLabel !== component.label;
    const valueChanged = allowsValue && trimmedValue !== (component.value ?? "");
    if (labelChanged || valueChanged) {
      transact(() => {
        if (labelChanged) updateLabel(component.id, trimmedLabel);
        if (valueChanged) updateComponentValue(component.id, trimmedValue);
      });
    }
    if (valueChanged) void suggestLegOrder(trimmedValue);
    setEditingLabel(false);
  };

  const handleLabelDragStart = (e: React.MouseEvent) => {
    if (readOnly || wireDrawMode || editingLabel) return;
    e.stopPropagation();
    e.preventDefault();
    // Defer the snapshot until the label actually moves — a click on the
    // label (e.g. to rename) must not push a no-op entry / wipe redo.
    labelSnapshotPushed.current = false;
    setDraggingLabel(true);
    setDidDragLabel(false);

    const handleMove = (me: MouseEvent) => {
      setDidDragLabel(true);
      if (!getSVGPoint) return;
      const svgPt = getSVGPoint(me as unknown as React.MouseEvent);
      const newOffX = svgPt.x - component.schematicPos.x - defaultLabelX;
      const newOffY = svgPt.y - component.schematicPos.y - defaultLabelY;
      if (!labelSnapshotPushed.current) {
        pushSnapshot();
        labelSnapshotPushed.current = true;
      }
      updateLabelOffset(component.id, { x: newOffX, y: newOffY });
    };

    const handleUp = () => {
      setDraggingLabel(false);
      labelSnapshotPushed.current = false;
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  };

  const handlePinLabelClick = (pinId: string, e: React.MouseEvent) => {
    if (readOnly || wireDrawMode) return;
    e.stopPropagation();
    setEditPinValue(pinNames[pinId] ?? pinId);
    setEditingPinId(pinId);
  };

  const commitPinName = () => {
    if (editingPinId) {
      const trimmed = editPinValue.trim();
      if (trimmed && trimmed !== pinNames[editingPinId]) {
        updatePinName(component.id, editingPinId, trimmed);
      }
      setEditingPinId(null);
    }
  };

  const handlePinMouseDown = (pinId: string, e: React.MouseEvent) => {
    onPinMouseDown?.(component.id, pinId, e);
  };

  return (
    <g
      transform={`translate(${component.schematicPos.x}, ${component.schematicPos.y})`}
      style={{ cursor: "grab", opacity: (component.boardExcluded ? 0.45 : 1) * (dimmed ? 0.5 : 1) }}
      onMouseDown={onMouseDown}
    >
      {showSymbol && (
        <SymbolRenderer
          symbolId={def.symbol}
          rotation={rotation}
          mirrored={mirrored}
          selected={isSelected}
          highlighted={highlighted}
          pinColors={pinColors}
          onPinMouseDown={handlePinMouseDown}
          pinNames={pinNames}
          pinLabelOffsets={component.pinLabelOffsets ?? {}}
          labelsLocked={labelsLocked}
          showPinLabels={false}
        />
      )}

      {showLabels && (
        <>
          {/* Leader line from component center to label (when label is offset) */}
          {hasCustomOffset && !editingLabel && (
            <line
              x1={0} y1={0}
              x2={labelX} y2={labelY}
              stroke="var(--hole-stroke)"
              strokeWidth={0.8}
              strokeDasharray="2 2"
              pointerEvents="none"
            />
          )}

          {/* Label */}
          {!editingLabel && (
            <text
              x={labelX}
              y={labelY}
              textAnchor="middle"
              fontSize={12}
              fontWeight={600}
              fill="var(--component-text)"
              stroke="var(--schematic-bg)"
              strokeWidth={3}
              strokeLinejoin="round"
              style={{ cursor: "grab", userSelect: "none", paintOrder: "stroke" }}
              onClick={handleLabelClick}
              onMouseDown={labelsLocked ? handleLockedLabelDown : handleLabelDragStart}
            >
              <tspan x={labelX}>{component.label}</tspan>
              {allowsValue && component.value && (
                <tspan x={labelX} dy="1.2em" fontWeight={400} fillOpacity={0.7}>
                  {component.value}
                </tspan>
              )}
              {component.offBoard && !component.boardExcluded && (
                <tspan x={labelX} dy="1.2em" fontSize={9} fontWeight={400} fontStyle="italic" fillOpacity={0.7}>
                  off board
                </tspan>
              )}
            </text>
          )}

          {/* Pin names are painted separately from the symbol, so they sit
              above every body and wire like the other labels. */}
          <SymbolRenderer
            symbolId={def.symbol}
            rotation={rotation}
            mirrored={mirrored}
            selected={isSelected}
            onPinLabelClick={readOnly || editingPinId ? undefined : handlePinLabelClick}
            pinNames={pinNames}
            pinLabelOffsets={component.pinLabelOffsets ?? {}}
            onPinLabelDrag={readOnly ? undefined : (pinId, offset) => {
              if (!pinLabelSnapshotPushed.current) {
                pushSnapshot();
                pinLabelSnapshotPushed.current = true;
              }
              updatePinLabelOffset(component.id, pinId, offset);
            }}
            onPinLabelDragEnd={readOnly ? undefined : () => { pinLabelSnapshotPushed.current = false; }}
            labelsLocked={labelsLocked}
            labelsOnly
            showPinLabels={!editingPinId}
          />

          {/* Editing overlays render after the labels so they stay on top. */}
          {editingLabel && (
            <foreignObject
              x={labelX - 55}
              y={labelY - 16}
              width={110}
              height={46}
            >
              <div
                className="flex flex-col gap-0.5"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commitLabel();
                }}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <input
                  autoFocus
                  value={editLabelValue}
                  onChange={(e) => setEditLabelValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitLabel();
                    if (e.key === "Escape") setEditingLabel(false);
                  }}
                  placeholder="Ref"
                  className="w-full bg-white dark:bg-neutral-800 border border-[#113768] dark:border-[#5b9bd5] rounded px-1 text-xs text-center text-neutral-900 dark:text-neutral-100 outline-none"
                />
                {allowsValue && (
                  <input
                    value={editValueValue}
                    onChange={(e) => setEditValueValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitLabel();
                      if (e.key === "Escape") setEditingLabel(false);
                    }}
                    placeholder="Value"
                    className="w-full bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded px-1 text-[10px] text-center text-neutral-700 dark:text-neutral-300 outline-none"
                  />
                )}
              </div>
            </foreignObject>
          )}

          {/* Inline pin name editing overlay */}
          {editingPinId && (() => {
            const pinPositions = getRotatedPinPositions(def.symbol, rotation, mirrored);
            const pinPos = pinPositions.find((p) => p.pinId === editingPinId);
            if (!pinPos) return null;
            return (
              <foreignObject
                x={pinPos.x - 30}
                y={pinPos.y - 10}
                width={60}
                height={20}
              >
                <input
                  autoFocus
                  value={editPinValue}
                  onChange={(e) => setEditPinValue(e.target.value)}
                  onBlur={commitPinName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitPinName();
                    if (e.key === "Escape") setEditingPinId(null);
                  }}
                  className="w-full bg-white dark:bg-neutral-800 border border-[#113768] dark:border-[#5b9bd5] rounded px-1 text-[9px] text-center text-neutral-900 dark:text-neutral-100 outline-none"
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                />
              </foreignObject>
            );
          })()}
        </>
      )}
    </g>
  );
}
