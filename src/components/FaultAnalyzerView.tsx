import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  FolderPlus,
  FolderUp,
  Search,
} from 'lucide-react';
import { ParsedLogResult, SeriesConfig } from '../types/charging';
import {
  ChargingLogFileRef,
  FaultEvent,
  FolderDataset,
  FolderUploadProgress,
} from '../types/folder';
import { loadChargingFileDetail } from '../utils/folderParser';
import { exportFaultsToCsv } from '../utils/statisticsEngine';
import { ChartEventMarker, TimeSeriesChart } from './TimeSeriesChart';

export interface FaultFilterPreset {
  chargerId?: string;
  connectorId?: string;
  errorCode?: string;
  year?: string;
  month?: string;
}

interface FaultAnalyzerViewProps {
  dataset: FolderDataset | null;
  uploadProgress: FolderUploadProgress | null;
  onTriggerFolderUpload: (mode: 'replace' | 'append') => void;
  onOpenInChargingTab: (
    parsed: ParsedLogResult,
    label: string,
    fileRef: ChargingLogFileRef
  ) => void;
  tempUnit: 'C' | 'F';
  initialFilter?: FaultFilterPreset | null;
  onConsumeInitialFilter?: () => void;
}

type SplitChartPreset = 'power_soc' | 'voltage_current' | 'temperature' | 'energy_cost';

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

