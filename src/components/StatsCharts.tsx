import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TrendBucket } from '../types/folder';

interface TrendBarChartProps {
  title: string;
  subtitle?: string;
  buckets: TrendBucket[];
  mode: 'charging' | 'faults';
  height?: number;
  headerAction?: React.ReactNode;
}

export const TrendBarChart: React.FC<TrendBarChartProps> = ({
  title,
  subtitle,
  buckets,
  mode,
  height = 250,
  headerAction,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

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
    setWidth(Math.floor(el.getBoundingClientRect().width) || 560);
    return () => observer.disconnect();
  }, []);

  const margin = {
    top: 18,
    right: mode === 'charging' ? 52 : 20,
    bottom: 34,
    left: 48,
  };
  const plotWidth = Math.max(120, width - margin.left - margin.right);
  const plotHeight = Math.max(100, height - margin.top - margin.bottom);

  const leftMax = useMemo(() => {
    if (buckets.length === 0) return 10;
    const raw =
      mode === 'charging'
        ? Math.max(...buckets.map((b) => b.chargingHours), 0.1)
        : Math.max(...buckets.map((b) => b.faultCount), 1);
    const padded = raw * 1.15;
    if (mode === 'faults') return Math.max(4, Math.ceil(padded));
    return Number(padded.toFixed(2));
  }, [buckets, mode]);

  const rightMax = useMemo(() => {
    if (mode !== 'charging' || buckets.length === 0) return 10;
    const raw = Math.max(...buckets.map((b) => b.dispensedKwh), 1);
    return Number((raw * 1.15).toFixed(1));
  }, [buckets, mode]);

  const leftTicks = useMemo(() => {
    const steps = 4;
    return Array.from({ length: steps + 1 }, (_, i) => (leftMax * i) / steps);
  }, [leftMax]);

  const rightTicks = useMemo(() => {
    const steps = 4;
    return Array.from({ length: steps + 1 }, (_, i) => (rightMax * i) / steps);
  }, [rightMax]);

  const slotWidth = buckets.length > 0 ? plotWidth / buckets.length : plotWidth;
  const barWidth = Math.max(8, Math.min(36, slotWidth * 0.56));

  const getBarCenterX = (idx: number) => margin.left + slotWidth * idx + slotWidth / 2;
  const getLeftY = (v: number) =>
    margin.top + plotHeight - Math.max(0, Math.min(1, v / (leftMax || 1))) * plotHeight;
  const getRightY = (v: number) =>
    margin.top + plotHeight - Math.max(0, Math.min(1, v / (rightMax || 1))) * plotHeight;

  const linePath = useMemo(() => {
    if (mode !== 'charging' || buckets.length === 0) return '';
    return buckets
      .map(
        (b, idx) =>
          `${idx === 0 ? 'M' : 'L'}${getBarCenterX(idx).toFixed(1)},${getRightY(b.dispensedKwh).toFixed(1)}`
      )
      .join(' ');
  }, [buckets, mode, slotWidth, plotHeight, rightMax]);

  const labelStep = Math.max(1, Math.ceil(buckets.length / Math.max(3, Math.floor(plotWidth / 76))));
  const hoveredBucket = hoveredIdx !== null ? buckets[hoveredIdx] ?? null : null;
  const hoveredX = hoveredIdx !== null ? getBarCenterX(hoveredIdx) : null;
  const tooltipOnLeft = hoveredX !== null && hoveredX > margin.left + plotWidth * 0.58;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 tracking-tight">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          <div className="flex items-center gap-4 mt-2 text-xs text-slate-600">
            {mode === 'charging' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
                  충전 시간 (시간)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-emerald-600 inline-block" />
                  충전량 (kWh)
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" />
                에러 발생 건수
              </span>
            )}
          </div>
        </div>
        {headerAction}
      </div>

      <div ref={containerRef} className="relative w-full select-none">
        {buckets.length === 0 ? (
          <div
            style={{ height }}
            className="flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg"
          >
            선택된 조건에 표시할 추이 데이터가 없습니다.
          </div>
        ) : (
          <>
            <svg
              width={width}
              height={height}
              className="block w-full overflow-visible"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* Gridlines + Left Y ticks */}
              {leftTicks.map((tick, i) => {
                const y = getLeftY(tick);
                return (
                  <g key={`lt-${i}`}>
                    <line
                      x1={margin.left}
                      x2={margin.left + plotWidth}
                      y1={y}
                      y2={y}
                      stroke={i === 0 ? '#CBD5E1' : '#E2E8F0'}
                      strokeDasharray={i === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={margin.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-500 text-[11px] font-mono tabular-nums"
                    >
                      {mode === 'faults' ? Math.round(tick) : Number(tick.toFixed(1))}
                    </text>
                  </g>
                );
              })}

              <text
                x={margin.left - 8}
                y={margin.top - 6}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {mode === 'charging' ? '시간' : '건'}
              </text>

              {/* Right Y ticks for charging kWh */}
              {mode === 'charging' &&
                rightTicks.map((tick, i) => {
                  const y = getRightY(tick);
                  return (
                    <text
                      key={`rt-${i}`}
                      x={margin.left + plotWidth + 8}
                      y={y + 4}
                      textAnchor="start"
                      className="fill-slate-500 text-[11px] font-mono tabular-nums"
                    >
                      {Number(tick.toFixed(1))}
                    </text>
                  );
                })}

              {mode === 'charging' && (
                <text
                  x={margin.left + plotWidth + 8}
                  y={margin.top - 6}
                  textAnchor="start"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  kWh
                </text>
              )}

              {/* Bars */}
              {buckets.map((b, idx) => {
                const cx = getBarCenterX(idx);
                const val = mode === 'charging' ? b.chargingHours : b.faultCount;
                const barTop = getLeftY(val);
                const barH = Math.max(val > 0 ? 2 : 0, margin.top + plotHeight - barTop);
                const isHovered = hoveredIdx === idx;
                return (
                  <g
                    key={b.key}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={margin.left + slotWidth * idx}
                      y={margin.top}
                      width={slotWidth}
                      height={plotHeight}
                      fill={isHovered ? 'rgba(148, 163, 184, 0.08)' : 'transparent'}
                    />
                    <rect
                      x={cx - barWidth / 2}
                      y={barTop}
                      width={barWidth}
                      height={barH}
                      rx={3}
                      fill={
                        mode === 'charging'
                          ? isHovered
                            ? '#1D4ED8'
                            : '#2563EB'
                          : isHovered
                            ? '#B91C1C'
                            : '#DC2626'
                      }
                      fillOpacity={isHovered ? 0.95 : 0.82}
                    />
                    {(idx % labelStep === 0 || idx === buckets.length - 1) && (
                      <text
                        x={cx}
                        y={margin.top + plotHeight + 20}
                        textAnchor="middle"
                        className="fill-slate-500 text-[11px] font-mono tabular-nums"
                      >
                        {b.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Overlay kWh line in charging mode */}
              {mode === 'charging' && buckets.length > 1 && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#059669"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
              )}

              {mode === 'charging' &&
                buckets.map((b, idx) => {
                  const cx = getBarCenterX(idx);
                  const cy = getRightY(b.dispensedKwh);
                  const isHovered = hoveredIdx === idx;
                  return (
                    <circle
                      key={`pt-${b.key}`}
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 4.5 : 3}
                      fill="#FFFFFF"
                      stroke="#059669"
                      strokeWidth={2}
                      className="pointer-events-none"
                    />
                  );
                })}
            </svg>

            {/* Hover Tooltip */}
            {hoveredBucket && hoveredX !== null && (
              <div
                className="pointer-events-none absolute z-20 top-2 bg-slate-900/95 text-white rounded-lg border border-slate-700/80 shadow-lg px-3.5 py-2.5 min-w-[180px]"
                style={{
                  left: tooltipOnLeft
                    ? Math.max(margin.left + 4, hoveredX - 196)
                    : Math.min(width - 196, hoveredX + 12),
                }}
              >
                <div className="font-mono tabular-nums text-xs font-semibold pb-1 mb-1 border-b border-slate-700/80">
                  {hoveredBucket.key}
                </div>
                {mode === 'charging' ? (
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-300">충전 횟수</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {hoveredBucket.sessionCount}회 (정상 {hoveredBucket.normalSessionCount})
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-300">충전 시간</span>
                      <span className="font-mono tabular-nums font-semibold text-blue-300">
                        {hoveredBucket.chargingHours.toFixed(2)} 시간
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-300">충전량</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-300">
                        {hoveredBucket.dispensedKwh.toFixed(2)} kWh
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-300">에러 건수</span>
                      <span className="font-mono tabular-nums font-semibold text-rose-300">
                        {hoveredBucket.faultCount}건
                      </span>
                    </div>
                    {hoveredBucket.topErrorCode && (
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-300">최다 코드</span>
                        <span className="font-mono tabular-nums text-slate-200">
                          [{hoveredBucket.topErrorCode}]
                        </span>
                      </div>
                    )}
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
