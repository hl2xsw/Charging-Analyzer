import { ParsedLogResult } from '../types/charging';
import {
  ChargerChannel,
  ChargingLogFileRef,
  ChargingSessionRecord,
  FaultEvent,
  FolderDataset,
  FolderUploadProgress,
} from '../types/folder';
import { parseChargingLog } from './logParser';

export function connectorIdToChannel(connectorId: number): ChargerChannel {
  if (connectorId <= 1) return 'ch0';
  return `ch${connectorId - 1}`;
}

export function channelToConnectorId(channel: string): number {
  const match = channel.match(/^ch(\d+)$/i);
  if (match) {
    return Number(match[1]) + 1;
  }
  return 1;
}

function cleanChargerId(rawSegment: string): string {
  const trimmed = rawSegment.trim();
  if (!trimmed) return '기본 충전기';
  // Examples: "2514F2006 Log_20261203" -> "2514F2006", "2514F2006_Log_20261203" -> "2514F2006"
  const stripped = trimmed
    .replace(/[\s_-]*log(?:[\s_-]*\d{6,8})?$/i, '')
    .replace(/[\s_-]+\d{8}$/, '')
    .trim();
  return stripped || trimmed;
}

function extractDateFromFileName(
  fileName: string,
  fallbackYear?: string,
  fallbackMonth?: string
): string | null {
  const ymdDash = fileName.match(/(\d{4})[-_.](\d{2})[-_.](\d{2})/);
  if (ymdDash) {
    return `${ymdDash[1]}-${ymdDash[2]}-${ymdDash[3]}`;
  }
  const ymdCompact = fileName.match(/(20\d{2})(\d{2})(\d{2})/);
  if (ymdCompact) {
    return `${ymdCompact[1]}-${ymdCompact[2]}-${ymdCompact[3]}`;
  }
  if (fallbackYear && fallbackMonth) {
    const dayMatch = fileName.match(/\b(\d{2})\b/);
    if (dayMatch) {
      return `${fallbackYear}-${fallbackMonth.padStart(2, '0')}-${dayMatch[1]}`;
    }
  }
  return null;
}

function parseTimestampString(raw: string): {
  ms: number;
  dateKey: string;
  year: string;
  month: string;
  timeLabel: string;
} {
  const trimmed = raw.trim();
  const normalized = trimmed.replace(' ', 'T');
  const ms = Date.parse(normalized);
  const parts = trimmed.split(/\s+/);
  const datePart = parts[0] ?? '';
  const timePart = (parts[1] ?? '').split('.')[0] ?? '';
  const [year = '', month = ''] = datePart.split('-');
  return {
    ms: Number.isNaN(ms) ? 0 : ms,
    dateKey: datePart,
    year,
    month: month.padStart(2, '0'),
    timeLabel: timePart,
  };
}

