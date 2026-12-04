import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderUp, RotateCcw, Upload, X } from 'lucide-react';
import { ChartEventMarker, TimeSeriesChart } from './components/TimeSeriesChart';
import { LogInspector } from './components/LogInspector';
import { FaultAnalyzerView, FaultFilterPreset } from './components/FaultAnalyzerView';
import { StatisticsView } from './components/StatisticsView';
import { FolderChargingSelector } from './components/FolderChargingSelector';
import { ParsedLogResult, SeriesConfig } from './types/charging';
import {
  ChargingLogFileRef,
  FolderDataset,
  FolderUploadProgress,
} from './types/folder';
import { exportTelemetryToCsv, parseChargingLog } from './utils/logParser';
import {
  buildSampleFolderDataset,
  extractFilesFromDataTransfer,
  loadChargingFileDetail,
  mergeFolderDatasets,
  parseUploadedFolderFiles,
} from './utils/folderParser';

const DEFAULT_CHARGING_SAMPLE_PATH = `${import.meta.env.BASE_URL}assets/aistudio/20261126_ee98290a.txt`;
const DEFAULT_CHARGING_SAMPLE_NAME = '20261126_ee98290a.txt';
const DEFAULT_FAULT_SAMPLE_PATH = `${import.meta.env.BASE_URL}assets/aistudio/20261129_5df089ea.txt`;

type AppTab = 'charging' | 'faults' | 'stats';
type MainChartPreset = 'power_soc' | 'voltage_current' | 'temperature' | 'energy_cost';

