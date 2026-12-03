import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Upload, X } from 'lucide-react';
import { TimeSeriesChart } from './components/TimeSeriesChart';
import { LogInspector } from './components/LogInspector';
import { ParsedLogResult, SeriesConfig } from './types/charging';
import { exportTelemetryToCsv, parseChargingLog } from './utils/logParser';

const DEFAULT_SAMPLE_PATH = `${import.meta.env.BASE_URL}assets/aistudio/20261126_ee98290a.txt`;
const DEFAULT_SAMPLE_NAME = '20261126_ee98290a.txt';

type MainChartPreset = 'power_soc' | 'voltage_current' | 'temperature' | 'energy_cost';

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [parsedLog, setParsedLog] = useState<ParsedLogResult | null>(null);
  const [isCustomFile, setIsCustomFile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Interactive dashboard states
  const [selectedSessionIdx, setSelectedSessionIdx] = useState<number>(0);
  const [mainPreset, setMainPreset] = useState<MainChartPreset>('power_soc');
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>('C');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null);
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const loadSampleLog = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch(DEFAULT_SAMPLE_PATH);
      if (!res.ok) {
        throw new Error(`샘플 로그 파일을 불러올 수 없습니다 (HTTP ${res.status})`);
      }
      const text = await res.text();
      const result = parseChargingLog(text, DEFAULT_SAMPLE_NAME);
      setParsedLog(result);
      setIsCustomFile(false);
      setSelectedSessionIdx(result.sessions[0]?.sessionIndex ?? 0);
      setPinnedIndex(null);
      setHoveredIndex(null);
      setZoomRange(null);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : '기본 로그 파일을 읽는 중 오류가 발생했습니다.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSampleLog();
  }, [loadSampleLog]);

  const handleFileLoad = useCallback((file: File) => {
    if (!file) return;
    setErrorMessage(null);
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = parseChargingLog(content, file.name);
      if (result.chargingPoints.length === 0 && result.allEntries.length === 0) {
        setErrorMessage(
          `"${file.name}"에서 인식 가능한 충전 로그([YYYY-MM-DD HH:mm:ss][CHARGING] ...)를 찾지 못했습니다.`
        );
        return;
      }
      setParsedLog(result);
      setIsCustomFile(true);
      setSelectedSessionIdx(result.sessions[0]?.sessionIndex ?? 0);
      setPinnedIndex(null);
      setHoveredIndex(null);
      setZoomRange(null);
    };
    reader.onerror = () => {
      setErrorMessage(`"${file.name}" 파일을 읽는 중 오류가 발생했습니다.`);
    };
    reader.readAsText(file, 'utf-8');
  }, []);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileLoad(file);
    }
    // Reset input so re-selecting the same file works cleanly
    e.target.value = '';
  };

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  // Drag & drop support across the whole window
  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounter += 1;
      if (e.dataTransfer?.types.includes('Files')) {
        setIsDraggingFile(true);
      }
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter -= 1;
      if (dragCounter <= 0) {
        dragCounter = 0;
        setIsDraggingFile(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsDraggingFile(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        handleFileLoad(file);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFileLoad]);

  const activeSession = useMemo(() => {
    if (!parsedLog || parsedLog.sessions.length === 0) return null;
    return (
      parsedLog.sessions.find((s) => s.sessionIndex === selectedSessionIdx) ??
      parsedLog.sessions[0]
    );
  }, [parsedLog, selectedSessionIdx]);

  const sessionPoints = useMemo(() => {
    if (!parsedLog) return [];
    if (!activeSession) return parsedLog.chargingPoints;
    return parsedLog.chargingPoints.filter((p) => p.sessionIndex === activeSession.sessionIndex);
  }, [parsedLog, activeSession]);

  const sessionEntries = useMemo(() => {
    if (!parsedLog) return [];
    if (!activeSession) return parsedLog.allEntries;
    return parsedLog.allEntries.filter((e) => e.sessionIndex === activeSession.sessionIndex);
  }, [parsedLog, activeSession]);

  const displayedPoints = useMemo(() => {
    if (!zoomRange) return sessionPoints;
    const [startIdx, endIdx] = zoomRange;
    const sliced = sessionPoints.filter((p) => p.index >= startIdx && p.index <= endIdx);
    return sliced.length >= 2 ? sliced : sessionPoints;
  }, [sessionPoints, zoomRange]);

  const costCurrency = activeSession?.costCurrency ?? '$';

  const mainSeriesConfig = useMemo<
    {
      series: SeriesConfig[];
      leftLabel: string;
      rightLabel?: string;
      title: string;
      subtitle: string;
    }
  >(() => {
    switch (mainPreset) {
      case 'power_soc':
        return {
          title: '출력 전력 · 충전 상태 (SoC)',
          subtitle: '시간대별 충전 출력(kW) 변화 및 배터리 충전률(%) 추이',
          leftLabel: 'kW',
          rightLabel: '%',
          series: [
            {
              key: 'outputPowerKw',
              label: '출력 전력',
              shortLabel: 'Output Power',
              unit: 'kW',
              color: '#2563EB',
              axis: 'left',
              areaFill: true,
              decimals: 3,
            },
            {
              key: 'soc',
              label: '충전 상태 (SoC)',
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
          subtitle: '목표치(점선) 대비 실제 출력 전압(V) 및 출력 전류(A)',
          leftLabel: 'V',
          rightLabel: 'A',
          series: [
            {
              key: 'outputVoltageV',
              label: '출력 전압',
              shortLabel: 'Output V',
              unit: 'V',
              color: '#2563EB',
              axis: 'left',
              decimals: 0,
            },
            {
              key: 'targetVoltageV',
              label: '목표 전압',
              shortLabel: 'Target V',
              unit: 'V',
              color: '#93C5FD',
              axis: 'left',
              dashed: true,
              decimals: 0,
            },
            {
              key: 'outputCurrentA',
              label: '출력 전류',
              shortLabel: 'Output A',
              unit: 'A',
              color: '#D97706',
              axis: 'right',
              decimals: 0,
            },
            {
              key: 'targetCurrentA',
              label: '목표 전류',
              shortLabel: 'Target A',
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
          title: '커넥터 및 내부 온도 추이',
          subtitle: `충전 중 커넥터(P/N) 및 내부 온도 변화 (${unit})`,
          leftLabel: unit,
          series: [
            {
              key: tempUnit === 'C' ? 'connectorTempPC' : 'connectorTempPF',
              label: '커넥터 온도 P',
              shortLabel: 'Temp P',
              unit,
              color: '#DC2626',
              axis: 'left',
              areaFill: true,
              decimals,
            },
            {
              key: tempUnit === 'C' ? 'connectorTempNC' : 'connectorTempNF',
              label: '커넥터 온도 N',
              shortLabel: 'Temp N',
              unit,
              color: '#0891B2',
              axis: 'left',
              decimals,
            },
            {
              key: tempUnit === 'C' ? 'indoorTempNC' : 'indoorTempNF',
              label: '내부 온도 N',
              shortLabel: 'Indoor N',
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
          title: '누적 충전량 · 충전 요금',
          subtitle: '세션 경과에 따른 공급 전력량(kWh) 및 요금 누적 곡선',
          leftLabel: 'kWh',
          rightLabel: costCurrency,
          series: [
            {
              key: 'dispensedKwh',
              label: '충전량 (Dispensed)',
              shortLabel: 'Dispensed',
              unit: 'kWh',
              color: '#0891B2',
              axis: 'left',
              areaFill: true,
              decimals: 3,
            },
            {
              key: 'chargingCost',
              label: '충전 요금',
              shortLabel: 'Cost',
              unit: costCurrency,
              color: '#0F172A',
              axis: 'right',
              decimals: 2,
            },
          ],
        };
    }
  }, [mainPreset, tempUnit, costCurrency]);

  const voltageCurrentSecondarySeries = useMemo<SeriesConfig[]>(
    () => [
      {
        key: 'outputVoltageV',
        label: '출력 전압',
        shortLabel: 'Output V',
        unit: 'V',
        color: '#2563EB',
        axis: 'left',
        decimals: 0,
      },
      {
        key: 'targetVoltageV',
        label: '목표 전압',
        shortLabel: 'Target V',
        unit: 'V',
        color: '#93C5FD',
        axis: 'left',
        dashed: true,
        decimals: 0,
      },
      {
        key: 'outputCurrentA',
        label: '출력 전류',
        shortLabel: 'Output A',
        unit: 'A',
        color: '#D97706',
        axis: 'right',
        decimals: 0,
      },
      {
        key: 'targetCurrentA',
        label: '목표 전류',
        shortLabel: 'Target A',
        unit: 'A',
        color: '#FCD34D',
        axis: 'right',
        dashed: true,
        decimals: 0,
      },
    ],
    []
  );

  const thermalEnergySecondarySeries = useMemo<SeriesConfig[]>(() => {
    const unit = tempUnit === 'C' ? '℃' : '℉';
    return [
      {
        key: tempUnit === 'C' ? 'connectorTempPC' : 'connectorTempPF',
        label: '커넥터 온도 P',
        shortLabel: 'Temp P',
        unit,
        color: '#DC2626',
        axis: 'left',
        decimals: tempUnit === 'F' ? 1 : 0,
      },
      {
        key: 'dispensedKwh',
        label: '충전량',
        shortLabel: 'Dispensed',
        unit: 'kWh',
        color: '#0891B2',
        axis: 'right',
        areaFill: true,
        decimals: 3,
      },
    ];
  }, [tempUnit]);

  const inspectedPoint = useMemo(() => {
    const idx = hoveredIndex ?? pinnedIndex;
    if (idx === null) return null;
    return sessionPoints.find((p) => p.index === idx) ?? null;
  }, [hoveredIndex, pinnedIndex, sessionPoints]);

  const handleTogglePin = useCallback((idx: number) => {
    setPinnedIndex((prev) => (prev === idx ? null : idx));
  }, []);

  const handleZoomRange = useCallback((startIdx: number, endIdx: number) => {
    setZoomRange([startIdx, endIdx]);
    setHoveredIndex(null);
  }, []);

  const handleResetZoom = useCallback(() => {
    setZoomRange(null);
  }, []);

  const handleExportCsv = useCallback(() => {
    if (!parsedLog || sessionPoints.length === 0) return;
    exportTelemetryToCsv(sessionPoints, parsedLog.fileName);
  }, [parsedLog, sessionPoints]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.log,text/plain"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="충전 로그 텍스트 파일 선택"
      />

      {/* Fullscreen Drag-and-Drop Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-blue-500 rounded-2xl px-10 py-12 text-center shadow-xl max-w-md w-full">
            <Upload className="w-8 h-8 text-blue-600 mx-auto mb-3" />
            <p className="text-base font-semibold text-slate-900">
              로그 파일(*.txt)을 여기에 놓아주세요
            </p>
            <p className="text-xs text-slate-500 mt-1.5">
              파일을 놓으면 시간대별 그래프가 즉시 업데이트됩니다.
            </p>
          </div>
        </div>
      )}

      {/* Top Navigation Bar — strict 3-zone contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1400px] mx-auto px-6 h-15 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#summary"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Charging Analyzer
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav
            aria-label="주요 섹션 이동"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#summary"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              요약
            </a>
            <a
              href="#main-chart"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              메인 그래프
            </a>
            <a
              href="#detail-charts"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              세부 지표
            </a>
            <a
              href="#log-table"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              로그 기록
            </a>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={triggerFilePicker}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>로그 파일 업로드</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-7 space-y-6">
        {/* Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-rose-800"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="p-1 text-rose-600 hover:text-rose-900 rounded cursor-pointer shrink-0"
              aria-label="오류 메시지 닫기"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Session Context Bar */}
        <section id="summary" className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                  충전 세션 시계열 분석
                </h1>
                {isCustomFile && (
                  <button
                    type="button"
                    onClick={() => void loadSampleLog()}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>기본 샘플 복원</span>
                  </button>
                )}
              </div>

              {parsedLog && activeSession ? (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                  <span className="font-mono font-medium text-slate-800">
                    {parsedLog.fileName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {activeSession.dateLabel} {activeSession.startTimeLabel} –{' '}
                    {activeSession.endTimeLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>소요 {activeSession.durationLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>커넥터 #{activeSession.connectorId}</span>
                  <span aria-hidden="true">·</span>
                  <span>Tx #{activeSession.transactionId}</span>
                  <span aria-hidden="true">·</span>
                  <span>듀얼 충전 {activeSession.dualCharging}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    측정 {activeSession.sampleCount}건
                  </span>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  상단 업로드 버튼으로 EV 충전 로그(*.txt)를 선택하거나 화면에 드래그하여 분석하세요.
                </p>
              )}
            </div>

            {/* Session selector (shown if file contains multiple sessions) + Drag hint */}
            <div className="flex items-center gap-3 flex-wrap">
              {parsedLog && parsedLog.sessions.length > 1 && (
                <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  {parsedLog.sessions.map((s, idx) => (
                    <button
                      key={s.sessionIndex}
                      type="button"
                      onClick={() => {
                        setSelectedSessionIdx(s.sessionIndex);
                        setPinnedIndex(null);
                        setZoomRange(null);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        activeSession?.sessionIndex === s.sessionIndex
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      세션 {idx + 1} (Tx #{s.transactionId})
                    </button>
                  ))}
                </div>
              )}

              <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setTempUnit('C')}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                    tempUnit === 'C'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ℃
                </button>
                <button
                  type="button"
                  onClick={() => setTempUnit('F')}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                    tempUnit === 'F'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ℉
                </button>
              </div>
            </div>
          </div>

          {/* 4-Column Flat KPI Strip */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="p-5 animate-pulse space-y-2.5">
                  <div className="h-3 w-24 bg-slate-200 rounded" />
                  <div className="h-7 w-32 bg-slate-200 rounded" />
                  <div className="h-3 w-36 bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : activeSession ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              {/* KPI 1: Peak & Avg Power */}
              <div className="p-5">
                <div className="text-xs font-medium text-slate-500">최대 출력 전력</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                    {activeSession.peakPowerKw !== null
                      ? activeSession.peakPowerKw.toFixed(2)
                      : '—'}
                  </span>
                  <span className="text-xs font-mono text-slate-500">kW</span>
                </div>
                <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  평균{' '}
                  {activeSession.avgPowerKw !== null
                    ? `${activeSession.avgPowerKw.toFixed(2)} kW`
                    : '—'}{' '}
                  · 최저{' '}
                  {activeSession.minPowerKw !== null
                    ? `${activeSession.minPowerKw.toFixed(2)} kW`
                    : '—'}
                </div>
              </div>

              {/* KPI 2: SoC Range */}
              <div className="p-5">
                <div className="text-xs font-medium text-slate-500">배터리 충전 상태 (SoC)</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                    {activeSession.startSoc !== null && activeSession.endSoc !== null
                      ? `${activeSession.startSoc}% → ${activeSession.endSoc}%`
                      : '—'}
                  </span>
                </div>
                <div className="mt-1.5 text-xs text-emerald-700 font-mono tabular-nums">
                  {activeSession.deltaSoc !== null
                    ? `+${activeSession.deltaSoc}% 증가`
                    : '충전률 변화 없음'}
                  {activeSession.smartLimitKw !== null
                    ? ` · 제한 ${activeSession.smartLimitKw} kW`
                    : ''}
                </div>
              </div>

              {/* KPI 3: Dispensed Energy */}
              <div className="p-5">
                <div className="text-xs font-medium text-slate-500">총 충전량 (Dispensed)</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                    {activeSession.totalDispensedKwh !== null
                      ? activeSession.totalDispensedKwh.toFixed(3)
                      : '—'}
                  </span>
                  <span className="text-xs font-mono text-slate-500">kWh</span>
                </div>
                <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  누적{' '}
                  {activeSession.endAccumulatedKwh !== null
                    ? `${activeSession.endAccumulatedKwh.toFixed(2)} kWh`
                    : '—'}{' '}
                  · {activeSession.durationLabel}
                </div>
              </div>

              {/* KPI 4: Cost & Peak Connector Temp */}
              <div className="p-5">
                <div className="text-xs font-medium text-slate-500">충전 요금 · 최고 온도</div>
                <div className="mt-1.5 flex items-baseline gap-3">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                    {activeSession.totalCost !== null
                      ? `${activeSession.costCurrency}${activeSession.totalCost.toFixed(2)}`
                      : '—'}
                  </span>
                  <span className="text-sm font-mono tabular-nums text-amber-700 font-medium">
                    {tempUnit === 'C'
                      ? activeSession.maxTempPC !== null
                        ? `${activeSession.maxTempPC} ℃`
                        : '—'
                      : activeSession.maxTempPF !== null
                        ? `${activeSession.maxTempPF.toFixed(1)} ℉`
                        : '—'}
                  </span>
                </div>
                <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  전압 {activeSession.minVoltageV ?? '—'}–{activeSession.maxVoltageV ?? '—'}V ·
                  전류 {activeSession.minCurrentA ?? '—'}–{activeSession.maxCurrentA ?? '—'}A
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center">
              <p className="text-sm font-medium text-slate-700">
                분석할 충전 로그 파일이 로드되지 않았습니다.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                *.txt 로그 파일을 선택하면 시간대별 그래프와 상세 지표를 확인할 수 있습니다.
              </p>
              <button
                type="button"
                onClick={triggerFilePicker}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>로그 파일 선택하기</span>
              </button>
            </div>
          )}
        </section>

        {/* Live Synchronized Inspection Readout Bar (when hovering or pinned) */}
        {sessionPoints.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4">
            {inspectedPoint ? (
              <>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                  <div className="font-mono tabular-nums font-semibold text-slate-900">
                    {inspectedPoint.timestampRaw.split('.')[0]}
                    <span className="text-slate-400 font-normal ml-1.5">
                      ({inspectedPoint.elapsedLabel})
                    </span>
                  </div>
                  <div className="text-slate-600">
                    전력{' '}
                    <span className="font-mono tabular-nums font-semibold text-blue-700 ml-1">
                      {inspectedPoint.outputPowerKw?.toFixed(3) ?? '—'} kW
                    </span>
                  </div>
                  <div className="text-slate-600">
                    SoC{' '}
                    <span className="font-mono tabular-nums font-semibold text-emerald-700 ml-1">
                      {inspectedPoint.soc ?? '—'}%
                    </span>
                  </div>
                  <div className="text-slate-600">
                    전압{' '}
                    <span className="font-mono tabular-nums font-semibold text-slate-900 ml-1">
                      {inspectedPoint.outputVoltageV ?? '—'} V
                    </span>
                  </div>
                  <div className="text-slate-600">
                    전류{' '}
                    <span className="font-mono tabular-nums font-semibold text-amber-700 ml-1">
                      {inspectedPoint.outputCurrentA ?? '—'} A
                    </span>
                  </div>
                  <div className="text-slate-600">
                    커넥터 P{' '}
                    <span className="font-mono tabular-nums font-semibold text-rose-700 ml-1">
                      {tempUnit === 'C'
                        ? `${inspectedPoint.connectorTempPC ?? '—'} ℃`
                        : `${inspectedPoint.connectorTempPF ?? '—'} ℉`}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    충전량{' '}
                    <span className="font-mono tabular-nums font-semibold text-slate-900 ml-1">
                      {inspectedPoint.dispensedKwh?.toFixed(3) ?? '—'} kWh
                    </span>
                  </div>
                </div>
                {pinnedIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setPinnedIndex(null)}
                    className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    고정 해제
                  </button>
                )}
              </>
            ) : (
              <div className="text-xs text-slate-500 flex flex-wrap items-center justify-between w-full gap-2">
                <span>
                  그래프 위에 마우스를 올리면 해당 시점의 모든 데이터가 표시되며, 클릭하면 시점을 고정할 수 있습니다.
                </span>
                <span className="text-slate-400">
                  구간을 드래그하면 확대(줌)됩니다.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Primary Focal Time-Series Chart */}
        {sessionPoints.length > 0 && (
          <div id="main-chart" className="scroll-mt-20">
            <TimeSeriesChart
              title={mainSeriesConfig.title}
              subtitle={mainSeriesConfig.subtitle}
              data={displayedPoints}
              series={mainSeriesConfig.series}
              height={370}
              activeIndex={hoveredIndex}
              pinnedIndex={pinnedIndex}
              onHoverIndex={setHoveredIndex}
              onTogglePin={handleTogglePin}
              onZoomRange={handleZoomRange}
              isZoomed={zoomRange !== null}
              onResetZoom={handleResetZoom}
              leftAxisLabel={mainSeriesConfig.leftLabel}
              rightAxisLabel={mainSeriesConfig.rightLabel}
              showExtendedTooltip
              costCurrency={costCurrency}
              extraHeaderControl={
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      ['power_soc', '전력 · SoC'],
                      ['voltage_current', '전압 · 전류'],
                      ['temperature', '온도'],
                      ['energy_cost', '충전량 · 요금'],
                    ] as [MainChartPreset, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMainPreset(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        mainPreset === key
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
        )}

        {/* Secondary Synchronized Detail Charts (2-Column Grid) */}
        {sessionPoints.length > 0 && (
          <div
            id="detail-charts"
            className="grid grid-cols-1 lg:grid-cols-2 gap-6 scroll-mt-20"
          >
            <TimeSeriesChart
              title="전압 · 전류 상세 프로파일"
              subtitle="목표값(점선) vs 실측값"
              data={displayedPoints}
              series={voltageCurrentSecondarySeries}
              height={265}
              activeIndex={hoveredIndex}
              pinnedIndex={pinnedIndex}
              onHoverIndex={setHoveredIndex}
              onTogglePin={handleTogglePin}
              onZoomRange={handleZoomRange}
              isZoomed={zoomRange !== null}
              onResetZoom={handleResetZoom}
              leftAxisLabel="V"
              rightAxisLabel="A"
              costCurrency={costCurrency}
            />

            <TimeSeriesChart
              title="커넥터 온도 · 누적 충전량"
              subtitle={`커넥터 P 온도(${tempUnit === 'C' ? '℃' : '℉'}) 및 공급 전력량(kWh)`}
              data={displayedPoints}
              series={thermalEnergySecondarySeries}
              height={265}
              activeIndex={hoveredIndex}
              pinnedIndex={pinnedIndex}
              onHoverIndex={setHoveredIndex}
              onTogglePin={handleTogglePin}
              onZoomRange={handleZoomRange}
              isZoomed={zoomRange !== null}
              onResetZoom={handleResetZoom}
              leftAxisLabel={tempUnit === 'C' ? '℃' : '℉'}
              rightAxisLabel="kWh"
              costCurrency={costCurrency}
            />
          </div>
        )}

        {/* Tabular Telemetry & Raw Log Inspector */}
        {parsedLog && (
          <div className="scroll-mt-20">
            <LogInspector
              chargingPoints={sessionPoints}
              allEntries={sessionEntries}
              pinnedIndex={pinnedIndex}
              hoveredIndex={hoveredIndex}
              onSelectPoint={handleTogglePin}
              onHoverPoint={setHoveredIndex}
              onExportCsv={handleExportCsv}
              tempUnit={tempUnit}
              costCurrency={costCurrency}
            />
          </div>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white mt-10">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Charging Analyzer · EV 충전 로그 시계열 분석 도구</span>
          <span>모든 파일 분석은 브라우저 내에서 로컬로 처리됩니다.</span>
        </div>
      </footer>
    </div>
  );
}