export function parseFaultLogText(
  text: string,
  meta: {
    chargerId: string;
    sourcePath: string;
    fileName: string;
    fallbackYear?: string;
    fallbackMonth?: string;
  }
): FaultEvent[] {
  const lines = text.split(/\r?\n/);
  const events: FaultEvent[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    // Supports:
    // 2026-11-29 01:42:29.900: [connectorId:1]ErrorCode [42313] HMI 485 Communication Error (UISeq:AUTH_READY, PreStat:Available, CurStat:Faulted)
    // 2026-11-29 01:42:30.009: [connectorId:1]NoError (UISeq:AUTH_READY, PreStat:Faulted, CurStat:Available)
    const tsMatch =
      rawLine.match(/^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s*:\s*(.+)$/) ??
      rawLine.match(/^\[(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?)\]\s*(.+)$/);

    if (!tsMatch) continue;

    const timestampRaw = tsMatch[1];
    const body = tsMatch[2].trim();
    const ts = parseTimestampString(timestampRaw);

    const connMatch = body.match(/\[connectorId\s*:\s*(\d+)\]/i);
    const connectorId = connMatch ? Number(connMatch[1]) : 1;
    const channel = connectorIdToChannel(connectorId);

    const afterConn = body.replace(/\[connectorId\s*:\s*\d+\]\s*/i, '').trim();

    // Extract parenthesized status details: (UISeq:..., PreStat:..., CurStat:...)
    const parenMatch = afterConn.match(/\(([^)]*)\)\s*$/);
    const parenContent = parenMatch ? parenMatch[1] : '';
    const mainBody = parenMatch
      ? afterConn.slice(0, parenMatch.index).trim()
      : afterConn;

    const uiSeq = parenContent.match(/UISeq\s*:\s*([^,\)]+)/i)?.[1]?.trim() ?? '-';
    const preStat = parenContent.match(/PreStat\s*:\s*([^,\)]+)/i)?.[1]?.trim() ?? '-';
    const curStat = parenContent.match(/CurStat\s*:\s*([^,\)]+)/i)?.[1]?.trim() ?? '-';

    let isError = false;
    let errorCode = 'UNKNOWN';
    let errorMessage = mainBody;

    const errMatch = mainBody.match(/^ErrorCode\s*\[([^\]]+)\]\s*(.*)$/i);
    if (errMatch) {
      isError = true;
      errorCode = errMatch[1].trim();
      errorMessage = errMatch[2].trim() || `Error ${errorCode}`;
    } else if (/^NoError\b/i.test(mainBody)) {
      isError = false;
      errorCode = 'NoError';
      errorMessage = '정상 복구 (NoError)';
    } else if (/error|fault/i.test(mainBody)) {
      isError = true;
      const bracketCode = mainBody.match(/\[([^\]]+)\]/);
      errorCode = bracketCode ? bracketCode[1].trim() : 'FAULT';
      errorMessage = mainBody;
    } else {
      continue;
    }

    const year = ts.year || meta.fallbackYear || '';
    const month = ts.month || (meta.fallbackMonth ? meta.fallbackMonth.padStart(2, '0') : '');
    const dateKey =
      ts.dateKey || extractDateFromFileName(meta.fileName, year, month) || '';

    events.push({
      id: `${meta.chargerId}::${meta.sourcePath}::${i + 1}`,
      chargerId: meta.chargerId,
      sourcePath: meta.sourcePath,
      fileName: meta.fileName,
      lineNumber: i + 1,
      timestampMs: ts.ms,
      timestampRaw,
      dateKey,
      year,
      month,
      timeLabel: ts.timeLabel,
      connectorId,
      channel,
      isError,
      errorCode,
      errorMessage,
      uiSeq,
      preStat,
      curStat,
      rawLine,
    });
  }

  return events;
}

interface ClassifiedFile {
  file: File;
  relativePath: string;
  kind: 'fault' | 'charging';
  chargerId: string;
  channel?: ChargerChannel;
  year?: string;
  month?: string;
}

function classifyFolderFile(file: File): ClassifiedFile | null {
  const fileName = file.name;
  if (!/\.(txt|log)$/i.test(fileName)) return null;

  const relPath = (file.webkitRelativePath || fileName).replace(/\\/g, '/');
  const segments = relPath.split('/').filter(Boolean);

  // Locate FaultLog or ChargingLOG in path segments (case-insensitive)
  const faultIdx = segments.findIndex((s) => /^fault[\s_-]*log$/i.test(s));
  if (faultIdx !== -1) {
    const parentRaw = faultIdx > 0 ? segments[faultIdx - 1] : '';
    const chargerId = cleanChargerId(parentRaw);
    const subSegments = segments.slice(faultIdx + 1, -1);
    const yearSeg = subSegments.find((s) => /^20\d{2}$/.test(s));
    const monthSeg = subSegments.find((s) => /^(0?[1-9]|1[0-2])$/.test(s));
    return {
      file,
      relativePath: relPath,
      kind: 'fault',
      chargerId,
      year: yearSeg,
      month: monthSeg ? monthSeg.padStart(2, '0') : undefined,
    };
  }

  const chargingIdx = segments.findIndex((s) => /^charging[\s_-]*log$/i.test(s));
  if (chargingIdx !== -1) {
    const parentRaw = chargingIdx > 0 ? segments[chargingIdx - 1] : '';
    const chargerId = cleanChargerId(parentRaw);
    const subSegments = segments.slice(chargingIdx + 1, -1);
    const chSeg = subSegments.find((s) => /^ch\d+$/i.test(s));
    const yearSeg = subSegments.find((s) => /^20\d{2}$/.test(s));
    const monthSeg = subSegments.find((s) => /^(0?[1-9]|1[0-2])$/.test(s));
    return {
      file,
      relativePath: relPath,
      kind: 'charging',
      chargerId,
      channel: chSeg ? chSeg.toLowerCase() : 'ch0',
      year: yearSeg,
      month: monthSeg ? monthSeg.padStart(2, '0') : undefined,
    };
  }

  return null;
}

