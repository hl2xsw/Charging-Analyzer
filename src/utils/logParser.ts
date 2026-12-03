import {
  ChargingDataPoint,
  LogEntry,
  LogEventType,
  ParsedLogResult,
  SessionSummary,
} from '../types/charging';

const LINE_REGEX = /^\[([^\]]+)\]\[([^\]]+)\]\s*(.*)$/;

function parseTimestamp(raw: string): {
  ms: number;
  timeLabel: string;
  timeShort: string;
  dateLabel: string;
} {
  // Supports "2026-11-26 18:17:26.783" or ISO strings
  const normalized = raw.trim().replace(' ', 'T');
  const parsed = Date.parse(normalized);
  const parts = raw.trim().split(/\s+/);
  const datePart = parts[0] ?? '';
  const timePart = parts[1] ?? raw.trim();
  const timeNoMs = timePart.split('.')[0] ?? timePart;
  const timeShort = timeNoMs.slice(0, 5);

  return {
    ms: Number.isNaN(parsed) ? 0 : parsed,
    timeLabel: timeNoMs,
    timeShort,
    dateLabel: datePart,
  };
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0초';
  const totalSec = Math.round(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}시간 ${mins}분 ${secs}초`;
  }
  if (mins > 0) {
    return `${mins}분 ${secs}초`;
  }
  return `${secs}초`;
}

export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `+${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `+${pad(mins)}:${pad(secs)}`;
}

function normalizeEventType(tag: string): LogEventType {
  const upper = tag.trim().toUpperCase();
  if (
    upper === 'RUN_CHECK' ||
    upper === 'CHARGE_SCENE' ||
    upper === 'START' ||
    upper === 'CHARGING' ||
    upper === 'FINISH'
  ) {
    return upper;
  }
  return 'OTHER';
}

function parseNumber(val: string | undefined): number | null {
  if (!val) return null;
  const match = val.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function parseTemperature(val: string | undefined): {
  c: number | null;
  f: number | null;
} {
  if (!val) return { c: null, f: null };
  // Format like "50 ℉ (10 ℃)" or "51.8 F (11 C)"
  const fAndC = val.match(
    /(-?\d+(?:\.\d+)?)\s*(?:℉|°F|F)\s*\(\s*(-?\d+(?:\.\d+)?)\s*(?:℃|°C|C)\s*\)/i
  );
  if (fAndC) {
    return {
      f: Number(fAndC[1]),
      c: Number(fAndC[2]),
    };
  }
  // Format like "10 ℃ (50 ℉)"
  const cAndF = val.match(
    /(-?\d+(?:\.\d+)?)\s*(?:℃|°C|C)\s*\(\s*(-?\d+(?:\.\d+)?)\s*(?:℉|°F|F)\s*\)/i
  );
  if (cAndF) {
    return {
      c: Number(cAndF[1]),
      f: Number(cAndF[2]),
    };
  }
  // Celsius only
  const cOnly = val.match(/(-?\d+(?:\.\d+)?)\s*(?:℃|°C|C)/i);
  if (cOnly) {
    const c = Number(cOnly[1]);
    return { c, f: Number(((c * 9) / 5 + 32).toFixed(1)) };
  }
  // Fahrenheit only
  const fOnly = val.match(/(-?\d+(?:\.\d+)?)\s*(?:℉|°F|F)/i);
  if (fOnly) {
    const f = Number(fOnly[1]);
    return { f, c: Number((((f - 32) * 5) / 9).toFixed(1)) };
  }
  const fallback = parseNumber(val);
  return { c: fallback, f: fallback !== null ? Number(((fallback * 9) / 5 + 32).toFixed(1)) : null };
}

function parsePowerLimitKw(val: string | undefined): number | null {
  if (!val || /none|null|n\/a/i.test(val)) return null;
  const num = parseNumber(val);
  if (num === null) return null;
  if (/kw/i.test(val)) return num;
  if (/w/i.test(val)) return Number((num / 1000).toFixed(2));
  return num > 1000 ? Number((num / 1000).toFixed(2)) : num;
}

function parseCost(val: string | undefined): {
  amount: number | null;
  currency: string;
} {
  if (!val) return { amount: null, currency: '$' };
  let currency = '$';
  if (val.includes('₩') || /krw/i.test(val)) currency = '₩';
  else if (val.includes('€') || /eur/i.test(val)) currency = '€';
  else if (val.includes('¥')) currency = '¥';
  else if (val.includes('$') || /usd/i.test(val)) currency = '$';
  return { amount: parseNumber(val), currency };
}

function parseKeyValues(body: string): Record<string, string> {
  const map: Record<string, string> = {};
  const segments = body.split('|');
  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const value = trimmed.slice(colonIdx + 1).trim();
    if (key) {
      map[key] = value;
    }
  }
  return map;
}

function summarizeEntry(eventType: LogEventType, body: string, kv: Record<string, string>): string {
  if (eventType === 'CHARGING') {
    const parts: string[] = [];
    if (kv['output power']) parts.push(`출력 ${kv['output power']}`);
    if (kv['soc']) parts.push(`SoC ${kv['soc']}`);
    if (kv['output voltage'] && kv['output current']) {
      parts.push(`${kv['output voltage']} / ${kv['output current']}`);
    }
    if (kv['dispensed']) parts.push(`충전량 ${kv['dispensed']}`);
    return parts.join(' · ') || body;
  }
  if (eventType === 'START') {
    const tx = kv['transactionid'] ? `Tx #${kv['transactionid']}` : '';
    const conn = kv['connectorid'] ? `Connector #${kv['connectorid']}` : '';
    const acc = kv['accumulated amount of power'] ? `누적 ${kv['accumulated amount of power']}` : '';
    return ['충전 시작', conn, tx, acc].filter(Boolean).join(' · ');
  }
  if (eventType === 'FINISH') {
    const disp = kv['dispensed'] ? `총 충전량 ${kv['dispensed']}` : '';
    const cost = kv['charging cost'] ? `요금 ${kv['charging cost']}` : '';
    const tx = kv['transactionid'] ? `Tx #${kv['transactionid']}` : '';
    return ['충전 완료', disp, cost, tx].filter(Boolean).join(' · ');
  }
  return body;
}

export function parseChargingLog(text: string, fileName: string): ParsedLogResult {
  const rawLines = text.split(/\r?\n/);
  const chargingPoints: ChargingDataPoint[] = [];
  const allEntries: LogEntry[] = [];

  interface SessionAccumulator {
    sessionIndex: number;
    connectorId: string;
    transactionId: string;
    dualCharging: string;
    dateLabel: string;
    startTimeRaw: string;
    endTimeRaw: string;
    startMs: number | null;
    endMs: number | null;
    startAccumulatedKwh: number | null;
    endAccumulatedKwh: number | null;
    finishDispensedKwh: number | null;
    finishCost: number | null;
    costCurrency: string;
    points: ChargingDataPoint[];
  }

  const sessionMap = new Map<number, SessionAccumulator>();
  const ensureSession = (idx: number): SessionAccumulator => {
    let s = sessionMap.get(idx);
    if (!s) {
      s = {
        sessionIndex: idx,
        connectorId: '-',
        transactionId: '-',
        dualCharging: 'N',
        dateLabel: '',
        startTimeRaw: '',
        endTimeRaw: '',
        startMs: null,
        endMs: null,
        startAccumulatedKwh: null,
        endAccumulatedKwh: null,
        finishDispensedKwh: null,
        finishCost: null,
        costCurrency: '$',
        points: [],
      };
      sessionMap.set(idx, s);
    }
    return s;
  };

  let currentSessionIdx = 0;
  let currentHasFinished = false;
  let currentHasStartedOrCharged = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;

    const match = line.match(LINE_REGEX);
    if (!match) continue;

    const [, timestampRaw, eventTag, body] = match;
    const eventType = normalizeEventType(eventTag);
    const ts = parseTimestamp(timestampRaw);
    const kv = parseKeyValues(body);

    if (eventType === 'START' && (currentHasFinished || currentHasStartedOrCharged)) {
      currentSessionIdx += 1;
      currentHasFinished = false;
      currentHasStartedOrCharged = false;
    }

    const session = ensureSession(currentSessionIdx);
    if (!session.dateLabel && ts.dateLabel) {
      session.dateLabel = ts.dateLabel;
    }

    if (kv['connectorid']) session.connectorId = kv['connectorid'];
    if (kv['transactionid']) session.transactionId = kv['transactionid'];
    if (kv['dual charging']) session.dualCharging = kv['dual charging'];

    if (eventType === 'START') {
      currentHasStartedOrCharged = true;
      session.startTimeRaw = timestampRaw;
      session.startMs = ts.ms;
      session.startAccumulatedKwh = parseNumber(kv['accumulated amount of power']);
    }

    if (eventType === 'FINISH') {
      currentHasFinished = true;
      session.endTimeRaw = timestampRaw;
      session.endMs = ts.ms;
      session.endAccumulatedKwh = parseNumber(kv['accumulated amount of power']);
      session.finishDispensedKwh = parseNumber(kv['dispensed']);
      const costParsed = parseCost(kv['charging cost']);
      if (costParsed.amount !== null) {
        session.finishCost = costParsed.amount;
        session.costCurrency = costParsed.currency;
      }

      // Parse explicit range in FINISH body like "2026-11-26 18:16:51.677 - 2026-11-26 18:48:22.855"
      const firstSeg = body.split('|')[0]?.trim() ?? '';
      const rangeMatch = firstSeg.match(
        /^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/
      );
      if (rangeMatch) {
        const rangeStart = parseTimestamp(rangeMatch[1]);
        const rangeEnd = parseTimestamp(rangeMatch[2]);
        if (rangeStart.ms) {
          session.startMs = rangeStart.ms;
          session.startTimeRaw = rangeMatch[1];
        }
        if (rangeEnd.ms) {
          session.endMs = rangeEnd.ms;
          session.endTimeRaw = rangeMatch[2];
        }
      }
    }

    let chargingPointIndex: number | null = null;

    if (eventType === 'CHARGING') {
      currentHasStartedOrCharged = true;
      const baseMs =
        session.startMs ??
        (session.points.length > 0 ? session.points[0].timestampMs : ts.ms);
      const elapsedSeconds =
        baseMs && ts.ms ? Math.max(0, Math.round((ts.ms - baseMs) / 1000)) : session.points.length * 30;

      const tempP = parseTemperature(kv['connector temperature p']);
      const tempN = parseTemperature(kv['connector temperature n']);
      const indoorN = parseTemperature(kv['indoor temperature n']);
      const costParsed = parseCost(kv['charging cost']);
      const smartLimitRaw = kv['smart charging limit'] ?? null;

      if (costParsed.amount !== null) {
        session.costCurrency = costParsed.currency;
      }

      const point: ChargingDataPoint = {
        index: chargingPoints.length,
        lineNumber: i + 1,
        sessionIndex: currentSessionIdx,
        timestampMs: ts.ms,
        timestampRaw,
        timeLabel: ts.timeLabel,
        timeShort: ts.timeShort,
        elapsedSeconds,
        elapsedLabel: formatElapsed(elapsedSeconds),
        eventType,
        rawLine: line,
        accumulatedPowerKwh: parseNumber(kv['accumulated amount of power']),
        soc: parseNumber(kv['soc']),
        targetVoltageV: parseNumber(kv['target voltage']),
        targetCurrentA: parseNumber(kv['target current']),
        outputVoltageV: parseNumber(kv['output voltage']),
        outputCurrentA: parseNumber(kv['output current']),
        outputPowerKw: parseNumber(kv['output power']),
        dispensedKwh: parseNumber(kv['dispensed']),
        chargingCost: costParsed.amount,
        costCurrency: costParsed.currency,
        smartChargingLimitKw: parsePowerLimitKw(smartLimitRaw ?? undefined),
        smartChargingLimitRaw: smartLimitRaw,
        connectorTempPC: tempP.c,
        connectorTempPF: tempP.f,
        connectorTempNC: tempN.c,
        connectorTempNF: tempN.f,
        indoorTempNC: indoorN.c,
        indoorTempNF: indoorN.f,
        dualCharging: kv['dual charging'] ?? session.dualCharging,
        connectorId: session.connectorId,
        transactionId: session.transactionId,
      };

      chargingPointIndex = chargingPoints.length;
      chargingPoints.push(point);
      session.points.push(point);
    }

    allEntries.push({
      lineNumber: i + 1,
      sessionIndex: currentSessionIdx,
      timestampMs: ts.ms,
      timestampRaw,
      timeLabel: ts.timeLabel,
      eventType,
      eventTag: eventTag.trim(),
      summary: summarizeEntry(eventType, body, kv),
      rawLine: line,
      chargingPointIndex,
    });
  }

  const sessions: SessionSummary[] = Array.from(sessionMap.values())
    .filter((s) => s.points.length > 0 || s.startMs !== null)
    .map((s) => {
      const pts = s.points;
      const powers = pts.map((p) => p.outputPowerKw).filter((v): v is number => v !== null);
      const socs = pts.map((p) => p.soc).filter((v): v is number => v !== null);
      const voltages = pts.map((p) => p.outputVoltageV).filter((v): v is number => v !== null);
      const targetVoltages = pts.map((p) => p.targetVoltageV).filter((v): v is number => v !== null);
      const currents = pts.map((p) => p.outputCurrentA).filter((v): v is number => v !== null);
      const tempPCs = pts.map((p) => p.connectorTempPC).filter((v): v is number => v !== null);
      const tempPFs = pts.map((p) => p.connectorTempPF).filter((v): v is number => v !== null);
      const dispensedList = pts.map((p) => p.dispensedKwh).filter((v): v is number => v !== null);
      const costs = pts.map((p) => p.chargingCost).filter((v): v is number => v !== null);
      const smartLimits = pts
        .map((p) => p.smartChargingLimitKw)
        .filter((v): v is number => v !== null);

      const firstPt = pts[0];
      const lastPt = pts[pts.length - 1];

      const startMs = s.startMs ?? firstPt?.timestampMs ?? 0;
      const endMs = s.endMs ?? lastPt?.timestampMs ?? startMs;
      const durationMs = Math.max(0, endMs - startMs);

      const startTimeRaw = s.startTimeRaw || firstPt?.timestampRaw || '';
      const endTimeRaw = s.endTimeRaw || lastPt?.timestampRaw || '';
      const startTimeLabel = startTimeRaw ? parseTimestamp(startTimeRaw).timeLabel : '-';
      const endTimeLabel = endTimeRaw ? parseTimestamp(endTimeRaw).timeLabel : '-';

      const startSoc = socs.length > 0 ? socs[0] : null;
      const endSoc = socs.length > 0 ? socs[socs.length - 1] : null;

      return {
        sessionIndex: s.sessionIndex,
        connectorId: s.connectorId,
        transactionId: s.transactionId,
        dualCharging: s.dualCharging,
        dateLabel: s.dateLabel || (firstPt ? parseTimestamp(firstPt.timestampRaw).dateLabel : '-'),
        startTimeRaw,
        endTimeRaw,
        startTimeLabel,
        endTimeLabel,
        durationMs,
        durationLabel: formatDuration(durationMs),
        sampleCount: pts.length,
        startSoc,
        endSoc,
        deltaSoc: startSoc !== null && endSoc !== null ? endSoc - startSoc : null,
        peakPowerKw: powers.length > 0 ? Math.max(...powers) : null,
        minPowerKw: powers.length > 0 ? Math.min(...powers) : null,
        avgPowerKw:
          powers.length > 0
            ? powers.reduce((acc, v) => acc + v, 0) / powers.length
            : null,
        maxVoltageV: voltages.length > 0 ? Math.max(...voltages) : null,
        minVoltageV: voltages.length > 0 ? Math.min(...voltages) : null,
        targetVoltageV: targetVoltages.length > 0 ? targetVoltages[targetVoltages.length - 1] : null,
        maxCurrentA: currents.length > 0 ? Math.max(...currents) : null,
        minCurrentA: currents.length > 0 ? Math.min(...currents) : null,
        avgCurrentA:
          currents.length > 0
            ? currents.reduce((acc, v) => acc + v, 0) / currents.length
            : null,
        maxTempPC: tempPCs.length > 0 ? Math.max(...tempPCs) : null,
        maxTempPF: tempPFs.length > 0 ? Math.max(...tempPFs) : null,
        totalDispensedKwh:
          s.finishDispensedKwh ??
          (dispensedList.length > 0 ? dispensedList[dispensedList.length - 1] : null),
        totalCost:
          s.finishCost ?? (costs.length > 0 ? costs[costs.length - 1] : null),
        costCurrency: s.costCurrency,
        smartLimitKw: smartLimits.length > 0 ? Math.max(...smartLimits) : null,
        startAccumulatedKwh:
          s.startAccumulatedKwh ?? firstPt?.accumulatedPowerKwh ?? null,
        endAccumulatedKwh:
          s.endAccumulatedKwh ?? lastPt?.accumulatedPowerKwh ?? null,
      };
    });

  return {
    fileName,
    totalLines: rawLines.filter((l) => l.trim().length > 0).length,
    chargingPoints,
    allEntries,
    sessions,
  };
}