export const FaultAnalyzerView: React.FC<FaultAnalyzerViewProps> = ({
  dataset,
  uploadProgress,
  onTriggerFolderUpload,
  onOpenInChargingTab,
  tempUnit,
  initialFilter,
  onConsumeInitialFilter,
}) => {
  const [chargerFilter, setChargerFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [connectorFilter, setConnectorFilter] = useState<string>('ALL');
  const [errorCodeFilter, setErrorCodeFilter] = useState<string>('ALL');
  const [includeNoError, setIncludeNoError] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [selectedFaultId, setSelectedFaultId] = useState<string | null>(null);
  const [overrideFileId, setOverrideFileId] = useState<string | null>(null);
  const [loadedCharging, setLoadedCharging] = useState<{
    fileRef: ChargingLogFileRef;
    parsed: ParsedLogResult;
  } | null>(null);
  const [loadingCharging, setLoadingCharging] = useState<boolean>(false);
  const [selectedSessionIdx, setSelectedSessionIdx] = useState<number>(0);

  // Split-panel chart interactive state
  const [splitPreset, setSplitPreset] = useState<SplitChartPreset>('power_soc');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(null);

  // Apply external drilldown filter from Statistics tab
  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter.chargerId) setChargerFilter(initialFilter.chargerId);
    if (initialFilter.connectorId) setConnectorFilter(initialFilter.connectorId);
    if (initialFilter.errorCode) setErrorCodeFilter(initialFilter.errorCode);
    if (initialFilter.year) setYearFilter(initialFilter.year);
    if (initialFilter.month) setMonthFilter(initialFilter.month);
    onConsumeInitialFilter?.();
  }, [initialFilter, onConsumeInitialFilter]);

  // Reset filters if dataset changes completely
  useEffect(() => {
    if (!dataset) return;
    if (chargerFilter !== 'ALL' && !dataset.chargerIds.includes(chargerFilter)) {
      setChargerFilter('ALL');
    }
    if (yearFilter !== 'ALL' && !dataset.years.includes(yearFilter)) {
      setYearFilter('ALL');
    }
  }, [dataset, chargerFilter, yearFilter]);

  // Index of charging dates per charger+channel for fast lookup
  const chargingDateSet = useMemo(() => {
    const set = new Set<string>();
    if (!dataset) return set;
    for (const f of dataset.chargingFiles) {
      if (f.dateKey) {
        set.add(`${f.chargerId}::${f.channel}::${f.dateKey}`);
      }
    }
    return set;
  }, [dataset]);

  const availableErrorCodes = useMemo(() => {
    if (!dataset) return [];
    const map = new Map<string, { code: string; msg: string; count: number }>();
    for (const e of dataset.faultEvents) {
      if (!e.isError) continue;
      const existing = map.get(e.errorCode);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(e.errorCode, { code: e.errorCode, msg: e.errorMessage, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [dataset]);

  const filteredFaults = useMemo(() => {
    if (!dataset) return [];
    const q = searchQuery.trim().toLowerCase();
    return dataset.faultEvents
      .filter((e) => {
        if (!includeNoError && !e.isError) return false;
        if (chargerFilter !== 'ALL' && e.chargerId !== chargerFilter) return false;
        if (yearFilter !== 'ALL' && e.year !== yearFilter) return false;
        if (monthFilter !== 'ALL' && e.month !== monthFilter) return false;
        if (connectorFilter !== 'ALL' && String(e.connectorId) !== connectorFilter) return false;
        if (errorCodeFilter !== 'ALL' && e.errorCode !== errorCodeFilter) return false;
        if (!q) return true;
        return (
          e.errorCode.toLowerCase().includes(q) ||
          e.errorMessage.toLowerCase().includes(q) ||
          e.timestampRaw.toLowerCase().includes(q) ||
          e.chargerId.toLowerCase().includes(q) ||
          e.uiSeq.toLowerCase().includes(q) ||
          e.curStat.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.timestampMs - a.timestampMs);
  }, [
    dataset,
    includeNoError,
    chargerFilter,
    yearFilter,
    monthFilter,
    connectorFilter,
    errorCodeFilter,
    searchQuery,
  ]);

  // Auto-select first fault when filter changes and current selection disappears
  useEffect(() => {
    if (filteredFaults.length === 0) {
      setSelectedFaultId(null);
      return;
    }
    if (!selectedFaultId || !filteredFaults.some((f) => f.id === selectedFaultId)) {
      setSelectedFaultId(filteredFaults[0].id);
      setOverrideFileId(null);
    }
  }, [filteredFaults, selectedFaultId]);

  const selectedFault: FaultEvent | null = useMemo(
    () => filteredFaults.find((f) => f.id === selectedFaultId) ?? null,
    [filteredFaults, selectedFaultId]
  );

  // Find matching same-day ChargingLOG file + nearest prev/next files on same charger & channel
  const linkedFiles = useMemo(() => {
    if (!dataset || !selectedFault) {
      return {
        exactFiles: [] as ChargingLogFileRef[],
        prevFile: null as ChargingLogFileRef | null,
        nextFile: null as ChargingLogFileRef | null,
      };
    }

    const sameChannelFiles = dataset.chargingFiles
      .filter(
        (f) =>
          f.chargerId === selectedFault.chargerId &&
          f.channel === selectedFault.channel
      )
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

    const exactFiles = sameChannelFiles.filter(
      (f) => f.dateKey === selectedFault.dateKey
    );

    let prevFile: ChargingLogFileRef | null = null;
    let nextFile: ChargingLogFileRef | null = null;
    for (const f of sameChannelFiles) {
      if (f.dateKey < selectedFault.dateKey) {
        prevFile = f;
      } else if (f.dateKey > selectedFault.dateKey && !nextFile) {
        nextFile = f;
      }
    }

    return { exactFiles, prevFile, nextFile };
  }, [dataset, selectedFault]);

  const activeTargetFileRef: ChargingLogFileRef | null = useMemo(() => {
    if (!dataset) return null;
    if (overrideFileId) {
      const found = dataset.chargingFiles.find((f) => f.id === overrideFileId);
      if (found) return found;
    }
    return linkedFiles.exactFiles[0] ?? null;
  }, [dataset, overrideFileId, linkedFiles]);

  // Load ChargingLOG detail whenever activeTargetFileRef changes
  useEffect(() => {
    let cancelled = false;
    if (!activeTargetFileRef) {
      setLoadedCharging(null);
      setLoadingCharging(false);
      return;
    }

    setLoadingCharging(true);
    setHoveredIdx(null);
    setPinnedIdx(null);
    setZoomRange(null);

    loadChargingFileDetail(activeTargetFileRef)
      .then((parsed) => {
        if (cancelled) return;
        setLoadedCharging({ fileRef: activeTargetFileRef, parsed });

        // Pick session closest to selectedFault timestamp
        if (parsed.sessions.length > 0 && selectedFault) {
          let bestIdx = parsed.sessions[0].sessionIndex;
          let bestDist = Infinity;
          for (const s of parsed.sessions) {
            const sMs = s.startTimeRaw
              ? Date.parse(s.startTimeRaw.replace(' ', 'T'))
              : 0;
            const dist = Math.abs(sMs - selectedFault.timestampMs);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = s.sessionIndex;
            }
          }
          setSelectedSessionIdx(bestIdx);
        } else {
          setSelectedSessionIdx(parsed.sessions[0]?.sessionIndex ?? 0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCharging(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTargetFileRef, selectedFault]);

  const activeSession = useMemo(() => {
    if (!loadedCharging || loadedCharging.parsed.sessions.length === 0) return null;
    return (
      loadedCharging.parsed.sessions.find(
        (s) => s.sessionIndex === selectedSessionIdx
      ) ?? loadedCharging.parsed.sessions[0]
    );
  }, [loadedCharging, selectedSessionIdx]);

  const activePoints = useMemo(() => {
    if (!loadedCharging) return [];
    const pts = activeSession
      ? loadedCharging.parsed.chargingPoints.filter(
          (p) => p.sessionIndex === activeSession.sessionIndex
        )
      : loadedCharging.parsed.chargingPoints;
    if (!zoomRange) return pts;
    const sliced = pts.filter((p) => p.index >= zoomRange[0] && p.index <= zoomRange[1]);
    return sliced.length >= 2 ? sliced : pts;
  }, [loadedCharging, activeSession, zoomRange]);

  const costCurrency = activeSession?.costCurrency ?? '$';

  const splitChartConfig = useMemo<{
    title: string;
    leftLabel: string;
    rightLabel?: string;
    series: SeriesConfig[];
  }>(() => {
    switch (splitPreset) {
      case 'power_soc':
        return {
          title: '출력 전력 · 충전 상태 (SoC)',
          leftLabel: 'kW',
          rightLabel: '%',
          series: [
            {
              key: 'outputPowerKw',
              label: '출력 전력',
              shortLabel: 'Power',
              unit: 'kW',
              color: '#2563EB',
              axis: 'left',
              areaFill: true,
              decimals: 3,
            },
            {
              key: 'soc',
              label: 'SoC',
              shortLabel: 'SoC',
              unit: '%',
              color: '#059669',
              axis: 'right',
              decimals: 0,
            },
          ],
        };
      case 'voltage_current':
        return {
          title: '전압 · 전류 프로파일',
          leftLabel: 'V',
          rightLabel: 'A',
          series: [
            {
              key: 'outputVoltageV',
              label: '출력 전압',
              shortLabel: 'Out V',
              unit: 'V',
              color: '#2563EB',
              axis: 'left',
              decimals: 0,
            },
            {
              key: 'targetVoltageV',
              label: '목표 전압',
              shortLabel: 'Tgt V',
              unit: 'V',
              color: '#93C5FD',
              axis: 'left',
              dashed: true,
              decimals: 0,
            },
            {
              key: 'outputCurrentA',
              label: '출력 전류',
              shortLabel: 'Out A',
              unit: 'A',
              color: '#D97706',
              axis: 'right',
              decimals: 0,
            },
            {
              key: 'targetCurrentA',
              label: '목표 전류',
              shortLabel: 'Tgt A',
              unit: 'A',
              color: '#FCD34D',
              axis: 'right',
              dashed: true,
              decimals: 0,
            },
          ],
        };
      case 'temperature': {
        const unit = tempUnit === 'C' ? '℃' : '℉';
        const decimals = tempUnit === 'F' ? 1 : 0;
        return {
          title: '커넥터 · 내부 온도',
          leftLabel: unit,
          series: [
            {
              key: tempUnit === 'C' ? 'connectorTempPC' : 'connectorTempPF',
              label: '커넥터 P',
              shortLabel: 'Temp P',
              unit,
              color: '#DC2626',
              axis: 'left',
              areaFill: true,
              decimals,
            },
            {
              key: tempUnit === 'C' ? 'connectorTempNC' : 'connectorTempNF',
              label: '커넥터 N',
              shortLabel: 'Temp N',
              unit,
              color: '#0891B2',
              axis: 'left',
              decimals,
            },
            {
              key: tempUnit === 'C' ? 'indoorTempNC' : 'indoorTempNF',
              label: '내부 N',
              shortLabel: 'Indoor',
              unit,
              color: '#64748B',
              axis: 'left',
              dashed: true,
              decimals,
            },
          ],
        };
      }
      case 'energy_cost':
        return {
          title: '충전량 · 요금',
          leftLabel: 'kWh',
          rightLabel: costCurrency,
          series: [
            {
              key: 'dispensedKwh',
              label: '충전량',
              shortLabel: 'Dispensed',
              unit: 'kWh',
              color: '#0891B2',
              axis: 'left',
              areaFill: true,
              decimals: 3,
            },
            {
              key: 'chargingCost',
              label: '요금',
              shortLabel: 'Cost',
              unit: costCurrency,
              color: '#0F172A',
              axis: 'right',
              decimals: 2,
            },
          ],
        };
    }
  }, [splitPreset, tempUnit, costCurrency]);

  const faultMarkers = useMemo<ChartEventMarker[]>(() => {
    if (!selectedFault || !loadedCharging) return [];
    // Include selected fault + any same-day/channel errors falling within the chart window
    const sameDayFaults = (dataset?.faultEvents ?? []).filter(
      (f) =>
        f.isError &&
        f.chargerId === selectedFault.chargerId &&
        f.channel === selectedFault.channel &&
        f.dateKey === loadedCharging.fileRef.dateKey
    );
    const list = sameDayFaults.length > 0 ? sameDayFaults : [selectedFault];
    return list.slice(0, 8).map((f) => ({
      timestampMs: f.timestampMs,
      label: `Fault [${f.errorCode}] ${f.timeLabel}`,
      color: '#DC2626',
    }));
  }, [selectedFault, loadedCharging, dataset]);

  const errorCountOnly = useMemo(
    () => (dataset ? dataset.faultEvents.filter((e) => e.isError).length : 0),
    [dataset]
  );

  return (
    <div className="space-y-6">
      {/* Header & Folder Upload Controls */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            폴트 이력 분석 및 충전 로그 연동
          </h1>
          {dataset ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-800">
                {dataset.sourceLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>충전기 {dataset.chargerIds.length}대</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                FaultLog {dataset.faultFileCount}개
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                ChargingLOG {dataset.chargingFileCount}개
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-rose-700 font-medium">
                에러 {errorCountOnly}건
              </span>
              {dataset.isSample && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-blue-700 font-medium">
                    샘플 미리보기 (전체 폴더를 업로드하면 실제 이력이 반영됩니다)
                  </span>
                </>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              FaultLog와 ChargingLOG가 포함된 충전기 폴더(또는 다중 충전기 상위 폴더)를 업로드하세요.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onTriggerFolderUpload('replace')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderUp className="w-3.5 h-3.5" />
            <span>로그 폴더 업로드</span>
          </button>

          {dataset && !dataset.isSample && (
            <button
              type="button"
              onClick={() => onTriggerFolderUpload('append')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>충전기 폴더 추가</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              exportFaultsToCsv(filteredFaults, dataset?.sourceLabel ?? 'faults')
            }
            disabled={filteredFaults.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV 내보내기</span>
          </button>
        </div>
      </section>

      {/* Progress Bar during large folder parsing */}
      {uploadProgress && uploadProgress.phase !== 'done' && (
        <div className="bg-white border border-blue-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800">
              {uploadProgress.phase === 'scanning'
                ? '폴더 구조 스캔 중...'
                : uploadProgress.phase === 'parsing_faults'
                  ? 'FaultLog 분석 중...'
                  : 'ChargingLOG 인덱싱 중...'}
            </span>
            <span className="font-mono tabular-nums text-slate-500">
              {uploadProgress.processed} / {uploadProgress.total}
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-150"
              style={{
                width: `${Math.min(100, Math.round((uploadProgress.processed / Math.max(1, uploadProgress.total)) * 100))}%`,
              }}
            />
          </div>
          <div className="text-[11px] font-mono text-slate-400 truncate">
            {uploadProgress.currentFile}
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Charger selector */}
          <select
            value={chargerFilter}
            onChange={(e) => setChargerFilter(e.target.value)}
            aria-label="충전기 선택"
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="ALL">전체 충전기 ({dataset?.chargerIds.length ?? 0})</option>
            {(dataset?.chargerIds ?? []).map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>

          {/* Year selector */}
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            aria-label="연도 선택"
            className="px-3 py-1.5 text-xs font-mono font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="ALL">전체 연도</option>
            {(dataset?.years ?? []).map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
          </select>

          {/* Error code selector */}
          <select
            value={errorCodeFilter}
            onChange={(e) => setErrorCodeFilter(e.target.value)}
            aria-label="에러 코드 선택"
            className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-800 max-w-[240px] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="ALL">전체 에러 코드 ({availableErrorCodes.length})</option>
            {availableErrorCodes.map((ec) => (
              <option key={ec.code} value={ec.code}>
                [{ec.code}] {ec.msg.slice(0, 28)} ({ec.count})
              </option>
            ))}
          </select>

          {/* Connector segmented filter */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['ALL', '전체 커넥터'],
                ['1', '#1 (ch0)'],
                ['2', '#2 (ch1)'],
              ] as [string, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setConnectorFilter(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  connectorFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search input */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="에러 코드, 내용, 시각, UISeq 검색..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          {/* Include NoError toggle */}
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={includeNoError}
              onChange={(e) => setIncludeNoError(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>NoError 복구 포함</span>
          </label>
        </div>

        {/* Month 01~12 Filter Strip */}
        <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-100">
          <span className="text-[11px] font-medium text-slate-400 mr-2">월별 필터</span>
          <button
            type="button"
            onClick={() => setMonthFilter('ALL')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              monthFilter === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            전체
          </button>
          {MONTHS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMonthFilter(m)}
              className={`px-2 py-1 text-xs font-mono tabular-nums rounded-md transition-colors cursor-pointer ${
                monthFilter === m
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {m}월
            </button>
          ))}
        </div>
      </section>

      {/* Main Split View: Left Fault List (5 cols) + Right Linked ChargingLOG Chart (7 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Fault Event List */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              발생 내역 리스트
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredFaults.length}건
            </span>
          </div>

          {filteredFaults.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                조건에 해당하는 폴트 내역이 없습니다.
              </p>
              <p className="text-xs text-slate-500">
                필터를 초기화하거나 FaultLog 폴더가 포함된 로그 폴더를 업로드해 주세요.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filteredFaults.map((fault) => {
                const isSelected = fault.id === selectedFaultId;
                const hasSameDayCharging = chargingDateSet.has(
                  `${fault.chargerId}::${fault.channel}::${fault.dateKey}`
                );
                return (
                  <button
                    key={fault.id}
                    type="button"
                    onClick={() => {
                      setSelectedFaultId(fault.id);
                      setOverrideFileId(null);
                    }}
                    className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                      isSelected ? 'bg-blue-50/85' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                        {fault.dateKey} {fault.timeLabel}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {fault.chargerId} · #{fault.connectorId} ({fault.channel})
                      </span>
                    </div>

                    <div className="mt-1 flex items-baseline gap-2">
                      <span
                        className={`font-mono text-xs font-semibold shrink-0 ${
                          fault.isError ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {fault.isError ? `[${fault.errorCode}]` : 'NoError'}
                      </span>
                      <span className="text-xs font-medium text-slate-800 truncate">
                        {fault.errorMessage}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-mono">
                        {fault.uiSeq} · {fault.preStat} →{' '}
                        <span
                          className={
                            fault.curStat.toLowerCase() === 'faulted'
                              ? 'text-rose-700 font-semibold'
                              : 'text-emerald-700 font-medium'
                          }
                        >
                          {fault.curStat}
                        </span>
                      </span>
                      <span
                        className={
                          hasSameDayCharging
                            ? 'text-blue-700 font-medium'
                            : 'text-slate-400'
                        }
                      >
                        {hasSameDayCharging ? '당일 충전로그 연결' : '당일 충전없음'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Linked ChargingLOG Split Panel */}
        <section className="xl:col-span-7 space-y-4">
          {!selectedFault ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-12 text-center text-sm text-slate-500">
              좌측 폴트 리스트에서 항목을 선택하면 해당 커넥터(ch0/ch1)의 충전 데이터가 표시됩니다.
            </div>
          ) : (
            <>
              {/* Selected Fault Context Header */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`font-mono text-sm font-bold ${
                          selectedFault.isError ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {selectedFault.isError
                          ? `ErrorCode [${selectedFault.errorCode}]`
                          : 'NoError'}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {selectedFault.errorMessage}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                      <span>{selectedFault.timestampRaw}</span>
                      <span aria-hidden="true">·</span>
                      <span>충전기 {selectedFault.chargerId}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-800 font-medium">
                        connectorId:{selectedFault.connectorId} → ChargingLOG/
                        {selectedFault.channel}
                      </span>
                    </div>
                  </div>

                  {loadedCharging && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInChargingTab(
                          loadedCharging.parsed,
                          `${loadedCharging.fileRef.chargerId} · ${loadedCharging.fileRef.channel} · ${loadedCharging.fileRef.fileName}`,
                          loadedCharging.fileRef
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>충전 분석 탭에서 전체 보기</span>
                    </button>
                  )}
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                  <div className="font-mono">
                    UISeq: <span className="text-slate-900">{selectedFault.uiSeq}</span> ·
                    PreStat: <span className="text-slate-900">{selectedFault.preStat}</span> ·
                    CurStat:{' '}
                    <span
                      className={
                        selectedFault.curStat.toLowerCase() === 'faulted'
                          ? 'text-rose-700 font-semibold'
                          : 'text-emerald-700 font-semibold'
                      }
                    >
                      {selectedFault.curStat}
                    </span>
                  </div>

                  {/* Quick Prev / Next Charging Log navigation on same channel */}
                  {(linkedFiles.prevFile || linkedFiles.nextFile) && (
                    <div className="flex items-center gap-2">
                      {linkedFiles.prevFile && (
                        <button
                          type="button"
                          onClick={() => setOverrideFileId(linkedFiles.prevFile!.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono rounded-md border transition-colors cursor-pointer ${
                            overrideFileId === linkedFiles.prevFile.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <ArrowLeft className="w-3 h-3" />
                          <span>직전 충전 {linkedFiles.prevFile.dateKey}</span>
                        </button>
                      )}
                      {overrideFileId && linkedFiles.exactFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setOverrideFileId(null)}
                          className="px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 rounded-md cursor-pointer"
                        >
                          당일 로그로 복귀
                        </button>
                      )}
                      {linkedFiles.nextFile && (
                        <button
                          type="button"
                          onClick={() => setOverrideFileId(linkedFiles.nextFile!.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono rounded-md border transition-colors cursor-pointer ${
                            overrideFileId === linkedFiles.nextFile.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <span>직후 충전 {linkedFiles.nextFile.dateKey}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Linked ChargingLOG Chart Area */}
              {loadingCharging ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
                  ChargingLOG 데이터를 불러오는 중입니다...
                </div>
              ) : loadedCharging && activePoints.length > 0 ? (
                <div className="space-y-4">
                  {/* Loaded File Meta + Session Selector + Compact 4-Metric Strip */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="text-slate-600 font-mono truncate">
                        연동 파일:{' '}
                        <span className="text-slate-900 font-medium">
                          {loadedCharging.fileRef.sourcePath}
                        </span>
                        {loadedCharging.fileRef.dateKey !== selectedFault.dateKey && (
                          <span className="ml-2 text-amber-700 font-sans font-medium">
                            (인접 날짜 충전 기록 조회 중)
                          </span>
                        )}
                      </div>

                      {loadedCharging.parsed.sessions.length > 1 && (
                        <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                          {loadedCharging.parsed.sessions.map((s, idx) => (
                            <button
                              key={s.sessionIndex}
                              type="button"
                              onClick={() => {
                                setSelectedSessionIdx(s.sessionIndex);
                                setZoomRange(null);
                                setPinnedIdx(null);
                              }}
                              className={`px-2 py-1 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                                activeSession?.sessionIndex === s.sessionIndex
                                  ? 'bg-white text-slate-900 font-semibold shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              세션 {idx + 1} ({s.startTimeLabel.slice(0, 5)})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {activeSession && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                        <div className="px-4 py-3">
                          <div className="text-[11px] text-slate-500">최대 / 평균 출력</div>
                          <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                            {activeSession.peakPowerKw?.toFixed(2) ?? '—'} kW
                            <span className="text-xs font-normal text-slate-400 ml-1">
                              ({activeSession.avgPowerKw?.toFixed(1) ?? '—'})
                            </span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] text-slate-500">SoC 변화</div>
                          <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-emerald-700">
                            {activeSession.startSoc !== null && activeSession.endSoc !== null
                              ? `${activeSession.startSoc}% → ${activeSession.endSoc}%`
                              : '—'}
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] text-slate-500">충전량 · 소요시간</div>
                          <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                            {activeSession.totalDispensedKwh?.toFixed(3) ?? '—'} kWh
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] text-slate-500">전압 · 전류 범위</div>
                          <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                            {activeSession.minVoltageV ?? '—'}–{activeSession.maxVoltageV ?? '—'}V /{' '}
                            {activeSession.maxCurrentA ?? '—'}A
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Interactive Charging Chart in Split View */}
                  <TimeSeriesChart
                    title={splitChartConfig.title}
                    subtitle={`${loadedCharging.fileRef.dateKey} · ${loadedCharging.fileRef.channel} (${activePoints.length}개 포인트)`}
                    data={activePoints}
                    series={splitChartConfig.series}
                    height={330}
                    activeIndex={hoveredIdx}
                    pinnedIndex={pinnedIdx}
                    onHoverIndex={setHoveredIdx}
                    onTogglePin={(i) => setPinnedIdx((prev) => (prev === i ? null : i))}
                    onZoomRange={(s, e) => setZoomRange([s, e])}
                    isZoomed={zoomRange !== null}
                    onResetZoom={() => setZoomRange(null)}
                    leftAxisLabel={splitChartConfig.leftLabel}
                    rightAxisLabel={splitChartConfig.rightLabel}
                    showExtendedTooltip
                    costCurrency={costCurrency}
                    eventMarkers={faultMarkers}
                    extraHeaderControl={
                      <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                        {(
                          [
                            ['power_soc', '전력·SoC'],
                            ['voltage_current', '전압·전류'],
                            ['temperature', '온도'],
                            ['energy_cost', '충전량'],
                          ] as [SplitChartPreset, string][]
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setSplitPreset(k)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              splitPreset === k
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    }
                  />
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-800">
                    {selectedFault.dateKey} · ChargingLOG/{selectedFault.channel} (connectorId:
                    {selectedFault.connectorId}) 충전 기록이 없습니다.
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                    대기 상태({selectedFault.uiSeq})에서 발생한 에러이거나 해당 날짜에 이 채널에서
                    진행된 충전 세션이 없습니다. 같은 채널의 인접 날짜 충전 기록을 바로 확인할 수 있습니다.
                  </p>
                  {(linkedFiles.prevFile || linkedFiles.nextFile) && (
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                      {linkedFiles.prevFile && (
                        <button
                          type="button"
                          onClick={() => setOverrideFileId(linkedFiles.prevFile!.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>
                            직전 정상 충전 보기 ({linkedFiles.prevFile.dateKey})
                          </span>
                        </button>
                      )}
                      {linkedFiles.nextFile && (
                        <button
                          type="button"
                          onClick={() => setOverrideFileId(linkedFiles.nextFile!.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                        >
                          <span>
                            직후 정상 충전 보기 ({linkedFiles.nextFile.dateKey})
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