function buildChargingFileRecord(
  parsed: ParsedLogResult,
  meta: {
    id: string;
    chargerId: string;
    channel: ChargerChannel;
    fileName: string;
    sourcePath: string;
    fallbackYear?: string;
    fallbackMonth?: string;
    file?: File;
    rawText?: string;
    keepParsedCache?: boolean;
  }
): ChargingLogFileRef {
  const defaultConnectorId = channelToConnectorId(meta.channel);
  const hasFinishSet = new Set<number>();
  for (const entry of parsed.allEntries) {
    if (entry.eventType === 'FINISH') {
      hasFinishSet.add(entry.sessionIndex);
    }
  }

  const fileDateFromName = extractDateFromFileName(
    meta.fileName,
    meta.fallbackYear,
    meta.fallbackMonth
  );
  const firstSessionDate = parsed.sessions[0]?.dateLabel;
  const dateKey =
    (firstSessionDate && firstSessionDate !== '-' ? firstSessionDate : null) ||
    fileDateFromName ||
    '';
  const [derivedYear = '', derivedMonth = ''] = dateKey.split('-');
  const year = derivedYear || meta.fallbackYear || '';
  const month = derivedMonth || (meta.fallbackMonth ? meta.fallbackMonth.padStart(2, '0') : '');

  const sessions: ChargingSessionRecord[] = parsed.sessions.map((s) => {
    const parsedConnector =
      s.connectorId && /^\d+$/.test(s.connectorId)
        ? Number(s.connectorId)
        : defaultConnectorId;
    const sDateKey =
      (s.dateLabel && s.dateLabel !== '-' ? s.dateLabel : null) || dateKey;
    const [sYear = year, sMonth = month] = sDateKey.split('-');
    const startMs = s.startTimeRaw ? Date.parse(s.startTimeRaw.replace(' ', 'T')) : 0;
    const endMs = s.endTimeRaw ? Date.parse(s.endTimeRaw.replace(' ', 'T')) : startMs;
    const safeStartMs = Number.isNaN(startMs) ? 0 : startMs;
    const safeEndMs = Number.isNaN(endMs) ? safeStartMs : Math.max(safeStartMs, endMs);
    const hasFinish = hasFinishSet.has(s.sessionIndex);
    const dispensed = s.totalDispensedKwh ?? 0;
    const isNormal = hasFinish || dispensed > 0;

    return {
      id: `${meta.id}::s${s.sessionIndex}`,
      chargerId: meta.chargerId,
      connectorId: parsedConnector,
      channel: meta.channel,
      fileId: meta.id,
      fileName: meta.fileName,
      sourcePath: meta.sourcePath,
      dateKey: sDateKey,
      year: sYear,
      month: sMonth.padStart(2, '0'),
      sessionIndex: s.sessionIndex,
      startMs: safeStartMs,
      endMs: safeEndMs,
      startTimeLabel: s.startTimeLabel,
      endTimeLabel: s.endTimeLabel,
      durationMs: s.durationMs || Math.max(0, safeEndMs - safeStartMs),
      dispensedKwh: dispensed,
      peakPowerKw: s.peakPowerKw,
      avgPowerKw: s.avgPowerKw,
      chargingCost: s.totalCost ?? 0,
      costCurrency: s.costCurrency || '$',
      startSoc: s.startSoc,
      endSoc: s.endSoc,
      hasFinishEvent: hasFinish,
      isNormal,
      summary: s,
    };
  });

  return {
    id: meta.id,
    chargerId: meta.chargerId,
    connectorId: defaultConnectorId,
    channel: meta.channel,
    fileName: meta.fileName,
    sourcePath: meta.sourcePath,
    dateKey,
    year,
    month,
    file: meta.file,
    rawText: meta.rawText,
    parsedCache: meta.keepParsedCache ? parsed : undefined,
    sessions,
  };
}

