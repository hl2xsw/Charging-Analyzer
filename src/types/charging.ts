export type LogEventType =
  | 'RUN_CHECK'
  | 'CHARGE_SCENE'
  | 'START'
  | 'CHARGING'
  | 'FINISH'
  | 'OTHER';

export interface ChargingDataPoint {
  index: number;
  lineNumber: number;
  sessionIndex: number;
  timestampMs: number;
  timestampRaw: string;
  timeLabel: string; // HH:mm:ss
  timeShort: string; // HH:mm
  elapsedSeconds: number;
  elapsedLabel: string; // +MM:SS
  eventType: LogEventType;
  rawLine: string;

  // Core electrical & energy telemetry
  accumulatedPowerKwh: number | null;
  soc: number | null;
  targetVoltageV: number | null;
  targetCurrentA: number | null;
  outputVoltageV: number | null;
  outputCurrentA: number | null;
  outputPowerKw: number | null;
  dispensedKwh: number | null;
  chargingCost: number | null;
  costCurrency: string;
  smartChargingLimitKw: number | null;
  smartChargingLimitRaw: string | null;

  // Thermal telemetry
  connectorTempPC: number | null;
  connectorTempPF: number | null;
  connectorTempNC: number | null;
  connectorTempNF: number | null;
  indoorTempNC: number | null;
  indoorTempNF: number | null;

  // Metadata
  dualCharging: string | null;
  connectorId: string | null;
  transactionId: string | null;
}

export interface LogEntry {
  lineNumber: number;
  sessionIndex: number;
  timestampMs: number;
  timestampRaw: string;
  timeLabel: string;
  eventType: LogEventType;
  eventTag: string;
  summary: string;
  rawLine: string;
  chargingPointIndex: number | null;
}

export interface SessionSummary {
  sessionIndex: number;
  connectorId: string;
  transactionId: string;
  dualCharging: string;
  dateLabel: string;
  startTimeRaw: string;
  endTimeRaw: string;
  startTimeLabel: string;
  endTimeLabel: string;
  durationMs: number;
  durationLabel: string;
  sampleCount: number;
  startSoc: number | null;
  endSoc: number | null;
  deltaSoc: number | null;
  peakPowerKw: number | null;
  avgPowerKw: number | null;
  minPowerKw: number | null;
  maxVoltageV: number | null;
  minVoltageV: number | null;
  targetVoltageV: number | null;
  maxCurrentA: number | null;
  minCurrentA: number | null;
  avgCurrentA: number | null;
  maxTempPC: number | null;
  maxTempPF: number | null;
  totalDispensedKwh: number | null;
  totalCost: number | null;
  costCurrency: string;
  smartLimitKw: number | null;
  startAccumulatedKwh: number | null;
  endAccumulatedKwh: number | null;
}

export interface ParsedLogResult {
  fileName: string;
  totalLines: number;
  chargingPoints: ChargingDataPoint[];
  allEntries: LogEntry[];
  sessions: SessionSummary[];
}

export type MetricKey =
  | 'outputPowerKw'
  | 'soc'
  | 'outputVoltageV'
  | 'targetVoltageV'
  | 'outputCurrentA'
  | 'targetCurrentA'
  | 'connectorTempPC'
  | 'connectorTempPF'
  | 'connectorTempNC'
  | 'connectorTempNF'
  | 'indoorTempNC'
  | 'indoorTempNF'
  | 'dispensedKwh'
  | 'chargingCost';

export interface SeriesConfig {
  key: MetricKey;
  label: string;
  shortLabel: string;
  unit: string;
  color: string;
  axis: 'left' | 'right';
  dashed?: boolean;
  areaFill?: boolean;
  decimals: number;
}
