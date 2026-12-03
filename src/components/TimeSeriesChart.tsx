import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChargingDataPoint, MetricKey, SeriesConfig } from '../types/charging';

export interface ChartEventMarker {
  timestampMs: number;
  label: string;
  color?: string;
}

interface TimeSeriesChartProps {
  title: string;
  subtitle?: string;
  data: ChargingDataPoint[];
  series: SeriesConfig[];
  height?: number;
  activeIndex: number | null;
  pinnedIndex: number | null;
  onHoverIndex: (index: number | null) => void;
  onTogglePin: (index: number) => void;
  onZoomRange?: (startIdx: number, endIdx: number) => void;
  isZoomed?: boolean;
  onResetZoom?: () => void;
  leftAxisLabel?: string;
  rightAxisLabel?: string;
  extraHeaderControl?: React.ReactNode;
  showExtendedTooltip?: boolean;
  costCurrency?: string;
  eventMarkers?: ChartEventMarker[];
}

interface AxisScale {
  min: number;
  max: number;
  ticks: number[];
}

function computeNiceScale(values: number[], tickCount = 5, forceZeroMin = false): AxisScale {
  if (values.length === 0) {
    return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] };
  }

  let minVal = Math.min(...values);
  let maxVal = Math.max(...values);

  if (forceZeroMin) {
    minVal = Math.min(0, minVal);
  }

  if (minVal === maxVal) {
    const pad = minVal === 0 ? 10 : Math.abs(minVal) * 0.15;
    minVal = forceZeroMin ? Math.max(0, minVal - pad) : minVal - pad;
    maxVal = maxVal + pad;
  } else {
    const span = maxVal - minVal;
    const pad = span * 0.08;
    minVal = forceZeroMin ? Math.max(0, minVal - pad) : minVal - pad;
    maxVal = maxVal + pad;
  }

  const rawStep = (maxVal - minVal) / (tickCount - 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
  const residual = rawStep / magnitude;
  let niceStep = magnitude;
  if (residual <= 1) niceStep = 1 * magnitude;
  else if (residual <= 2) niceStep = 2 * magnitude;
  else if (residual <= 2.5) niceStep = 2.5 * magnitude;
  else if (residual <= 5) niceStep = 5 * magnitude;
  else niceStep = 10 * magnitude;

  const niceMin = Math.floor(minVal / niceStep) * niceStep;
  const niceMax = Math.ceil(maxVal / niceStep) * niceStep;

  const ticks: number[] = [];
  const maxIterations = 12;
  for (let i = 0; i < maxIterations; i++) {
    const t = Number((niceMin + i * niceStep).toFixed(6));
    ticks.push(t);
    if (t >= niceMax - niceStep * 0.01) break;
  }

  return {
    min: ticks[0] ?? niceMin,
    max: ticks[ticks.length - 1] ?? niceMax,
    ticks,
  };
}

function formatTickValue(val: number): string {
  if (Math.abs(val) >= 1000) return val.toFixed(0);
  if (Number.isInteger(val)) return String(val);
  return Number(val.toFixed(2)).toString();
}

function formatMetricValue(val: number | null, decimals: number): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return val.toFixed(decimals);
}