function finalizeDataset(
  sourceLabel: string,
  isSample: boolean,
  faultEvents: FaultEvent[],
  chargingFiles: ChargingLogFileRef[],
  totalFilesScanned: number,
  faultFileCount: number,
  chargingFileCount: number
): FolderDataset {
  const sortedFaults = [...faultEvents].sort((a, b) => a.timestampMs - b.timestampMs);
  const chargingSessions = chargingFiles
    .flatMap((f) => f.sessions)
    .sort((a, b) => a.startMs - b.startMs);

  const chargerSet = new Set<string>();
  const yearSet = new Set<string>();

  for (const e of sortedFaults) {
    chargerSet.add(e.chargerId);
    if (e.year) yearSet.add(e.year);
  }
  for (const f of chargingFiles) {
    chargerSet.add(f.chargerId);
    if (f.year) yearSet.add(f.year);
  }
  for (const s of chargingSessions) {
    chargerSet.add(s.chargerId);
    if (s.year) yearSet.add(s.year);
  }

  return {
    sourceLabel,
    isSample,
    chargerIds: Array.from(chargerSet).sort(),
    years: Array.from(yearSet).sort(),
    faultEvents: sortedFaults,
    chargingFiles,
    chargingSessions,
    totalFilesScanned,
    faultFileCount,
    chargingFileCount,
  };
}

