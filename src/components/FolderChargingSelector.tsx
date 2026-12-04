import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FolderUp } from 'lucide-react';
import { ChargingLogFileRef, FolderDataset } from '../types/folder';

interface FolderChargingSelectorProps {
  dataset: FolderDataset;
  selectedFileId: string | null;
  loadingFile: boolean;
  onSelectFile: (fileRef: ChargingLogFileRef) => void;
  onTriggerFolderUpload: (mode: 'replace' | 'append') => void;
}

export const FolderChargingSelector: React.FC<FolderChargingSelectorProps> = ({
  dataset,
  selectedFileId,
  loadingFile,
  onSelectFile,
  onTriggerFolderUpload,
}) => {
  const [chargerFilter, setChargerFilter] = useState<string>('ALL');
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');

  // Keep filters valid when a new folder is uploaded
  useEffect(() => {
    setChargerFilter('ALL');
    setChannelFilter('ALL');
    setYearFilter('ALL');
    setMonthFilter('ALL');
  }, [dataset.sourceLabel, dataset.chargingFileCount]);

  // Extract unique chargers, channels, years, months present in chargingFiles
  const availableChargers = useMemo(() => {
    const set = new Set<string>();
    for (const f of dataset.chargingFiles) set.add(f.chargerId);
    return Array.from(set).sort();
  }, [dataset.chargingFiles]);

  const availableChannels = useMemo(() => {
    const set = new Set<string>();
    for (const f of dataset.chargingFiles) {
      if (chargerFilter !== 'ALL' && f.chargerId !== chargerFilter) continue;
      set.add(f.channel);
    }
    return Array.from(set).sort();
  }, [dataset.chargingFiles, chargerFilter]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const f of dataset.chargingFiles) {
      if (chargerFilter !== 'ALL' && f.chargerId !== chargerFilter) continue;
      if (channelFilter !== 'ALL' && f.channel !== channelFilter) continue;
      if (f.year) set.add(f.year);
    }
    return Array.from(set).sort();
  }, [dataset.chargingFiles, chargerFilter, channelFilter]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const f of dataset.chargingFiles) {
      if (chargerFilter !== 'ALL' && f.chargerId !== chargerFilter) continue;
      if (channelFilter !== 'ALL' && f.channel !== channelFilter) continue;
      if (yearFilter !== 'ALL' && f.year !== yearFilter) continue;
      if (f.month) set.add(f.month);
    }
    return Array.from(set).sort();
  }, [dataset.chargingFiles, chargerFilter, channelFilter, yearFilter]);

  const filteredFiles = useMemo(() => {
    return dataset.chargingFiles
      .filter((f) => {
        if (chargerFilter !== 'ALL' && f.chargerId !== chargerFilter) return false;
        if (channelFilter !== 'ALL' && f.channel !== channelFilter) return false;
        if (yearFilter !== 'ALL' && f.year !== yearFilter) return false;
        if (monthFilter !== 'ALL' && f.month !== monthFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const dateCmp = b.dateKey.localeCompare(a.dateKey);
        if (dateCmp !== 0) return dateCmp;
        const chCmp = a.channel.localeCompare(b.channel);
        if (chCmp !== 0) return chCmp;
        return a.fileName.localeCompare(b.fileName);
      });
  }, [dataset.chargingFiles, chargerFilter, channelFilter, yearFilter, monthFilter]);

  const currentIdx = useMemo(
    () => filteredFiles.findIndex((f) => f.id === selectedFileId),
    [filteredFiles, selectedFileId]
  );

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const target = filteredFiles.find((f) => f.id === e.target.value);
    if (target) {
      onSelectFile(target);
    }
  };

  const handleStep = (delta: number) => {
    if (filteredFiles.length === 0) return;
    if (currentIdx === -1) {
      onSelectFile(filteredFiles[0]);
      return;
    }
    const nextIdx = currentIdx + delta;
    if (nextIdx >= 0 && nextIdx < filteredFiles.length) {
      onSelectFile(filteredFiles[nextIdx]);
    }
  };

  const formatFileOptionLabel = (f: ChargingLogFileRef): string => {
    const totalKwh = f.sessions.reduce((acc, s) => acc + s.dispensedKwh, 0);
    const sessionInfo =
      f.sessions.length > 0
        ? `${f.sessions.length}세션 · ${totalKwh.toFixed(2)}kWh`
        : '세션 없음';
    const prefix = availableChargers.length > 1 ? `${f.chargerId} · ` : '';
    return `${prefix}${f.dateKey || '-'} · ${f.channel} (#${f.connectorId}) · ${f.fileName} (${sessionInfo})`;
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="font-semibold text-slate-900">
            업로드 폴더 ChargingLOG 선택
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono text-slate-600">{dataset.sourceLabel}</span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono tabular-nums text-slate-500">
            {filteredFiles.length} / {dataset.chargingFiles.length}개 파일
          </span>
          {dataset.isSample && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-blue-700 font-medium">
                폴더를 업로드하면 해당 폴더의 모든 충전 파일을 여기서 바로 선택할 수 있습니다
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onTriggerFolderUpload('replace')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderUp className="w-3.5 h-3.5" />
          <span>로그 폴더 업로드</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {/* Charger filter (shown if >1 charger or always compact) */}
        {availableChargers.length > 1 && (
          <select
            value={chargerFilter}
            onChange={(e) => {
              setChargerFilter(e.target.value);
              setChannelFilter('ALL');
              setYearFilter('ALL');
              setMonthFilter('ALL');
            }}
            aria-label="충전기 선택"
            className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="ALL">전체 충전기 ({availableChargers.length})</option>
            {availableChargers.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        )}

        {/* Channel segmented control */}
        <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setChannelFilter('ALL')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              channelFilter === 'ALL'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            전체 채널
          </button>
          {availableChannels.map((ch) => {
            const connNum = ch === 'ch0' ? 1 : ch === 'ch1' ? 2 : ch;
            return (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  channelFilter === ch
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ch} (#{connNum})
              </button>
            );
          })}
        </div>

        {/* Year filter */}
        <select
          value={yearFilter}
          onChange={(e) => {
            setYearFilter(e.target.value);
            setMonthFilter('ALL');
          }}
          aria-label="연도 선택"
          className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        >
          <option value="ALL">전체 연도</option>
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {y}년
            </option>
          ))}
        </select>

        {/* Month filter */}
        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          aria-label="월 선택"
          className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        >
          <option value="ALL">전체 월</option>
          {availableMonths.map((m) => (
            <option key={m} value={m}>
              {m}월
            </option>
          ))}
        </select>

        {/* File Dropdown Selector + Prev/Next Buttons */}
        <div className="flex items-center gap-1.5 flex-1 min-w-[260px]">
          <select
            value={currentIdx !== -1 ? filteredFiles[currentIdx].id : ''}
            onChange={handleSelectChange}
            disabled={filteredFiles.length === 0 || loadingFile}
            aria-label="충전 로그 파일 선택"
            className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 disabled:opacity-50"
          >
            {filteredFiles.length === 0 ? (
              <option value="">조건에 맞는 파일이 없습니다</option>
            ) : (
              <>
                {currentIdx === -1 && (
                  <option value="">-- 업로드된 ChargingLOG 파일 선택 --</option>
                )}
                {filteredFiles.map((f) => (
                  <option key={f.id} value={f.id}>
                    {formatFileOptionLabel(f)}
                  </option>
                ))}
              </>
            )}
          </select>

          <button
            type="button"
            onClick={() => handleStep(-1)}
            disabled={filteredFiles.length === 0 || currentIdx <= 0 || loadingFile}
            title="이전(더 최신) 파일"
            aria-label="이전 파일 선택"
            className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-35 transition-colors cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleStep(1)}
            disabled={
              filteredFiles.length === 0 ||
              (currentIdx !== -1 && currentIdx >= filteredFiles.length - 1) ||
              loadingFile
            }
            title="다음(이전 날짜) 파일"
            aria-label="다음 파일 선택"
            className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-35 transition-colors cursor-pointer shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