const FOLDER_INPUT_ATTRS = {
  webkitdirectory: '',
  directory: '',
} as React.InputHTMLAttributes<HTMLInputElement>;

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const folderUploadModeRef = useRef<'replace' | 'append'>('replace');

  const [activeTab, setActiveTab] = useState<AppTab>('charging');

  // Single-file Charging Analyzer state
  const [parsedLog, setParsedLog] = useState<ParsedLogResult | null>(null);
  const [isCustomFile, setIsCustomFile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Folder dataset (FaultLog + ChargingLOG) state
  const [folderDataset, setFolderDataset] = useState<FolderDataset | null>(null);
  const [selectedFolderFileId, setSelectedFolderFileId] = useState<string | null>(null);
  const [loadingFolderFile, setLoadingFolderFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<FolderUploadProgress | null>(null);
  const [faultDrilldownPreset, setFaultDrilldownPreset] =
    useState<FaultFilterPreset | null>(null);

  // Interactive Charging Analyzer states
  const [selectedSessionIdx, setSelectedSessionIdx] = useState<number>(0);
  const [mainPreset, setMainPreset] = useState<MainChartPreset>('power_soc');
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>('C');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null);
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const loadSampleLogs = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [chargingRes, faultRes] = await Promise.all([
        fetch(DEFAULT_CHARGING_SAMPLE_PATH),
        fetch(DEFAULT_FAULT_SAMPLE_PATH).catch(() => null),
      ]);

      if (!chargingRes.ok) {
        throw new Error(`샘플 로그 파일을 불러올 수 없습니다 (HTTP ${chargingRes.status})`);
      }

      const chargingText = await chargingRes.text();
      const result = parseChargingLog(chargingText, DEFAULT_CHARGING_SAMPLE_NAME);
      setParsedLog(result);
      setIsCustomFile(false);
      setSelectedSessionIdx(result.sessions[0]?.sessionIndex ?? 0);
      setPinnedIndex(null);
      setHoveredIndex(null);
      setZoomRange(null);

      const faultText = faultRes && faultRes.ok ? await faultRes.text() : '';
      const sampleDataset = buildSampleFolderDataset(faultText, chargingText);
      setFolderDataset((prev) => (prev && !prev.isSample ? prev : sampleDataset));
      setSelectedFolderFileId((prev) =>
        prev ?? sampleDataset.chargingFiles[0]?.id ?? null
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : '기본 로그 파일을 읽는 중 오류가 발생했습니다.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSampleLogs();
  }, [loadSampleLogs]);

  const handleSingleFileLoad = useCallback((file: File) => {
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
      setSelectedFolderFileId(null);
      setSelectedSessionIdx(result.sessions[0]?.sessionIndex ?? 0);
      setPinnedIndex(null);
      setHoveredIndex(null);
      setZoomRange(null);
      setActiveTab('charging');
    };
    reader.onerror = () => {
      setErrorMessage(`"${file.name}" 파일을 읽는 중 오류가 발생했습니다.`);
    };
    reader.readAsText(file, 'utf-8');
  }, []);

  const handleSelectFolderChargingFile = useCallback(
    async (fileRef: ChargingLogFileRef) => {
      setLoadingFolderFile(true);
      setErrorMessage(null);
      try {
        const parsed = await loadChargingFileDetail(fileRef);
        const label = `${fileRef.chargerId} · ${fileRef.channel} · ${fileRef.fileName}`;
        setParsedLog({ ...parsed, fileName: label });
        setSelectedFolderFileId(fileRef.id);
        setIsCustomFile(true);
        setSelectedSessionIdx(parsed.sessions[0]?.sessionIndex ?? 0);
        setPinnedIndex(null);
        setHoveredIndex(null);
        setZoomRange(null);
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? `파일을 불러오는 중 오류가 발생했습니다: ${err.message}`
            : '선택한 충전 로그 파일을 읽을 수 없습니다.'
        );
      } finally {
        setLoadingFolderFile(false);
      }
    },
    []
  );

  const handleFolderFilesLoad = useCallback(
    async (files: File[], mode: 'replace' | 'append') => {
      if (!files || files.length === 0) return;
      setErrorMessage(null);
      try {
        const parsedFolder = await parseUploadedFolderFiles(files, (p) => {
          setUploadProgress(p);
        });

        if (
          parsedFolder.faultFileCount === 0 &&
          parsedFolder.chargingFileCount === 0
        ) {
          setErrorMessage(
            '선택한 폴더에서 FaultLog 또는 ChargingLOG 하위 *.txt 파일을 찾지 못했습니다. 폴더 구조(FaultLog / ChargingLOG)를 확인해 주세요.'
          );
          setUploadProgress(null);
          return;
        }

        let nextDataset: FolderDataset = parsedFolder;
        setFolderDataset((prev) => {
          if (mode === 'append' && prev && !prev.isSample) {
            nextDataset = mergeFolderDatasets(prev, parsedFolder);
            return nextDataset;
          }
          nextDataset = parsedFolder;
          return parsedFolder;
        });

        // Share uploaded folder's ChargingLOG directly with the Charging Analyzer tab
        if (parsedFolder.chargingFiles.length > 0) {
          const sortedIncoming = [...parsedFolder.chargingFiles].sort((a, b) => {
            const hasSessionDiff =
              Number(b.sessions.length > 0) - Number(a.sessions.length > 0);
            if (hasSessionDiff !== 0) return hasSessionDiff;
            return b.dateKey.localeCompare(a.dateKey);
          });
          const defaultFile = sortedIncoming[0];
          if (defaultFile) {
            void handleSelectFolderChargingFile(defaultFile);
          }
        }

        setTimeout(() => setUploadProgress(null), 400);
      } catch (err) {
        setUploadProgress(null);
        setErrorMessage(
          err instanceof Error
            ? `폴더 분석 중 오류가 발생했습니다: ${err.message}`
            : '폴더 분석 중 알 수 없는 오류가 발생했습니다.'
        );
      }
    },
    [handleSelectFolderChargingFile]
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleSingleFileLoad(file);
    }
    e.target.value = '';
  };

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    if (list.length > 0) {
      void handleFolderFilesLoad(list, folderUploadModeRef.current);
    }
    e.target.value = '';
  };

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const triggerFolderPicker = useCallback((mode: 'replace' | 'append' = 'replace') => {
    folderUploadModeRef.current = mode;
    folderInputRef.current?.click();
  }, []);

  const handleOpenInChargingTab = useCallback(
    (parsed: ParsedLogResult, label: string, fileRef: ChargingLogFileRef) => {
      setParsedLog({ ...parsed, fileName: label });
      setSelectedFolderFileId(fileRef.id);
      setIsCustomFile(true);
      setSelectedSessionIdx(parsed.sessions[0]?.sessionIndex ?? 0);
      setPinnedIndex(null);
      setHoveredIndex(null);
      setZoomRange(null);
      setActiveTab('charging');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleDrilldownToFaults = useCallback((preset: FaultFilterPreset) => {
    setFaultDrilldownPreset(preset);
    setActiveTab('faults');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Drag & drop support across the whole window (single .txt file OR full folder)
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
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsDraggingFile(false);

      const items = e.dataTransfer?.items;
      if (items && items.length > 0) {
        const hasDirectory = Array.from(items).some(
          (item) => item.webkitGetAsEntry?.()?.isDirectory
        );
        if (hasDirectory || activeTab !== 'charging') {
          const extracted = await extractFilesFromDataTransfer(items);
          if (extracted.length > 1 || hasDirectory) {
            if (activeTab === 'charging') setActiveTab('faults');
            void handleFolderFilesLoad(extracted, 'replace');
            return;
          }
          if (extracted.length === 1 && activeTab === 'charging') {
            handleSingleFileLoad(extracted[0]);
            return;
          }
        }
      }

      const file = e.dataTransfer?.files?.[0];
      if (file) {
        handleSingleFileLoad(file);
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
  }, [activeTab, handleFolderFilesLoad, handleSingleFileLoad]);

  // Charging Analyzer derived state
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

  const mainSeriesConfig = useMemo<{
    series: SeriesConfig[];
    leftLabel: string;
    rightLabel?: string;
    title: string;
    subtitle: string;
  }>(() => {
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

  // Overlay matching FaultLog markers when viewing a ChargingLOG file from the uploaded folder
  const chargingTabFaultMarkers = useMemo<ChartEventMarker[]>(() => {
    if (!folderDataset || !selectedFolderFileId) return [];
    const fileRef = folderDataset.chargingFiles.find(
      (f) => f.id === selectedFolderFileId
    );
    if (!fileRef) return [];
    return folderDataset.faultEvents
      .filter(
        (e) =>
          e.isError &&
          e.chargerId === fileRef.chargerId &&
          e.channel === fileRef.channel &&
          e.dateKey === fileRef.dateKey
      )
      .slice(0, 8)
      .map((e) => ({
        timestampMs: e.timestampMs,
        label: `Fault [${e.errorCode}] ${e.timeLabel}`,
        color: '#DC2626',
      }));
  }, [folderDataset, selectedFolderFileId]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Hidden inputs: single file & full folder */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.log,text/plain"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="충전 로그 텍스트 파일 선택"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...FOLDER_INPUT_ATTRS}
        onChange={handleFolderInputChange}
        className="hidden"
        aria-label="충전기 로그 폴더 선택"
      />

      {/* Fullscreen Drag-and-Drop Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-blue-500 rounded-2xl px-10 py-12 text-center shadow-xl max-w-md w-full">
            {activeTab === 'charging' ? (
              <Upload className="w-8 h-8 text-blue-600 mx-auto mb-3" />
            ) : (
              <FolderUp className="w-8 h-8 text-blue-600 mx-auto mb-3" />
            )}
            <p className="text-base font-semibold text-slate-900">
              {activeTab === 'charging'
                ? '로그 파일(*.txt) 또는 로그 폴더를 여기에 놓아주세요'
                : 'FaultLog / ChargingLOG 포함 폴더를 여기에 놓아주세요'}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">
              브라우저 내에서 즉시 파싱되어 그래프와 통계가 업데이트됩니다.
            </p>
          </div>
        </div>
      )}

      {/* Top Navigation Bar — strict 3-zone contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1400px] mx-auto px-6 h-15 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('charging')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Charging Analyzer
          </button>

          {/* Zone 2: Primary Workspace Tabs (clean typography with active underline) */}
          <nav
            aria-label="주요 분석 탭"
            className="flex items-center gap-6 sm:gap-8 h-full overflow-x-auto"
          >
            {(
              [
                ['charging', '충전 분석'],
                ['faults', '폴트 분석'],
                ['stats', '운영 통계'],
              ] as [AppTab, string][]
            ).map(([tabKey, label]) => {
              const isActive = activeTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`relative h-full inline-flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none ${
                    isActive
                      ? 'text-slate-950 font-semibold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <span>{label}</span>
                  {isActive && (
                    <span className="absolute bottom-0 inset-x-0 h-0.5 bg-blue-600" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            {activeTab === 'charging' ? (
              <button
                type="button"
                onClick={triggerFilePicker}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>로그 파일 업로드</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => triggerFolderPicker('replace')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                <FolderUp className="w-3.5 h-3.5" />
                <span>로그 폴더 업로드</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-7 space-y-6">
        {/* Global Error Banner */}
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

        {/* TAB 1: Charging Analyzer (supports single .txt upload + shared folder file picker) */}
        {activeTab === 'charging' && (
          <>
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

            {folderDataset && folderDataset.chargingFiles.length > 0 && (
              <FolderChargingSelector
                dataset={folderDataset}
                selectedFileId={selectedFolderFileId}
                loadingFile={loadingFolderFile}
                onSelectFile={(fileRef) => void handleSelectFolderChargingFile(fileRef)}
                onTriggerFolderUpload={triggerFolderPicker}
              />
            )}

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
                        onClick={() => void loadSampleLogs()}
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

            {/* Live Synchronized Inspection Readout Bar */}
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
                    <span className="text-slate-400">구간을 드래그하면 확대(줌)됩니다.</span>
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
                  eventMarkers={chargingTabFaultMarkers}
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

            {/* Secondary Synchronized Detail Charts */}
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
          </>
        )}

        {/* TAB 2: Fault Analyzer (Folder Upload + Fault List + Split-View ChargingLOG) */}
        {activeTab === 'faults' && (
          <FaultAnalyzerView
            dataset={folderDataset}
            uploadProgress={uploadProgress}
            onTriggerFolderUpload={triggerFolderPicker}
            onOpenInChargingTab={handleOpenInChargingTab}
            tempUnit={tempUnit}
            initialFilter={faultDrilldownPreset}
            onConsumeInitialFilter={() => setFaultDrilldownPreset(null)}
          />
        )}

        {/* TAB 3: Operational Statistics & Reliability */}
        {activeTab === 'stats' && (
          <StatisticsView
            dataset={folderDataset}
            uploadProgress={uploadProgress}
            onTriggerFolderUpload={triggerFolderPicker}
            onDrilldownToFaults={handleDrilldownToFaults}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white mt-10">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Charging Analyzer · EV 충전 및 폴트 로그 통합 분석 도구</span>
          <span>모든 파일 및 폴더 분석은 브라우저 내에서 로컬로 처리됩니다.</span>
        </div>
      </footer>
    </div>
  );
}