export function exportTelemetryToCsv(points: ChargingDataPoint[], baseName: string): void {
  const headers = [
    'Timestamp',
    'Elapsed (s)',
    'SoC (%)',
    'Output Power (kW)',
    'Output Voltage (V)',
    'Target Voltage (V)',
    'Output Current (A)',
    'Target Current (A)',
    'Connector Temp P (C)',
    'Connector Temp N (C)',
    'Indoor Temp N (C)',
    'Dispensed (kWh)',
    'Charging Cost',
    'Accumulated Power (kWh)',
    'Smart Charging Limit',
  ];

  const rows = points.map((p) => [
    p.timestampRaw,
    p.elapsedSeconds,
    p.soc ?? '',
    p.outputPowerKw ?? '',
    p.outputVoltageV ?? '',
    p.targetVoltageV ?? '',
    p.outputCurrentA ?? '',
    p.targetCurrentA ?? '',
    p.connectorTempPC ?? '',
    p.connectorTempNC ?? '',
    p.indoorTempNC ?? '',
    p.dispensedKwh ?? '',
    p.chargingCost ?? '',
    p.accumulatedPowerKwh ?? '',
    p.smartChargingLimitRaw ?? '',
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.join(','), ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))].join(
      '\n'
    );

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const cleanName = baseName.replace(/\.[^.]+$/, '');
  link.href = url;
  link.download = `${cleanName}_telemetry.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
