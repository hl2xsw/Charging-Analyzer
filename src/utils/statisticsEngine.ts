import {
  AnalyticsSnapshot,
  ChargerReliabilityRow,
  ChargingSessionRecord,
  DurationStats,
  ErrorCodeStat,
  FaultEvent,
  FolderDataset,
  PersistentFaultCharger,
  TrendBucket,
} from '../types/folder';
import { connectorIdToChannel } from './folderParser';

export interface AnalyticsFilter {
  chargerId: string; // 'ALL' or specific chargerId
  year: string; // 'ALL' or YYYY
  month: string; // 'ALL' or MM (01..12)
  connectorId: string; // 'ALL' or '1' | '2'
}

export function formatDurationHuman(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.round(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return `${days}일 ${hours}시간 ${mins}분`;
  }
  if (hours > 0) {
    return `${hours}시간 ${mins}분`;
  }
  if (mins > 0) {
    return `${mins}분 ${secs}초`;
  }
  return `${secs}초`;
}

export function formatDurationCompact(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)}초`;
  const totalMin = totalSec / 60;
  if (totalMin < 60) return `${totalMin.toFixed(1)}분`;
  const totalHours = totalMin / 60;
  if (totalHours < 24) return `${totalHours.toFixed(1)}시간`;
  return `${(totalHours / 24).toFixed(1)}일`;
}

function summarizeDurations(values: number[]): DurationStats {
  if (values.length === 0) {
    return { count: 0, avgMs: null, minMs: null, maxMs: null };
  }
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return {
    count: values.length,
    avgMs: sum / values.length,
    minMs: min,
    maxMs: max,
  };
}

function matchesFilter(
  item: { chargerId: string; year: string; month: string; connectorId: number },
  filter: AnalyticsFilter
): boolean {
  if (filter.chargerId !== 'ALL' && item.chargerId !== filter.chargerId) return false;
  if (filter.year !== 'ALL' && item.year !== filter.year) return false;
  if (filter.month !== 'ALL' && item.month !== filter.month) return false;
  if (filter.connectorId !== 'ALL' && String(item.connectorId) !== filter.connectorId) {
    return false;
  }
  return true;
}

export function computeAnalyticsSnapshot(
  dataset: FolderDataset,
  filter: AnalyticsFilter
): AnalyticsSnapshot {
  const faults = dataset.faultEvents
    .filter((e) => matchesFilter(e, filter))
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const sessions = dataset.chargingSessions
    .filter((s) => matchesFilter(s, filter))
    .sort((a, b) => a.startMs - b.startMs);

  const errorEvents = faults.filter((f) => f.isError);
  const noErrorEvents = faults.filter((f) => !f.isError);

  // Charging metrics
  const totalSessions = sessions.length;
  const normalSessions = sessions.filter((s) => s.isNormal).length;
  const abnormalSessions = totalSessions - normalSessions;
  const normalRatePct = totalSessions > 0 ? (normalSessions / totalSessions) * 100 : null;

  let totalDispensedKwh = 0;
  let totalDurationMs = 0;
  let totalChargingCost = 0;
  let costCurrency = '$';
  const chargingDays = new Set<string>();
  const chargingMonths = new Set<string>();
  const avgPowers: number[] = [];
  const peakPowers: number[] = [];

  for (const s of sessions) {
    totalDispensedKwh += s.dispensedKwh;
    totalDurationMs += s.durationMs;
    totalChargingCost += s.chargingCost;
    if (s.costCurrency) costCurrency = s.costCurrency;
    if (s.dateKey) chargingDays.add(s.dateKey);
    if (s.year && s.month) chargingMonths.add(`${s.year}-${s.month}`);
    if (s.avgPowerKw !== null) avgPowers.push(s.avgPowerKw);
    if (s.peakPowerKw !== null) peakPowers.push(s.peakPowerKw);
  }

  const totalChargingHours = totalDurationMs / 3_600_000;
  const activeChargingDays = chargingDays.size;
  const avgDailyChargingHours =
    activeChargingDays > 0 ? totalChargingHours / activeChargingDays : null;
  const avgMonthlyChargingHours =
    chargingMonths.size > 0 ? totalChargingHours / chargingMonths.size : null;
  const avgDispensedKwh = totalSessions > 0 ? totalDispensedKwh / totalSessions : null;
  const avgPowerKw =
    avgPowers.length > 0
      ? avgPowers.reduce((a, b) => a + b, 0) / avgPowers.length
      : null;
  const peakPowerKw = peakPowers.length > 0 ? Math.max(...peakPowers) : null;

  // Error code breakdown
  const errorDays = new Set<string>();
  const codeMap = new Map<
    string,
    {
      errorCode: string;
      errorMessage: string;
      count: number;
      chargers: Set<string>;
      connectors: Set<string>;
      lastOccurredMs: number;
      lastOccurredLabel: string;
    }
  >();

  for (const err of errorEvents) {
    if (err.dateKey) errorDays.add(err.dateKey);
    const existing = codeMap.get(err.errorCode);
    if (existing) {
      existing.count += 1;
      existing.chargers.add(err.chargerId);
      existing.connectors.add(`${err.chargerId} #${err.connectorId}`);
      if (err.timestampMs >= existing.lastOccurredMs) {
        existing.lastOccurredMs = err.timestampMs;
        existing.lastOccurredLabel = `${err.dateKey} ${err.timeLabel}`;
      }
    } else {
      codeMap.set(err.errorCode, {
        errorCode: err.errorCode,
        errorMessage: err.errorMessage,
        count: 1,
        chargers: new Set([err.chargerId]),
        connectors: new Set([`${err.chargerId} #${err.connectorId}`]),
        lastOccurredMs: err.timestampMs,
        lastOccurredLabel: `${err.dateKey} ${err.timeLabel}`,
      });
    }
  }

  const totalErrorCount = errorEvents.length;
  const errorCodeStats: ErrorCodeStat[] = Array.from(codeMap.values())
    .map((entry) => ({
      errorCode: entry.errorCode,
      errorMessage: entry.errorMessage,
      count: entry.count,
      sharePct: totalErrorCount > 0 ? (entry.count / totalErrorCount) * 100 : 0,
      affectedChargers: Array.from(entry.chargers).sort(),
      affectedConnectors: Array.from(entry.connectors).sort(),
      lastOccurredMs: entry.lastOccurredMs,
      lastOccurredLabel: entry.lastOccurredLabel,
    }))
    .sort((a, b) => b.count - a.count);

  // Daily & Monthly trends
  const dailyMap = new Map<
    string,
    {
      faultCount: number;
      sessionCount: number;
      normalSessionCount: number;
      dispensedKwh: number;
      durationMs: number;
      codeCounts: Map<string, number>;
    }
  >();

  const monthlyMap = new Map<
    string,
    {
      faultCount: number;
      sessionCount: number;
      normalSessionCount: number;
      dispensedKwh: number;
      durationMs: number;
      codeCounts: Map<string, number>;
    }
  >();

  const ensureBucket = (
    map: Map<
      string,
      {
        faultCount: number;
        sessionCount: number;
        normalSessionCount: number;
        dispensedKwh: number;
        durationMs: number;
        codeCounts: Map<string, number>;
      }
    >,
    key: string
  ) => {
    let b = map.get(key);
    if (!b) {
      b = {
        faultCount: 0,
        sessionCount: 0,
        normalSessionCount: 0,
        dispensedKwh: 0,
        durationMs: 0,
        codeCounts: new Map(),
      };
      map.set(key, b);
    }
    return b;
  };

  for (const err of errorEvents) {
    if (err.dateKey) {
      const db = ensureBucket(dailyMap, err.dateKey);
      db.faultCount += 1;
      db.codeCounts.set(err.errorCode, (db.codeCounts.get(err.errorCode) ?? 0) + 1);
    }
    if (err.year && err.month) {
      const mk = `${err.year}-${err.month}`;
      const mb = ensureBucket(monthlyMap, mk);
      mb.faultCount += 1;
      mb.codeCounts.set(err.errorCode, (mb.codeCounts.get(err.errorCode) ?? 0) + 1);
    }
  }

  for (const s of sessions) {
    if (s.dateKey) {
      const db = ensureBucket(dailyMap, s.dateKey);
      db.sessionCount += 1;
      if (s.isNormal) db.normalSessionCount += 1;
      db.dispensedKwh += s.dispensedKwh;
      db.durationMs += s.durationMs;
    }
    if (s.year && s.month) {
      const mk = `${s.year}-${s.month}`;
      const mb = ensureBucket(monthlyMap, mk);
      mb.sessionCount += 1;
      if (s.isNormal) mb.normalSessionCount += 1;
      mb.dispensedKwh += s.dispensedKwh;
      mb.durationMs += s.durationMs;
    }
  }

  const mapToBuckets = (
    map: Map<
      string,
      {
        faultCount: number;
        sessionCount: number;
        normalSessionCount: number;
        dispensedKwh: number;
        durationMs: number;
        codeCounts: Map<string, number>;
      }
    >,
    isMonthly: boolean
  ): TrendBucket[] =>
    Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, b]) => {
        let topCode: string | null = null;
        let topCount = 0;
        for (const [code, cnt] of b.codeCounts.entries()) {
          if (cnt > topCount) {
            topCount = cnt;
            topCode = code;
          }
        }
        return {
          key,
          label: isMonthly ? key : key.slice(5), // MM-DD for daily, YYYY-MM for monthly
          faultCount: b.faultCount,
          sessionCount: b.sessionCount,
          normalSessionCount: b.normalSessionCount,
          dispensedKwh: Number(b.dispensedKwh.toFixed(3)),
          chargingHours: Number((b.durationMs / 3_600_000).toFixed(2)),
          topErrorCode: topCode,
        };
      });

  const dailyTrends = mapToBuckets(dailyMap, false);
  const monthlyTrends = mapToBuckets(monthlyMap, true);

  // Group per (chargerId, connectorId) for reliability & persistent fault detection
  const groupKeys = new Set<string>();
  const faultsByGroup = new Map<string, FaultEvent[]>();
  const sessionsByGroup = new Map<string, ChargingSessionRecord[]>();

  for (const f of faults) {
    const gk = `${f.chargerId}::${f.connectorId}`;
    groupKeys.add(gk);
    const arr = faultsByGroup.get(gk) ?? [];
    arr.push(f);
    faultsByGroup.set(gk, arr);
  }
  for (const s of sessions) {
    const gk = `${s.chargerId}::${s.connectorId}`;
    groupKeys.add(gk);
    const arr = sessionsByGroup.get(gk) ?? [];
    arr.push(s);
    sessionsByGroup.set(gk, arr);
  }

  const allOperationalDowntimes: number[] = [];
  const allNoErrorRecoveries: number[] = [];
  const allOperationalUptimes: number[] = [];
  const allNoErrorUptimes: number[] = [];

  const chargerReliability: ChargerReliabilityRow[] = [];
  const persistentFaultChargers: PersistentFaultCharger[] = [];

  for (const gk of Array.from(groupKeys).sort()) {
    const [chargerId, connStr] = gk.split('::');
    const connectorId = Number(connStr) || 1;
    const channel = connectorIdToChannel(connectorId);

    const gFaults = (faultsByGroup.get(gk) ?? []).sort((a, b) => a.timestampMs - b.timestampMs);
    const gErrors = gFaults.filter((f) => f.isError);
    const gSessions = (sessionsByGroup.get(gk) ?? []).sort((a, b) => a.startMs - b.startMs);
    const gNormalSessions = gSessions.filter((s) => s.isNormal);

    // 1. Operational Downtime: Error episode start -> earliest subsequent normal charging start
    const opDowntimes: number[] = [];
    let episodeStartMs: number | null = null;
    let sessionCursor = 0;

    for (const err of gErrors) {
      if (episodeStartMs === null) {
        episodeStartMs = err.timestampMs;
      }
      // Check if a normal charging session occurred between episodeStartMs and err.timestampMs
      while (
        sessionCursor < gNormalSessions.length &&
        gNormalSessions[sessionCursor].startMs <= episodeStartMs
      ) {
        sessionCursor += 1;
      }
      if (
        sessionCursor < gNormalSessions.length &&
        gNormalSessions[sessionCursor].startMs < err.timestampMs
      ) {
        // Previous episode recovered before this new error
        const dt = gNormalSessions[sessionCursor].startMs - episodeStartMs;
        if (dt >= 0) {
          opDowntimes.push(dt);
          allOperationalDowntimes.push(dt);
        }
        episodeStartMs = err.timestampMs;
      }
    }
    if (episodeStartMs !== null) {
      const nextNormal = gNormalSessions.find((s) => s.startMs > episodeStartMs!);
      if (nextNormal) {
        const dt = nextNormal.startMs - episodeStartMs;
        if (dt >= 0) {
          opDowntimes.push(dt);
          allOperationalDowntimes.push(dt);
        }
      }
    }

    // 2. NoError Recovery Time & NoError Uptime (from FaultLog transitions)
    const noErrRecoveries: number[] = [];
    const noErrUptimes: number[] = [];
    let activeErrorMs: number | null = null;
    let lastNoErrorMs: number | null = null;

    for (const ev of gFaults) {
      if (ev.isError) {
        if (lastNoErrorMs !== null && ev.timestampMs >= lastNoErrorMs) {
          const ut = ev.timestampMs - lastNoErrorMs;
          noErrUptimes.push(ut);
          allNoErrorUptimes.push(ut);
          lastNoErrorMs = null;
        }
        if (activeErrorMs === null) {
          activeErrorMs = ev.timestampMs;
        }
      } else {
        if (activeErrorMs !== null && ev.timestampMs >= activeErrorMs) {
          const rt = ev.timestampMs - activeErrorMs;
          noErrRecoveries.push(rt);
          allNoErrorRecoveries.push(rt);
          activeErrorMs = null;
        }
        lastNoErrorMs = ev.timestampMs;
      }
    }

    // 3. Operational Uptime: Normal charging session -> earliest subsequent ErrorCode
    // Walk timeline of normal sessions and error events to capture each continuous healthy stretch
    const opUptimes: number[] = [];
    type TimelineItem =
      | { kind: 'normal'; startMs: number; endMs: number }
      | { kind: 'error'; ts: number };
    const timeline: TimelineItem[] = [
      ...gNormalSessions.map((s) => ({
        kind: 'normal' as const,
        startMs: s.startMs,
        endMs: s.endMs || s.startMs,
      })),
      ...gErrors.map((e) => ({ kind: 'error' as const, ts: e.timestampMs })),
    ].sort((a, b) => {
      const ta = a.kind === 'normal' ? a.startMs : a.ts;
      const tb = b.kind === 'normal' ? b.startMs : b.ts;
      return ta - tb;
    });

    let healthyStartMs: number | null = null;
    for (const item of timeline) {
      if (item.kind === 'normal') {
        if (healthyStartMs === null) {
          healthyStartMs = item.startMs;
        }
      } else {
        if (healthyStartMs !== null && item.ts >= healthyStartMs) {
          const ut = item.ts - healthyStartMs;
          opUptimes.push(ut);
          allOperationalUptimes.push(ut);
          healthyStartMs = null;
        }
      }
    }

    const groupDispensed = gSessions.reduce((acc, s) => acc + s.dispensedKwh, 0);
    const groupHours = gSessions.reduce((acc, s) => acc + s.durationMs, 0) / 3_600_000;

    chargerReliability.push({
      key: gk,
      chargerId,
      connectorId,
      channel,
      sessionCount: gSessions.length,
      normalSessionCount: gNormalSessions.length,
      faultCount: gErrors.length,
      dispensedKwh: groupDispensed,
      chargingHours: groupHours,
      operationalDowntime: summarizeDurations(opDowntimes),
      noErrorRecovery: summarizeDurations(noErrRecoveries),
      operationalUptime: summarizeDurations(opUptimes),
      noErrorUptime: summarizeDurations(noErrUptimes),
    });

    // 4. Persistent Fault Charger check (Confirmed Answer #4):
    // Rule A: Last FaultLog event is still Faulted (unresolved)
    // Rule B: Same error code repeated >= 3 times
    if (gFaults.length > 0) {
      const lastEv = gFaults[gFaults.length - 1];
      const isUnresolvedFaulted =
        lastEv.isError || lastEv.curStat.toLowerCase() === 'faulted';

      const perCodeMap = new Map<string, { errorMessage: string; count: number }>();
      for (const err of gErrors) {
        const entry = perCodeMap.get(err.errorCode);
        if (entry) {
          entry.count += 1;
        } else {
          perCodeMap.set(err.errorCode, {
            errorMessage: err.errorMessage,
            count: 1,
          });
        }
      }

      const repeatedCodes = Array.from(perCodeMap.entries())
        .filter(([, info]) => info.count >= 3)
        .map(([errorCode, info]) => ({
          errorCode,
          errorMessage: info.errorMessage,
          count: info.count,
        }))
        .sort((a, b) => b.count - a.count);

      if (isUnresolvedFaulted || repeatedCodes.length > 0) {
        const reasons: string[] = [];
        if (isUnresolvedFaulted) {
          reasons.push('미복구 (최종 상태 Faulted)');
        }
        if (repeatedCodes.length > 0) {
          reasons.push(
            `동일 에러 3회 이상 반복 (${repeatedCodes[0].errorCode} · ${repeatedCodes[0].count}회)`
          );
        }

        const primaryCode =
          repeatedCodes[0]?.errorCode ??
          (lastEv.isError ? lastEv.errorCode : gErrors[gErrors.length - 1]?.errorCode ?? '-');
        const primaryMsg =
          repeatedCodes[0]?.errorMessage ??
          (lastEv.isError
            ? lastEv.errorMessage
            : gErrors[gErrors.length - 1]?.errorMessage ?? '-');

        persistentFaultChargers.push({
          key: gk,
          chargerId,
          connectorId,
          channel,
          isUnresolvedFaulted,
          repeatedCodes,
          totalErrorCount: gErrors.length,
          lastEventMs: lastEv.timestampMs,
          lastEventLabel: `${lastEv.dateKey} ${lastEv.timeLabel}`,
          lastCurStat: lastEv.curStat,
          primaryErrorCode: primaryCode,
          primaryErrorMessage: primaryMsg,
          reasons,
        });
      }
    }
  }

  persistentFaultChargers.sort((a, b) => {
    if (a.isUnresolvedFaulted !== b.isUnresolvedFaulted) {
      return a.isUnresolvedFaulted ? -1 : 1;
    }
    return b.totalErrorCount - a.totalErrorCount;
  });

  return {
    totalSessions,
    normalSessions,
    abnormalSessions,
    normalRatePct,
    totalDispensedKwh,
    avgDispensedKwh,
    totalChargingHours,
    avgDailyChargingHours,
    avgMonthlyChargingHours,
    activeChargingDays,
    totalChargingCost,
    costCurrency,
    avgPowerKw,
    peakPowerKw,
    totalErrorCount,
    totalNoErrorCount: noErrorEvents.length,
    uniqueErrorCodeCount: errorCodeStats.length,
    errorDaysCount: errorDays.size,
    errorCodeStats,
    dailyTrends,
    monthlyTrends,
    persistentFaultChargers,
    overallOperationalDowntime: summarizeDurations(allOperationalDowntimes),
    overallNoErrorRecovery: summarizeDurations(allNoErrorRecoveries),
    overallOperationalUptime: summarizeDurations(allOperationalUptimes),
    overallNoErrorUptime: summarizeDurations(allNoErrorUptimeList(allNoErrorUptimes)),
    chargerReliability,
  };
}

function allNoErrorUptimeList(arr: number[]): number[] {
  return arr;
}

export function exportFaultsToCsv(faults: FaultEvent[], fileNamePrefix: string): void {
  const headers = [
    'Charger ID',
    'Timestamp',
    'Connector ID',
    'Channel',
    'Type',
    'Error Code',
    'Description',
    'UISeq',
    'PreStat',
    'CurStat',
    'Source File',
  ];
  const rows = faults.map((f) => [
    f.chargerId,
    f.timestampRaw,
    f.connectorId,
    f.channel,
    f.isError ? 'ErrorCode' : 'NoError',
    f.errorCode,
    f.errorMessage,
    f.uiSeq,
    f.preStat,
    f.curStat,
    f.sourcePath,
  ]);
  const csv =
    '\uFEFF' +
    [
      headers.join(','),
      ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileNamePrefix}_fault_list.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