export const TimeSeriesChart: React.FC<TimeSeriesChartProps> = ({
  title,
  subtitle,
  data,
  series,
  height = 340,
  activeIndex,
  pinnedIndex,
  onHoverIndex,
  onTogglePin,
  onZoomRange,
  isZoomed = false,
  onResetZoom,
  leftAxisLabel,
  rightAxisLabel,
  extraHeaderControl,
  showExtendedTooltip = false,
  costCurrency = '$',
  eventMarkers = [],
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gradientPrefix = useId().replace(/:/g, '');

  const [width, setWidth] = useState(820);
  const [hiddenKeys, setHiddenKeys] = useState<Set<MetricKey>>(new Set());
  const [isPointerInside, setIsPointerInside] = useState(false);
  const [dragStartLocalIdx, setDragStartLocalIdx] = useState<number | null>(null);
  const [dragCurrentLocalIdx, setDragCurrentLocalIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setWidth(Math.floor(entry.contentRect.width));
        }
      }
    });
    observer.observe(el);
    setWidth(Math.floor(el.getBoundingClientRect().width) || 820);
    return () => observer.disconnect();
  }, []);

  // Reset hidden series if series list changes completely (e.g. preset tab switch)
  const seriesSignature = series.map((s) => s.key).join('|');
  useEffect(() => {
    setHiddenKeys(new Set());
  }, [seriesSignature]);

  const visibleSeries = useMemo(
    () => series.filter((s) => !hiddenKeys.has(s.key)),
    [series, hiddenKeys]
  );

  const leftSeries = useMemo(
    () => visibleSeries.filter((s) => s.axis === 'left'),
    [visibleSeries]
  );
  const rightSeries = useMemo(
    () => visibleSeries.filter((s) => s.axis === 'right'),
    [visibleSeries]
  );

  const hasRightAxis = rightSeries.length > 0;

  const margin = useMemo(
    () => ({
      top: 18,
      right: hasRightAxis ? 58 : 22,
      bottom: 34,
      left: 56,
    }),
    [hasRightAxis]
  );

  const plotWidth = Math.max(120, width - margin.left - margin.right);
  const plotHeight = Math.max(120, height - margin.top - margin.bottom);

  const leftScale = useMemo(() => {
    const vals: number[] = [];
    for (const s of leftSeries) {
      for (const d of data) {
        const v = d[s.key];
        if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
      }
    }
    const forceZero =
      leftSeries.length > 0 &&
      leftSeries.every((s) => s.key === 'dispensedKwh' || s.key === 'chargingCost');
    return computeNiceScale(vals, 5, forceZero);
  }, [data, leftSeries]);

  const rightScale = useMemo(() => {
    const vals: number[] = [];
    for (const s of rightSeries) {
      for (const d of data) {
        const v = d[s.key];
        if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
      }
    }
    const forceZero =
      rightSeries.length > 0 &&
      rightSeries.every((s) => s.key === 'dispensedKwh' || s.key === 'chargingCost');
    return computeNiceScale(vals, 5, forceZero);
  }, [data, rightSeries]);

  const timeExtent = useMemo(() => {
    if (data.length === 0) return { min: 0, max: 1 };
    const first = data[0].timestampMs;
    const last = data[data.length - 1].timestampMs;
    if (first && last && last > first) {
      return { min: first, max: last };
    }
    return { min: 0, max: Math.max(1, data.length - 1) };
  }, [data]);

  const getX = (point: ChargingDataPoint, localIdx: number): number => {
    if (data.length <= 1) return margin.left + plotWidth / 2;
    const useTs = data[0].timestampMs > 0 && data[data.length - 1].timestampMs > data[0].timestampMs;
    const ratio = useTs
      ? (point.timestampMs - timeExtent.min) / (timeExtent.max - timeExtent.min)
      : localIdx / (data.length - 1);
    return margin.left + Math.max(0, Math.min(1, ratio)) * plotWidth;
  };

  const getY = (val: number, axis: 'left' | 'right'): number => {
    const scale = axis === 'left' ? leftScale : rightScale;
    const span = scale.max - scale.min || 1;
    const ratio = (val - scale.min) / span;
    return margin.top + plotHeight - Math.max(0, Math.min(1, ratio)) * plotHeight;
  };

  const xTicks = useMemo(() => {
    if (data.length === 0) return [];
    const maxLabels = Math.max(3, Math.min(8, Math.floor(plotWidth / 95)));
    if (data.length <= maxLabels) {
      return data.map((d, idx) => ({
        x: getX(d, idx),
        label: d.timeLabel,
      }));
    }
    const result: { x: number; label: string }[] = [];
    for (let i = 0; i < maxLabels; i++) {
      const idx = Math.round((i * (data.length - 1)) / (maxLabels - 1));
      const pt = data[idx];
      result.push({
        x: getX(pt, idx),
        label: pt.timeLabel,
      });
    }
    return result;
  }, [data, plotWidth, margin.left, timeExtent]);

  const findNearestLocalIndex = (clientX: number): number | null => {
    if (!svgRef.current || data.length === 0) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = clientX - rect.left;
    const clampedX = Math.max(margin.left, Math.min(margin.left + plotWidth, relX));

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < data.length; i++) {
      const px = getX(data[i], i);
      const dist = Math.abs(px - clampedX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    setIsPointerInside(true);
    const localIdx = findNearestLocalIndex(e.clientX);
    if (localIdx === null) return;
    if (dragStartLocalIdx !== null) {
      setDragCurrentLocalIdx(localIdx);
    }
    onHoverIndex(data[localIdx].index);
  };

  const handlePointerLeave = () => {
    setIsPointerInside(false);
    setDragStartLocalIdx(null);
    setDragCurrentLocalIdx(null);
    onHoverIndex(null);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const localIdx = findNearestLocalIndex(e.clientX);
    if (localIdx === null) return;
    setDragStartLocalIdx(localIdx);
    setDragCurrentLocalIdx(localIdx);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragStartLocalIdx === null) return;
    const endIdx = findNearestLocalIndex(e.clientX) ?? dragStartLocalIdx;
    const start = Math.min(dragStartLocalIdx, endIdx);
    const end = Math.max(dragStartLocalIdx, endIdx);

    if (end - start >= 3 && onZoomRange) {
      onZoomRange(data[start].index, data[end].index);
    } else if (Math.abs(end - start) <= 1) {
      onTogglePin(data[endIdx].index);
    }

    setDragStartLocalIdx(null);
    setDragCurrentLocalIdx(null);
  };

  const toggleSeriesVisibility = (key: MetricKey) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else if (series.length - next.size > 1) {
        next.add(key);
      }
      return next;
    });
  };

  const inspectedLocalIdx = useMemo(() => {
    const targetGlobalIdx = activeIndex ?? pinnedIndex;
    if (targetGlobalIdx === null) return null;
    const found = data.findIndex((d) => d.index === targetGlobalIdx);
    return found === -1 ? null : found;
  }, [activeIndex, pinnedIndex, data]);

  const inspectedPoint = inspectedLocalIdx !== null ? data[inspectedLocalIdx] : null;
  const inspectedX =
    inspectedPoint !== null && inspectedLocalIdx !== null
      ? getX(inspectedPoint, inspectedLocalIdx)
      : null;

  // Build SVG paths per series
  const seriesPaths = useMemo(() => {
    return visibleSeries.map((s) => {
      const coords: { x: number; y: number }[] = [];
      for (let i = 0; i < data.length; i++) {
        const val = data[i][s.key];
        if (typeof val === 'number' && Number.isFinite(val)) {
          coords.push({ x: getX(data[i], i), y: getY(val, s.axis) });
        }
      }
      if (coords.length === 0) {
        return { series: s, linePath: '', areaPath: '' };
      }
      const linePath = coords
        .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
        .join(' ');
      const baselineY = margin.top + plotHeight;
      const areaPath =
        s.areaFill && coords.length > 1
          ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${baselineY.toFixed(1)} L${coords[0].x.toFixed(1)},${baselineY.toFixed(1)} Z`
          : '';
      return { series: s, linePath, areaPath };
    });
  }, [visibleSeries, data, leftScale, rightScale, plotWidth, plotHeight, margin]);

  const showFloatingTooltip = inspectedPoint !== null && inspectedX !== null && (isPointerInside || pinnedIndex !== null);
  const tooltipOnLeft = inspectedX !== null && inspectedX > margin.left + plotWidth * 0.62;

  const dragSelectionRect = useMemo(() => {
    if (
      dragStartLocalIdx === null ||
      dragCurrentLocalIdx === null ||
      Math.abs(dragCurrentLocalIdx - dragStartLocalIdx) < 2
    ) {
      return null;
    }
    const x1 = getX(data[dragStartLocalIdx], dragStartLocalIdx);
    const x2 = getX(data[dragCurrentLocalIdx], dragCurrentLocalIdx);
    return {
      x: Math.min(x1, x2),
      width: Math.abs(x2 - x1),
    };
  }, [dragStartLocalIdx, dragCurrentLocalIdx, data]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-base font-semibold text-slate-900 tracking-tight">{title}</h2>
            {subtitle && (
              <span className="text-xs text-slate-500">{subtitle}</span>
            )}
          </div>
          {/* Interactive Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-2">
            {series.map((s) => {
              const hidden = hiddenKeys.has(s.key);
              const val = inspectedPoint ? inspectedPoint[s.key] : null;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => toggleSeriesVisibility(s.key)}
                  className={`inline-flex items-center gap-2 text-xs transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-1 py-0.5 -mx-1 ${
                    hidden ? 'opacity-40 line-through' : 'opacity-100 hover:bg-slate-50'
                  }`}
                  title="클릭하여 그래프 선 표시/숨김 전환"
                >
                  <span
                    className="inline-block w-3.5 h-0.5 shrink-0"
                    style={{
                      backgroundColor: s.dashed ? 'transparent' : s.color,
                      borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                    }}
                  />
                  <span className="font-medium text-slate-700">{s.label}</span>
                  {inspectedPoint && !hidden && (
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {s.key === 'chargingCost'
                        ? `${costCurrency}${formatMetricValue(val, s.decimals)}`
                        : `${formatMetricValue(val, s.decimals)} ${s.unit}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isZoomed && onResetZoom && (
            <button
              type="button"
              onClick={onResetZoom}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              줌 초기화
            </button>
          )}
          {extraHeaderControl}
        </div>
      </div>

      {/* Chart viewport */}
      <div ref={containerRef} className="relative w-full select-none">
        {data.length === 0 ? (
          <div
            style={{ height }}
            className="flex items-center justify-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg"
          >
            표시할 시계열 데이터가 없습니다.
          </div>
        ) : (
          <>
            <svg
              ref={svgRef}
              width={width}
              height={height}
              className="block w-full overflow-visible cursor-crosshair touch-none"
              onPointerMove={handlePointerMove}
              onPointerLeave={handlePointerLeave}
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              role="img"
              aria-label={`${title} 시간대별 그래프`}
            >
              <defs>
                {visibleSeries.map(
                  (s) =>
                    s.areaFill && (
                      <linearGradient
                        key={s.key}
                        id={`${gradientPrefix}-${s.key}`}
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor={s.color} stopOpacity="0.16" />
                        <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
                      </linearGradient>
                    )
                )}
              </defs>

              {/* Horizontal gridlines & Left Y-Axis ticks */}
              {leftScale.ticks.map((tick, idx) => {
                const y = getY(tick, 'left');
                return (
                  <g key={`left-${idx}`}>
                    <line
                      x1={margin.left}
                      x2={margin.left + plotWidth}
                      y1={y}
                      y2={y}
                      stroke={idx === 0 ? '#CBD5E1' : '#E2E8F0'}
                      strokeDasharray={idx === 0 ? undefined : '3 3'}
                      strokeWidth={1}
                    />
                    <text
                      x={margin.left - 10}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-500 text-[11px] font-mono tabular-nums"
                    >
                      {formatTickValue(tick)}
                    </text>
                  </g>
                );
              })}

              {/* Left Axis unit label */}
              {leftAxisLabel && (
                <text
                  x={margin.left - 10}
                  y={margin.top - 6}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {leftAxisLabel}
                </text>
              )}

              {/* Right Y-Axis ticks */}
              {hasRightAxis &&
                rightScale.ticks.map((tick, idx) => {
                  const y = getY(tick, 'right');
                  return (
                    <text
                      key={`right-${idx}`}
                      x={margin.left + plotWidth + 10}
                      y={y + 4}
                      textAnchor="start"
                      className="fill-slate-500 text-[11px] font-mono tabular-nums"
                    >
                      {formatTickValue(tick)}
                    </text>
                  );
                })}

              {hasRightAxis && rightAxisLabel && (
                <text
                  x={margin.left + plotWidth + 10}
                  y={margin.top - 6}
                  textAnchor="start"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {rightAxisLabel}
                </text>
              )}

              {/* X-Axis time labels */}
              {xTicks.map((t, idx) => (
                <g key={`xtick-${idx}`}>
                  <line
                    x1={t.x}
                    x2={t.x}
                    y1={margin.top + plotHeight}
                    y2={margin.top + plotHeight + 5}
                    stroke="#CBD5E1"
                    strokeWidth={1}
                  />
                  <text
                    x={t.x}
                    y={margin.top + plotHeight + 20}
                    textAnchor={
                      idx === 0 ? 'start' : idx === xTicks.length - 1 ? 'end' : 'middle'
                    }
                    className="fill-slate-500 text-[11px] font-mono tabular-nums"
                  >
                    {t.label}
                  </text>
                </g>
              ))}

              {/* Drag-to-zoom highlight box */}
              {dragSelectionRect && (
                <rect
                  x={dragSelectionRect.x}
                  y={margin.top}
                  width={dragSelectionRect.width}
                  height={plotHeight}
                  fill="rgba(37, 99, 235, 0.12)"
                  stroke="rgba(37, 99, 235, 0.45)"
                  strokeWidth={1}
                />
              )}

              {/* Area fills */}
              {seriesPaths.map(
                ({ series: s, areaPath }) =>
                  areaPath && (
                    <path
                      key={`area-${s.key}`}
                      d={areaPath}
                      fill={`url(#${gradientPrefix}-${s.key})`}
                    />
                  )
              )}

              {/* Data lines */}
              {seriesPaths.map(
                ({ series: s, linePath }) =>
                  linePath && (
                    <path
                      key={`line-${s.key}`}
                      d={linePath}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.dashed ? 1.75 : 2.25}
                      strokeDasharray={s.dashed ? '5 4' : undefined}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )
              )}

              {/* Event markers (e.g., FaultLog timestamp overlay) */}
              {eventMarkers.length > 0 &&
                data.length > 1 &&
                timeExtent.max > timeExtent.min &&
                eventMarkers.map((marker, idx) => {
                  if (
                    marker.timestampMs < timeExtent.min ||
                    marker.timestampMs > timeExtent.max
                  ) {
                    return null;
                  }
                  const ratio =
                    (marker.timestampMs - timeExtent.min) /
                    (timeExtent.max - timeExtent.min);
                  const mx = margin.left + ratio * plotWidth;
                  const strokeColor = marker.color ?? '#DC2626';
                  const alignEnd = ratio > 0.72;
                  return (
                    <g key={`evt-marker-${idx}`}>
                      <line
                        x1={mx}
                        x2={mx}
                        y1={margin.top}
                        y2={margin.top + plotHeight}
                        stroke={strokeColor}
                        strokeWidth={1.75}
                        strokeDasharray="4 2"
                      />
                      <text
                        x={alignEnd ? mx - 6 : mx + 6}
                        y={margin.top + 12}
                        textAnchor={alignEnd ? 'end' : 'start'}
                        fill={strokeColor}
                        className="text-[10px] font-mono font-semibold"
                      >
                        {marker.label}
                      </text>
                    </g>
                  );
                })}

              {/* Synchronized crosshair & active point markers */}
              {inspectedPoint && inspectedX !== null && (
                <g>
                  <line
                    x1={inspectedX}
                    x2={inspectedX}
                    y1={margin.top}
                    y2={margin.top + plotHeight}
                    stroke={pinnedIndex === inspectedPoint.index ? '#2563EB' : '#475569'}
                    strokeWidth={pinnedIndex === inspectedPoint.index ? 1.5 : 1}
                    strokeDasharray={pinnedIndex === inspectedPoint.index ? undefined : '4 3'}
                  />
                  {visibleSeries.map((s) => {
                    const val = inspectedPoint[s.key];
                    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
                    const cy = getY(val, s.axis);
                    return (
                      <g key={`dot-${s.key}`}>
                        <circle
                          cx={inspectedX}
                          cy={cy}
                          r={6.5}
                          fill={s.color}
                          fillOpacity={0.18}
                        />
                        <circle
                          cx={inspectedX}
                          cy={cy}
                          r={3.5}
                          fill="#FFFFFF"
                          stroke={s.color}
                          strokeWidth={2.25}
                        />
                      </g>
                    );
                  })}
                </g>
              )}
            </svg>

            {/* Floating Precision Telemetry HUD Tooltip */}
            {showFloatingTooltip && inspectedPoint && inspectedX !== null && (
              <div
                className="pointer-events-none absolute z-20 top-3 bg-slate-900/95 text-white rounded-lg border border-slate-700/80 shadow-lg px-3.5 py-2.5 min-w-[210px] max-w-[270px]"
                style={{
                  left: tooltipOnLeft
                    ? Math.max(margin.left + 8, inspectedX - 244)
                    : Math.min(width - 246, inspectedX + 14),
                  transition: 'left 60ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                <div className="flex items-center justify-between gap-3 pb-1.5 mb-1.5 border-b border-slate-700/80">
                  <span className="font-mono tabular-nums text-xs font-semibold text-white">
                    {inspectedPoint.timeLabel}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400">
                    {inspectedPoint.elapsedLabel}
                    {pinnedIndex === inspectedPoint.index ? ' · 고정됨' : ''}
                  </span>
                </div>

                <div className="space-y-1">
                  {visibleSeries.map((s) => {
                    const val = inspectedPoint[s.key];
                    return (
                      <div
                        key={`tip-${s.key}`}
                        className="flex items-center justify-between gap-4 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="text-slate-300 truncate">{s.shortLabel}</span>
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-white whitespace-nowrap">
                          {s.key === 'chargingCost'
                            ? `${costCurrency}${formatMetricValue(val, s.decimals)}`
                            : `${formatMetricValue(val, s.decimals)} ${s.unit}`}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {showExtendedTooltip && (
                  <div className="mt-2 pt-1.5 border-t border-slate-700/80 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                    <div className="text-slate-400">
                      전압{' '}
                      <span className="font-mono tabular-nums text-slate-200 ml-1">
                        {inspectedPoint.outputVoltageV ?? '—'}V
                      </span>
                    </div>
                    <div className="text-slate-400 text-right">
                      전류{' '}
                      <span className="font-mono tabular-nums text-slate-200 ml-1">
                        {inspectedPoint.outputCurrentA ?? '—'}A
                      </span>
                    </div>
                    <div className="text-slate-400">
                      충전량{' '}
                      <span className="font-mono tabular-nums text-slate-200 ml-1">
                        {inspectedPoint.dispensedKwh !== null
                          ? `${inspectedPoint.dispensedKwh.toFixed(2)}kWh`
                          : '—'}
                      </span>
                    </div>
                    <div className="text-slate-400 text-right">
                      온도 P{' '}
                      <span className="font-mono tabular-nums text-slate-200 ml-1">
                        {inspectedPoint.connectorTempPC !== null
                          ? `${inspectedPoint.connectorTempPC}℃`
                          : '—'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
