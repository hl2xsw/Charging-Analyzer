import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { ChargingDataPoint, LogEntry, LogEventType } from '../types/charging';

interface LogInspectorProps {
  chargingPoints: ChargingDataPoint[];
  allEntries: LogEntry[];
  pinnedIndex: number | null;
  hoveredIndex: number | null;
  onSelectPoint: (index: number) => void;
  onHoverPoint: (index: number | null) => void;
  onExportCsv: () => void;
  tempUnit: 'C' | 'F';
  costCurrency: string;
}

type ViewMode = 'table' | 'raw';
type EventFilter = 'ALL' | 'CHARGING' | 'LIFECYCLE' | 'OTHER';

export const LogInspector: React.FC<LogInspectorProps> = ({
  chargingPoints,
  allEntries,
  pinnedIndex,
  hoveredIndex,
  onSelectPoint,
  onHoverPoint,
  onExportCsv,
  tempUnit,
  costCurrency,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [eventFilter, setEventFilter] = useState<EventFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTablePoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chargingPoints;
    return chargingPoints.filter(
      (p) =>
        p.timestampRaw.toLowerCase().includes(q) ||
        p.rawLine.toLowerCase().includes(q) ||
        (p.soc !== null && String(p.soc).includes(q))
    );
  }, [chargingPoints, searchQuery]);

  const filteredRawEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (eventFilter === 'CHARGING' && entry.eventType !== 'CHARGING') return false;
      if (
        eventFilter === 'LIFECYCLE' &&
        entry.eventType !== 'START' &&
        entry.eventType !== 'FINISH'
      ) {
        return false;
      }
      if (
        eventFilter === 'OTHER' &&
        (entry.eventType === 'CHARGING' ||
          entry.eventType === 'START' ||
          entry.eventType === 'FINISH')
      ) {
        return false;
      }
      if (!q) return true;
      return (
        entry.rawLine.toLowerCase().includes(q) ||
        entry.eventTag.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q)
      );
    });
  }, [allEntries, eventFilter, searchQuery]);

  const eventLabelStyle = (type: LogEventType): string => {
    switch (type) {
      case 'START':
        return 'text-emerald-700 font-semibold';
      case 'FINISH':
        return 'text-blue-700 font-semibold';
      case 'CHARGING':
        return 'text-slate-700 font-medium';
      default:
        return 'text-slate-500';
    }
  };

  return (
    <section id="log-table" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Toolbar */}
      <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 tracking-tight">
            시간대별 상세 데이터 및 원본 로그
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            행을 클릭하면 상단 그래프의 해당 시점이 고정되어 세부 수치를 비교할 수 있습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented View Switch */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              측정 테이블 ({chargingPoints.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'raw'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              원본 로그 ({allEntries.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={chargingPoints.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV 내보내기</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="시각(예: 18:25) 또는 키워드 검색..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>

        {viewMode === 'raw' ? (
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['ALL', '전체'],
                ['CHARGING', 'CHARGING'],
                ['LIFECYCLE', 'START / FINISH'],
                ['OTHER', '기타'],
              ] as [EventFilter, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setEventFilter(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  eventFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            표시 중 {filteredTablePoints.length} / {chargingPoints.length}건
          </div>
        )}
      </div>

      {/* Content */}
      {viewMode === 'table' ? (
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr className="text-[11px] font-semibold text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">시각</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">경과</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">SoC (%)</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">출력 전력 (kW)</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">출력 / 목표 전압 (V)</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">출력 / 목표 전류 (A)</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">
                  커넥터 온도 P ({tempUnit === 'C' ? '℃' : '℉'})
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">충전량 (kWh)</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">요금 ({costCurrency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredTablePoints.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    검색 조건에 해당하는 측정 데이터가 없습니다.
                  </td>
                </tr>
              ) : (
                filteredTablePoints.map((pt) => {
                  const isPinned = pinnedIndex === pt.index;
                  const isHovered = hoveredIndex === pt.index;
                  const tempVal =
                    tempUnit === 'C' ? pt.connectorTempPC : pt.connectorTempPF;
                  return (
                    <tr
                      key={pt.index}
                      onClick={() => onSelectPoint(pt.index)}
                      onMouseEnter={() => onHoverPoint(pt.index)}
                      onMouseLeave={() => onHoverPoint(null)}
                      className={`cursor-pointer transition-colors ${
                        isPinned
                          ? 'bg-blue-50/90 text-slate-900'
                          : isHovered
                            ? 'bg-slate-50'
                            : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {pt.timeLabel}
                        {isPinned && (
                          <span className="ml-2 text-[11px] font-sans font-medium text-blue-600">
                            고정
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-500 whitespace-nowrap">
                        {pt.elapsedLabel}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-emerald-700 whitespace-nowrap">
                        {pt.soc !== null ? `${pt.soc}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-blue-700 whitespace-nowrap">
                        {pt.outputPowerKw !== null ? pt.outputPowerKw.toFixed(3) : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                        {pt.outputVoltageV ?? '—'}
                        <span className="text-slate-400"> / {pt.targetVoltageV ?? '—'}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                        {pt.outputCurrentA ?? '—'}
                        <span className="text-slate-400"> / {pt.targetCurrentA ?? '—'}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-amber-700 whitespace-nowrap">
                        {tempVal !== null ? tempVal.toFixed(tempUnit === 'F' ? 1 : 0) : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                        {pt.dispensedKwh !== null ? pt.dispensedKwh.toFixed(4) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                        {pt.chargingCost !== null
                          ? `${costCurrency}${pt.chargingCost.toFixed(2)}`
                          : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 font-mono text-xs">
          {filteredRawEntries.length === 0 ? (
            <div className="py-10 text-center font-sans text-slate-500">
              조건에 해당하는 원본 로그가 없습니다.
            </div>
          ) : (
            filteredRawEntries.map((entry) => {
              const isPinned =
                entry.chargingPointIndex !== null && pinnedIndex === entry.chargingPointIndex;
              return (
                <div
                  key={`${entry.lineNumber}-${entry.timestampRaw}`}
                  onClick={() => {
                    if (entry.chargingPointIndex !== null) {
                      onSelectPoint(entry.chargingPointIndex);
                    }
                  }}
                  className={`px-5 py-2.5 flex items-baseline gap-3 transition-colors ${
                    entry.chargingPointIndex !== null ? 'cursor-pointer hover:bg-slate-50' : ''
                  } ${isPinned ? 'bg-blue-50/80' : ''}`}
                >
                  <span className="w-8 shrink-0 text-right text-slate-400 tabular-nums select-none">
                    {entry.lineNumber}
                  </span>
                  <span className="shrink-0 text-slate-500 tabular-nums">
                    {entry.timeLabel}
                  </span>
                  <span className={`w-28 shrink-0 ${eventLabelStyle(entry.eventType)}`}>
                    {entry.eventTag}
                  </span>
                  <span className="text-slate-700 break-all leading-relaxed">
                    {entry.rawLine.replace(/^\[[^\]]+\]\[[^\]]+\]\s*/, '')}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
};
