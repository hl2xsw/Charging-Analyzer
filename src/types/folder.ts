import { ParsedLogResult, SessionSummary } from './charging';

export type ChargerChannel = 'ch0' | 'ch1' | string;

export interface FaultEvent {
  id: string;
  chargerId: string;
  sourcePath: string;
  fileName: string;
  lineNumber: number;
  timestampMs: number;
  timestampRaw: string;
  dateKey: string; // YYYY-MM-DD
  year: string; // YYYY
  month: string; // MM (01..12)
  timeLabel: string; // HH:mm:ss
  connectorId: number;
  channel: ChargerChannel; // connectorId 1 -> ch0, 2 -> ch1
  isError: boolean; // true = ErrorCode, false = NoError
  errorCode: string;
  errorMessage: string;
  uiSeq: string;
  preStat: string;
  curStat: string;
  rawLine: string;
}

export interface ChargingSessionRecord {
  id: string;
  chargerId: string;
  connectorId: number;
  channel: ChargerChannel;
  fileId: string;
  fileName: string;
  sourcePath: string;
  dateKey: string; // YYYY-MM-DD
  year: string;
  month: string;
  sessionIndex: number;
  startMs: number;
  endMs: number;
  startTimeLabel: string;
  endTimeLabel: string;
  durationMs: number;
  dispensedKwh: number;
  peakPowerKw: number | null;
  avgPowerKw: number | null;
  chargingCost: number;
  costCurrency: string;
  startSoc: number | null;
  endSoc: number | null;
  hasFinishEvent: boolean;
  isNormal: boolean;
  summary: SessionSummary;
}

export interface ChargingLogFileRef {
  id: string;
  chargerId: string;
  connectorId: number;
  channel: ChargerChannel;
  fileName: string;
  sourcePath: string;
  dateKey: string; // YYYY-MM-DD
  year: string;
  month: string;
  file?: File;
  rawText?: string; // Used for embedded/sample logs or small cached files
  parsedCache?: ParsedLogResult;
  sessions: ChargingSessionRecord[];
}

export interface FolderDataset {
  sourceLabel: string;
  isSample: boolean;
  chargerIds: string[];
  years: string[];
  faultEvents: FaultEvent[];
  chargingFiles: ChargingLogFileRef[];
  chargingSessions: ChargingSessionRecord[];
  totalFilesScanned: number;
  faultFileCount: number;
  chargingFileCount: number;
}

export interface FolderUploadProgress {
  phase: 'scanning' | 'parsing_faults' | 'parsing_charging' | 'done';
  processed: number;
  total: number;
  currentFile: string;
}

export interface ErrorCodeStat {
  errorCode: string;
  errorMessage: string;
  count: number;
  sharePct: number;
  affectedChargers: string[];
  affectedConnectors: string[];
  lastOccurredMs: number;
  lastOccurredLabel: string;
}

export interface TrendBucket {
  key: string; // YYYY-MM-DD or YYYY-MM
  label: string;
  faultCount: number;
  sessionCount: number;
  normalSessionCount: number;
  dispensedKwh: number;
  chargingHours: number;
  topErrorCode: string | null;
}

export interface PersistentFaultCharger {
  key: string; // chargerId::connectorId
  chargerId: string;
  connectorId: number;
  channel: ChargerChannel;
  isUnresolvedFaulted: boolean;
  repeatedCodes: { errorCode: string; errorMessage: string; count: number }[];
  totalErrorCount: number;
  lastEventMs: number;
  lastEventLabel: string;
  lastCurStat: string;
  primaryErrorCode: string;
  primaryErrorMessage: string;
  reasons: string[];
}

export interface DurationStats {
  count: number;
  avgMs: number | null;
  minMs: number | null;
  maxMs: number | null;
}

export interface ChargerReliabilityRow {
  key: string;
  chargerId: string;
  connectorId: number;
  channel: ChargerChannel;
  sessionCount: number;
  normalSessionCount: number;
  faultCount: number;
  dispensedKwh: number;
  chargingHours: number;
  operationalDowntime: DurationStats; // Error -> next normal charging START
  noErrorRecovery: DurationStats; // Error -> next NoError
  operationalUptime: DurationStats; // Normal charging -> next Error
  noErrorUptime: DurationStats; // NoError -> next Error
}

export interface AnalyticsSnapshot {
  // Charging operations
  totalSessions: number;
  normalSessions: number;
  abnormalSessions: number;
  normalRatePct: number | null;
  totalDispensedKwh: number;
  avgDispensedKwh: number | null;
  totalChargingHours: number;
  avgDailyChargingHours: number | null;
  avgMonthlyChargingHours: number | null;
  activeChargingDays: number;
  totalChargingCost: number;
  costCurrency: string;
  avgPowerKw: number | null;
  peakPowerKw: number | null;

  // Fault analytics
  totalErrorCount: number;
  totalNoErrorCount: number;
  uniqueErrorCodeCount: number;
  errorDaysCount: number;
  errorCodeStats: ErrorCodeStat[];

  // Time series trends
  dailyTrends: TrendBucket[];
  monthlyTrends: TrendBucket[];

  // Persistent fault chargers
  persistentFaultChargers: PersistentFaultCharger[];

  // Overall reliability
  overallOperationalDowntime: DurationStats;
  overallNoErrorRecovery: DurationStats;
  overallOperationalUptime: DurationStats;
  overallNoErrorUptime: DurationStats;

  // Per charger & connector breakdown
  chargerReliability: ChargerReliabilityRow[];
}