export async function parseUploadedFolderFiles(
  fileList: File[],
  onProgress?: (progress: FolderUploadProgress) => void
): Promise<FolderDataset> {
  onProgress?.({
    phase: 'scanning',
    processed: 0,
    total: fileList.length,
    currentFile: '폴더 구조 스캔 중...',
  });

  const faultFiles: ClassifiedFile[] = [];
  const chargingClassified: ClassifiedFile[] = [];

  for (const file of fileList) {
    const classified = classifyFolderFile(file);
    if (!classified) continue;
    if (classified.kind === 'fault') {
      faultFiles.push(classified);
    } else {
      chargingClassified.push(classified);
    }
  }

  const rootSegment =
    (fileList[0]?.webkitRelativePath || '').split('/').filter(Boolean)[0] ||
    '업로드 폴더';

  const faultEvents: FaultEvent[] = [];
  const totalToParse = faultFiles.length + chargingClassified.length;
  let processed = 0;

  // Parse FaultLog files in chunks so UI stays responsive
  const CHUNK_SIZE = 12;
  for (let i = 0; i < faultFiles.length; i++) {
    const cf = faultFiles[i];
    const text = await cf.file.text();
    const events = parseFaultLogText(text, {
      chargerId: cf.chargerId,
      sourcePath: cf.relativePath,
      fileName: cf.file.name,
      fallbackYear: cf.year,
      fallbackMonth: cf.month,
    });
    faultEvents.push(...events);
    processed += 1;

    if (i % CHUNK_SIZE === 0 || i === faultFiles.length - 1) {
      onProgress?.({
        phase: 'parsing_faults',
        processed,
        total: Math.max(1, totalToParse),
        currentFile: cf.relativePath,
      });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Parse ChargingLOG files to extract session metadata & keep File ref for on-demand detail chart
  const chargingFiles: ChargingLogFileRef[] = [];
  for (let i = 0; i < chargingClassified.length; i++) {
    const cf = chargingClassified[i];
    const text = await cf.file.text();
    const parsed = parseChargingLog(text, cf.file.name);
    const fileRef = buildChargingFileRecord(parsed, {
      id: `${cf.chargerId}::${cf.relativePath}`,
      chargerId: cf.chargerId,
      channel: cf.channel ?? 'ch0',
      fileName: cf.file.name,
      sourcePath: cf.relativePath,
      fallbackYear: cf.year,
      fallbackMonth: cf.month,
      file: cf.file,
      // Cache parsed result directly for small/moderate datasets; lazy reload from File if huge
      keepParsedCache: chargingClassified.length <= 80,
    });
    chargingFiles.push(fileRef);
    processed += 1;

    if (i % CHUNK_SIZE === 0 || i === chargingClassified.length - 1) {
      onProgress?.({
        phase: 'parsing_charging',
        processed,
        total: Math.max(1, totalToParse),
        currentFile: cf.relativePath,
      });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  onProgress?.({
    phase: 'done',
    processed: totalToParse,
    total: Math.max(1, totalToParse),
    currentFile: '완료',
  });

  return finalizeDataset(
    rootSegment,
    false,
    faultEvents,
    chargingFiles,
    fileList.length,
    faultFiles.length,
    chargingClassified.length
  );
}

export function mergeFolderDatasets(
  existing: FolderDataset,
  incoming: FolderDataset
): FolderDataset {
  // Replace overlapping charger paths, preserve others
  const existingFaultMap = new Map<string, FaultEvent>();
  for (const e of existing.faultEvents) {
    existingFaultMap.set(e.id, e);
  }
  for (const e of incoming.faultEvents) {
    existingFaultMap.set(e.id, e);
  }

  const existingChargingMap = new Map<string, ChargingLogFileRef>();
  for (const f of existing.chargingFiles) {
    existingChargingMap.set(f.id, f);
  }
  for (const f of incoming.chargingFiles) {
    existingChargingMap.set(f.id, f);
  }

  const label = existing.isSample
    ? incoming.sourceLabel
    : `${existing.sourceLabel} + ${incoming.sourceLabel}`;

  return finalizeDataset(
    label,
    false,
    Array.from(existingFaultMap.values()),
    Array.from(existingChargingMap.values()),
    existing.totalFilesScanned + incoming.totalFilesScanned,
    existing.faultFileCount + incoming.faultFileCount,
    existing.chargingFileCount + incoming.chargingFileCount
  );
}

export async function loadChargingFileDetail(
  fileRef: ChargingLogFileRef
): Promise<ParsedLogResult> {
  if (fileRef.parsedCache) {
    return fileRef.parsedCache;
  }
  let text = fileRef.rawText;
  if (!text && fileRef.file) {
    text = await fileRef.file.text();
  }
  const parsed = parseChargingLog(text ?? '', fileRef.fileName);
  fileRef.parsedCache = parsed;
  return parsed;
}

export function buildSampleFolderDataset(
  faultSampleText: string,
  chargingSampleText: string
): FolderDataset {
  const chargerId = '2514F2006';
  const faultEvents = parseFaultLogText(faultSampleText, {
    chargerId,
    sourcePath: '2514F2006 Log_20261203/FaultLog/2026/11/20261129_5df089ea.txt',
    fileName: '20261129_5df089ea.txt',
    fallbackYear: '2026',
    fallbackMonth: '11',
  });

  const parsedCharging = parseChargingLog(chargingSampleText, '20261126_ee98290a.txt');
  const chargingFileRef = buildChargingFileRecord(parsedCharging, {
    id: `${chargerId}::2514F2006 Log_20261203/ChargingLOG/ch0/2026/11/20261126_ee98290a.txt`,
    chargerId,
    channel: 'ch0',
    fileName: '20261126_ee98290a.txt',
    sourcePath: '2514F2006 Log_20261203/ChargingLOG/ch0/2026/11/20261126_ee98290a.txt',
    fallbackYear: '2026',
    fallbackMonth: '11',
    rawText: chargingSampleText,
    keepParsedCache: true,
  });

  return finalizeDataset(
    '샘플 데이터 (2514F2006)',
    true,
    faultEvents,
    [chargingFileRef],
    2,
    1,
    1
  );
}

/**
 * Recursively collects files from a drag-and-drop DataTransferItemList (supports dropped folders).
 */
export async function extractFilesFromDataTransfer(
  items: DataTransferItemList
): Promise<File[]> {
  const collected: File[] = [];

  const readEntry = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry;
      await new Promise<void>((resolve) => {
        fileEntry.file(
          (file) => {
            const rel = prefix ? `${prefix}/${file.name}` : file.name;
            Object.defineProperty(file, 'webkitRelativePath', {
              value: rel,
              configurable: true,
            });
            collected.push(file);
            resolve();
          },
          () => resolve()
        );
      });
    } else if (entry.isDirectory) {
      const dirEntry = entry as FileSystemDirectoryEntry;
      const reader = dirEntry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      const readBatch = async (): Promise<void> => {
        const entries = await new Promise<FileSystemEntry[]>((resolve) => {
          reader.readEntries(
            (res) => resolve(res),
            () => resolve([])
          );
        });
        if (entries.length === 0) return;
        for (const child of entries) {
          await readEntry(child, nextPrefix);
        }
        await readBatch();
      };
      await readBatch();
    }
  };

  const rootEntries: FileSystemEntry[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const entry = item.webkitGetAsEntry?.();
    if (entry) {
      rootEntries.push(entry);
    }
  }

  for (const entry of rootEntries) {
    await readEntry(entry, '');
  }

  return collected;
}
