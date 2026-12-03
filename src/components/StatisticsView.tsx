import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, FolderPlus, FolderUp } from 'lucide-react';
import { FolderDataset, FolderUploadProgress } from '../types/folder';
import {
  computeAnalyticsSnapshot,
  formatDurationCompact,
  formatDurationHuman,
} from '../utils/statisticsEngine';
import { FaultFilterPreset } from './FaultAnalyzerView';
import { TrendBarChart } from './StatsCharts';

interface StatisticsViewProps {
  dataset: FolderDataset | null;
  uploadProgress: FolderUploadProgress | null;
  onTriggerFolderUpload: (mode: 'replace' | 'append') => void;
  onDrilldownToFaults: (preset: FaultFilterPreset) => void;
}

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

export const StatisticsView: React.FC<StatisticsViewProps> = ({
  dataset,
  uploadProgress,
  onTriggerFolderUpload,
  onDrilldownToFaults,
}) => {
  const [chargerFilter, setChargerFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [connectorFilter, setConnectorFilter] = useState<string>('ALL');
  const [trendGranularity, setTrendGranularity] = useState<'daily' | 'monthly'>('daily');

  const stats = useMemo(() => {
    if (!dataset) return null;
    return computeAnalyticsSnapshot(dataset, {
      chargerId: chargerFilter,
      year: yearFilter,
      month: monthFilter,
      connectorId: connectorFilter,
    });
  }, [dataset, chargerFilter, yearFilter, monthFilter, connectorFilter]);

  const activeTrends = useMemo(() => {
    if (!stats) return [];
    return trendGranularity === 'daily' ? stats.dailyTrends : stats.monthlyTrends;
  }, [stats, trendGranularity]);

  if (!dataset || !stats) {
    return (
      <div className="bg-white border border-dashed border-slate-300 rounded-xl p-12 text-center space-y-3">
        <p className="text-base font-semibold text-slate-800">
          운영 통계를 표시할 폴더 데이터가 없습니다.
        </p>
        <p className="text-xs text-slate-500">
          FaultLog와 ChargingLOG가 포함된 로그 폴더를 업로드하면 충전 실적, 에러 추이, 다운타임·업타임 통계가 자동 계산됩니다.
        </p>
        <button
          type="button"
          onClick={() => onTriggerFolderUpload('replace')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
        >
          <FolderUp className="w-3.5 h-3.5" />
          <span>로그 폴더 업로드</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            충전 운영 및 에러 신뢰도 통계
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
            <span className="font-mono font-medium text-slate-800">
              {dataset.sourceLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>충전기 {dataset.chargerIds.length}대</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              세션 {stats.totalSessions}건
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              에러 {stats.totalErrorCount}건
            </span>
            {dataset.isSample && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-blue-700 font-medium">
                  샘플 미리보기 (전체 폴더 업로드 시 실제 월별/충전기별 통계 반영)
                </span>
              </>
            )}
          </div>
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
          {!dataset.isSample && (
            <button
              type="button"
              onClick={() => onTriggerFolderUpload('append')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>충전기 폴더 추가</span>
            </button>
          )}
        </div>
      </section>

      {/* Progress Bar */}
      {uploadProgress && uploadProgress.phase !== 'done' && (
        <div className="bg-white border border-blue-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800">
              폴더 데이터 집계 중...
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
        </div>
      )}

      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={chargerFilter}
              onChange={(e) => setChargerFilter(e.target.value)}
              aria-label="충전기 필터"
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800"
            >
              <option value="ALL">전체 충전기 ({dataset.chargerIds.length})</option>
              {dataset.chargerIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>

            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              aria-label="연도 필터"
              className="px-3 py-1.5 text-xs font-mono font-medium bg-white border border-slate-200 rounded-lg text-slate-800"
            >
              <option value="ALL">전체 연도</option>
              {dataset.years.map((y) => (
                <option key={y} value={y}>
                  {y}년
                </option>
              ))}
            </select>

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
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setTrendGranularity('daily')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                trendGranularity === 'daily'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              일별 추이
            </button>
            <button
              type="button"
              onClick={() => setTrendGranularity('monthly')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                trendGranularity === 'monthly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              월별 추이
            </button>
          </div>
        </div>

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

      {/* Primary 4-Column Operations KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">충전 횟수 (정상 / 전체)</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {stats.normalSessions}
            </span>
            <span className="text-sm font-mono tabular-nums text-slate-400">
              / {stats.totalSessions} 회
            </span>
          </div>
          <div className="mt-1.5 text-xs font-mono tabular-nums text-emerald-700">
            정상 완료율{' '}
            {stats.normalRatePct !== null ? `${stats.normalRatePct.toFixed(1)}%` : '—'}
            {stats.abnormalSessions > 0 && (
              <span className="text-amber-700 ml-1.5">· 이상 {stats.abnormalSessions}건</span>
            )}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">총 충전량 (Dispensed)</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {stats.totalDispensedKwh.toFixed(2)}
            </span>
            <span className="text-xs font-mono text-slate-500">kWh</span>
          </div>
          <div className="mt-1.5 text-xs font-mono tabular-nums text-slate-500">
            세션 평균 {stats.avgDispensedKwh !== null ? `${stats.avgDispensedKwh.toFixed(2)} kWh` : '—'} ·
            최대 {stats.peakPowerKw !== null ? `${stats.peakPowerKw.toFixed(1)} kW` : '—'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">전체 충전 시간</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {stats.totalChargingHours.toFixed(2)}
            </span>
            <span className="text-xs font-mono text-slate-500">시간</span>
          </div>
          <div className="mt-1.5 text-xs font-mono tabular-nums text-slate-500">
            일평균{' '}
            {stats.avgDailyChargingHours !== null
              ? `${stats.avgDailyChargingHours.toFixed(2)}h/일`
              : '—'}{' '}
            · 월평균{' '}
            {stats.avgMonthlyChargingHours !== null
              ? `${stats.avgMonthlyChargingHours.toFixed(2)}h/월`
              : '—'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">총 에러 건수 · 지속 고장</div>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold font-mono tabular-nums text-rose-700">
              {stats.totalErrorCount}
            </span>
            <span className="text-xs font-mono text-slate-500">건</span>
            <span className="text-xs font-mono text-slate-400">·</span>
            <span className="text-sm font-mono tabular-nums font-semibold text-amber-700">
              지속 고장 {stats.persistentFaultChargers.length}채널
            </span>
          </div>
          <div className="mt-1.5 text-xs font-mono tabular-nums text-slate-500">
            코드 {stats.uniqueErrorCodeCount}종 · 발생일 {stats.errorDaysCount}일 · NoError{' '}
            {stats.totalNoErrorCount}건
          </div>
        </div>
      </section>

      {/* Overall Downtime & Uptime Reliability Strip (Operational + NoError side-by-side) */}
      <section className="grid grid-cols-1 lg:grid-cols-2 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        {/* Overall Downtime */}
        <div className="p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-600">
              전체 평균 다운타임 (에러 발생 → 정상 충전 복구)
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              측정 {stats.overallOperationalDowntime.count}건
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div className="text-2xl font-semibold font-mono tabular-nums text-rose-700">
              {formatDurationHuman(stats.overallOperationalDowntime.avgMs)}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500">
              최소 {formatDurationCompact(stats.overallOperationalDowntime.minMs)} · 최대{' '}
              {formatDurationCompact(stats.overallOperationalDowntime.maxMs)}
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>병행 지표 · FaultLog NoError 복구 평균</span>
            <span className="font-mono tabular-nums font-medium text-slate-800">
              {formatDurationHuman(stats.overallNoErrorRecovery.avgMs)}{' '}
              <span className="text-slate-400 font-normal">
                ({stats.overallNoErrorRecovery.count}건)
              </span>
            </span>
          </div>
        </div>

        {/* Overall Uptime */}
        <div className="p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-600">
              전체 평균 업타임 (정상 충전 → 다음 에러 발생)
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              측정 {stats.overallOperationalUptime.count}건
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-700">
              {formatDurationHuman(stats.overallOperationalUptime.avgMs)}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500">
              최소 {formatDurationCompact(stats.overallOperationalUptime.minMs)} · 최대{' '}
              {formatDurationCompact(stats.overallOperationalUptime.maxMs)}
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>병행 지표 · FaultLog NoError 이후 무고장 유지 평균</span>
            <span className="font-mono tabular-nums font-medium text-slate-800">
              {formatDurationHuman(stats.overallNoErrorUptime.avgMs)}{' '}
              <span className="text-slate-400 font-normal">
                ({stats.overallNoErrorUptime.count}건)
              </span>
            </span>
          </div>
        </div>
      </section>

      {/* Trends Row: Charging Hours/Energy + Error Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <TrendBarChart
          title={
            trendGranularity === 'daily'
              ? '일별 충전 시간 및 충전량 추이'
              : '월별 충전 시간 및 충전량 추이'
          }
          subtitle="막대: 충전 시간(시간) · 실선: 공급 전력량(kWh)"
          buckets={activeTrends}
          mode="charging"
          height={250}
        />
        <TrendBarChart
          title={
            trendGranularity === 'daily' ? '일별 에러 발생 추이' : '월별 에러 발생 추이'
          }
          subtitle="막대에 마우스를 올리면 기간별 건수 및 최다 에러 코드가 표시됩니다."
          buckets={activeTrends}
          mode="faults"
          height={250}
        />
      </div>

      {/* Persistent Fault Chargers Diagnostic Panel */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 tracking-tight">
              지속 고장 충전기 진단
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              최종 상태가 미복구(Faulted)이거나 동일 에러 코드가 3회 이상 반복 발생한 충전기·커넥터 목록입니다.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-rose-700">
            대상 {stats.persistentFaultChargers.length}건
          </span>
        </div>

        {stats.persistentFaultChargers.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-emerald-700 font-medium">
            현재 필터 기간 내 지속 고장 기준(미복구 Faulted 또는 동일 에러 3회 이상 반복)에 해당하는 충전기가 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                <tr>
                  <th className="py-2.5 px-5 whitespace-nowrap">충전기 · 커넥터</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">지속 고장 판별 사유</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">주요 에러 코드 / 내용</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-right">총 에러</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-right">최근 발생 시각</th>
                  <th className="py-2.5 px-5 whitespace-nowrap text-right">연동 분석</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {stats.persistentFaultChargers.map((item) => (
                  <tr key={item.key} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {item.chargerId} · #{item.connectorId} ({item.channel})
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 text-rose-700 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.reasons.join(' · ')}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-mono font-semibold text-slate-900 mr-1.5">
                        [{item.primaryErrorCode}]
                      </span>
                      <span className="text-slate-700">{item.primaryErrorMessage}</span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right font-semibold text-rose-700 whitespace-nowrap">
                      {item.totalErrorCount}건
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                      {item.lastEventLabel}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          onDrilldownToFaults({
                            chargerId: item.chargerId,
                            connectorId: String(item.connectorId),
                            errorCode: item.primaryErrorCode,
                            year: yearFilter,
                            month: monthFilter,
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        <span>폴트 이력 보기</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Error Code Share & Breakdown */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 tracking-tight">
              에러 코드별 비중 및 발생 현황
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              에러 코드를 클릭하면 폴트 분석 탭에서 해당 코드의 발생 이력과 충전 로그를 바로 확인할 수 있습니다.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            총 {stats.uniqueErrorCodeCount}종 · {stats.totalErrorCount}건
          </span>
        </div>

        {stats.errorCodeStats.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            집계된 에러 코드가 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                <tr>
                  <th className="py-2.5 px-5 whitespace-nowrap">에러 코드</th>
                  <th className="py-2.5 px-3">에러 내용</th>
                  <th className="py-2.5 px-3 w-52">비중 (%)</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-right">건수</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">영향 충전기/커넥터</th>
                  <th className="py-2.5 px-5 whitespace-nowrap text-right">최근 발생</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {stats.errorCodeStats.map((ec) => (
                  <tr
                    key={ec.errorCode}
                    onClick={() =>
                      onDrilldownToFaults({
                        chargerId: chargerFilter,
                        connectorId: connectorFilter,
                        errorCode: ec.errorCode,
                        year: yearFilter,
                        month: monthFilter,
                      })
                    }
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-5 font-mono font-semibold text-rose-700 whitespace-nowrap">
                      [{ec.errorCode}]
                    </td>
                    <td className="py-3 px-3 text-slate-800 font-medium">
                      {ec.errorMessage}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-rose-600 rounded-full"
                            style={{ width: `${Math.max(3, ec.sharePct)}%` }}
                          />
                        </div>
                        <span className="w-12 text-right font-mono tabular-nums text-slate-700">
                          {ec.sharePct.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                      {ec.count}건
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                      {ec.affectedConnectors.join(', ')}
                    </td>
                    <td className="py-3 px-5 font-mono tabular-nums text-right text-slate-500 whitespace-nowrap">
                      {ec.lastOccurredLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Per-Charger & Connector Reliability Table (Downtime & Uptime Breakdown) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 tracking-tight">
              충전기·커넥터별 운영 실적 및 다운타임 / 업타임
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              각 충전기·커넥터의 충전 기준 다운타임/업타임과 FaultLog NoError 기준 수치를 병행 비교합니다.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {stats.chargerReliability.length}개 채널
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
              <tr>
                <th className="py-2.5 px-5 whitespace-nowrap">충전기 · 커넥터</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">정상 / 전체 충전</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">충전량 (kWh)</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">충전 시간</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">에러</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">
                  평균 다운타임 (충전 기준)
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">
                  NoError 복구 평균
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">
                  평균 업타임 (충전 기준)
                </th>
                <th className="py-2.5 px-5 whitespace-nowrap text-right">
                  NoError 유지 평균
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {stats.chargerReliability.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    표시할 충전기별 신뢰도 데이터가 없습니다.
                  </td>
                </tr>
              ) : (
                stats.chargerReliability.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {row.chargerId} · #{row.connectorId} ({row.channel})
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                      <span className="text-emerald-700 font-semibold">
                        {row.normalSessionCount}
                      </span>
                      <span className="text-slate-400"> / {row.sessionCount}</span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                      {row.dispensedKwh.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                      {row.chargingHours.toFixed(2)}h
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right font-semibold text-rose-700 whitespace-nowrap">
                      {row.faultCount}건
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right text-rose-700 font-medium whitespace-nowrap">
                      {formatDurationCompact(row.operationalDowntime.avgMs)}
                      {row.operationalDowntime.count > 0 && (
                        <span className="text-[11px] text-slate-400 ml-1">
                          ({row.operationalDowntime.count})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {formatDurationCompact(row.noErrorRecovery.avgMs)}
                      {row.noErrorRecovery.count > 0 && (
                        <span className="text-[11px] text-slate-400 ml-1">
                          ({row.noErrorRecovery.count})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-right text-emerald-700 font-medium whitespace-nowrap">
                      {formatDurationCompact(row.operationalUptime.avgMs)}
                      {row.operationalUptime.count > 0 && (
                        <span className="text-[11px] text-slate-400 ml-1">
                          ({row.operationalUptime.count})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {formatDurationCompact(row.noErrorUptime.avgMs)}
                      {row.noErrorUptime.count > 0 && (
                        <span className="text-[11px] text-slate-400 ml-1">
                          ({row.noErrorUptime.count})
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
