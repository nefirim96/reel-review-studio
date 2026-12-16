export interface Segment {
  id: string;
  act?: number;
  start: number;
  end: number;
  frameStart: number;
  frameEnd: number;
  scene: string;
  note: string;
}

export interface Episode {
  id: string;
  title: string;
  src: string;
  fps: number;
  duration: number;
  totalFrames: number;
  style?: string;
  segments: Segment[];
}

export const CATEGORIES = ['구도', '색감', '동작', '기형', '효과음', '기타'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface RevisionRequest {
  id: string;
  videoKey: string;
  videoTitle: string;
  fps: number;
  time: number;
  frame: number;
  segmentId: string | null;
  category: Category;
  text: string;
  thumb: string | null;
  createdAt: string;
  updatedAt: string;
}

const EPS = 1e-4;

/** 현재 시각(초)이 속한 프레임 번호(0부터). */
export function timeToFrame(time: number, fps: number): number {
  return Math.max(0, Math.floor(time * fps + EPS));
}

/** 프레임 번호로 이동할 때 쓰는 시각. 프레임 경계 오차를 피하려고 프레임 중앙을 가리킨다. */
export function frameToTime(frame: number, fps: number): number {
  return (Math.max(0, frame) + 0.5) / fps;
}

export function clampFrame(frame: number, totalFrames: number): number {
  return Math.min(Math.max(0, frame), Math.max(0, totalFrames - 1));
}

export function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${String(m).padStart(2, '0')}:${rest.toFixed(3).padStart(6, '0')}`;
}

/** 프레임이 속한 구간. 디졸브 겹침 구간은 다음 구간 시작 프레임부터 다음 구간으로 본다. */
export function findSegment(segments: Segment[], frame: number): Segment | null {
  return segments.find((s) => frame >= s.frameStart && frame <= s.frameEnd) ?? null;
}

/** 구간 프레임 범위. 원본 fps면 저장값, 다른 fps면 같은 반올림 규칙(gen-ep1.mjs)으로 환산한다. */
export function segmentFrames(seg: Segment, fps: number, nativeFps = 24): [number, number] {
  if (fps === nativeFps) return [seg.frameStart, seg.frameEnd];
  const fs = Math.round(seg.start * fps);
  return [fs, Math.max(fs, Math.round(seg.end * fps) - 1)];
}

type EpMeta = Pick<Episode, 'title' | 'style' | 'fps'>;

const COMMON_RULE = '요청 구간만 보정(앞뒤 연속성·캐릭터 외형·배경·화면비 9:16 유지), 같은 구간 요청은 한 번에 처리';
const OUTPUT_RULE = '수정 구간별 영문/네거티브 프롬프트, 변경 이유 1줄, 경계 프레임 점검 결과';

/** 구간 헤더 라벨. 요청 fps가 하나면 프레임 범위에 @fps를 붙이고, 섞여 있으면 프레임 범위 없이 시간만 표기한다. */
function segLabel(seg: Segment, fpsList: number[], nativeFps: number): string {
  const time = `${formatTime(seg.start)}~${formatTime(seg.end)}`;
  const uniq = [...new Set(fpsList)];
  if (uniq.length !== 1) return `${time} (혼합 fps)`;
  const [fs, fe] = segmentFrames(seg, uniq[0], nativeFps);
  return `${time} (f${fs}~${fe} @${uniq[0]}fps)`;
}

/** 요청 한 줄: `- 00:01.294 (f31) [동작] 내용`. 여러 줄 본문은 들여쓰기로 이어 붙인다. */
function requestLine(r: RevisionRequest): string {
  const body = r.text.trim().replace(/\r?\n/g, '\n  ');
  return `- ${formatTime(r.time)} (f${r.frame} @${r.fps}fps) [${r.category}] ${body}`;
}

export function buildPrompt(req: RevisionRequest, seg: Segment | null, ep: EpMeta | null): string {
  const lines: string[] = [`[릴스 수정 요청] ${req.videoTitle}`];
  if (ep?.style) lines.push(`- 제작 스타일: ${ep.style}`);
  lines.push(`- 공통 지시: ${COMMON_RULE}`);
  lines.push('');
  if (seg) {
    const nativeFps = ep?.fps ?? req.fps;
    lines.push(`### [${seg.id}] ${segLabel(seg, [req.fps], nativeFps)} · 원래 장면: ${seg.scene}`);
    if (seg.note) lines.push(`- 기존 검수 메모: ${seg.note}`);
  } else {
    lines.push('### [구간 미지정] 전체 영상 기준');
  }
  lines.push(requestLine(req));
  lines.push('');
  lines.push(`출력: ${OUTPUT_RULE}`);
  return lines.join('\n');
}

export function buildBatchPrompt(reqs: RevisionRequest[], segments: Segment[], ep: EpMeta | null): string {
  if (reqs.length === 0) return '';
  // 같은 시점·카테고리·내용의 중복 요청은 한 번만 남긴다.
  const seen = new Set<string>();
  const uniq = reqs.filter((r) => {
    const key = `${r.segmentId ?? ''}|${r.fps}|${Math.round(r.time * 1000)}|${r.frame}|${r.category}|${r.text.trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const sorted = [...uniq].sort((a, b) => a.time - b.time || a.frame - b.frame);

  // 구간(타임라인 순)별 그룹화. 구간 미지정/알 수 없는 구간은 맨 뒤.
  const order = new Map(segments.map((s, i) => [s.id, i]));
  const groups = new Map<string, RevisionRequest[]>();
  for (const r of sorted) {
    const key = r.segmentId && order.has(r.segmentId) ? r.segmentId : '';
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const keys = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : order.get(a)! - order.get(b)!));

  const lines: string[] = [`[릴스 일괄 수정 요청] ${sorted[0].videoTitle} · 총 ${sorted.length}건`];
  if (ep?.style) lines.push(`- 제작 스타일: ${ep.style}`);
  lines.push(`- 공통 지시: ${COMMON_RULE}`);
  for (const key of keys) {
    const list = groups.get(key)!;
    lines.push('');
    const seg = key ? segments.find((s) => s.id === key)! : null;
    if (seg) {
      lines.push(`### [${seg.id}] ${segLabel(seg, list.map((r) => r.fps), ep?.fps ?? list[0].fps)} · 원래 장면: ${seg.scene}`);
      if (seg.note) lines.push(`- 기존 검수 메모: ${seg.note}`);
    } else {
      lines.push('### [구간 미지정] 전체 영상 기준');
    }
    for (const r of list) lines.push(requestLine(r));
  }
  lines.push('');
  lines.push(`출력: ${OUTPUT_RULE}`);
  return lines.join('\n');
}

export interface ExportFile {
  app: 'reel-review-studio';
  version: 1;
  exportedAt: string;
  requests: RevisionRequest[];
}

export function toExportFile(reqs: RevisionRequest[]): ExportFile {
  return { app: 'reel-review-studio', version: 1, exportedAt: new Date().toISOString(), requests: reqs };
}

function isStr(v: unknown): v is string {
  return typeof v === 'string';
}
function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export const FPS_MIN = 1;
export const FPS_MAX = 120;
export const TIME_MAX = 6 * 60 * 60; // 6시간: 릴스 검수 용도로 충분한 상한
/** 저장 시 frame = floor(time*fps). 반올림·mediaTime 차이를 감안해 2프레임까지 허용. */
export const FRAME_TOLERANCE = 2;

/** 항목 하나의 수치 필드가 유효한지. 유효하지 않으면 사유를 돌려준다. */
export function validateNumbers(fps: unknown, time: unknown, frame: unknown): string | null {
  if (!isNum(fps) || fps < FPS_MIN || fps > FPS_MAX) return 'fps 범위 오류';
  if (!isNum(time) || time < 0 || time > TIME_MAX) return 'time 범위 오류';
  if (!isNum(frame) || !Number.isInteger(frame) || frame < 0) return 'frame 범위 오류';
  if (Math.abs(frame - Math.floor(time * fps + EPS)) > FRAME_TOLERANCE) return 'time·frame 불일치';
  return null;
}

export interface SanitizeResult {
  requests: RevisionRequest[];
  rejected: number;
}

/** 요청 배열을 항목 단위로 검증해 올바른 요청만 남긴다. 썸네일은 data:image/ 만 허용. */
export function sanitizeRequests(list: unknown): SanitizeResult {
  if (!Array.isArray(list)) return { requests: [], rejected: 0 };
  const out: RevisionRequest[] = [];
  let rejected = 0;
  for (const r of list as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) { rejected++; continue; }
    if (!isStr(r.id) || !r.id || !isStr(r.videoKey) || !r.videoKey || !isStr(r.text) || validateNumbers(r.fps, r.time, r.frame)) {
      rejected++;
      continue;
    }
    const fps = r.fps as number;
    const time = r.time as number;
    const frame = r.frame as number;
    const category = (CATEGORIES as readonly string[]).includes(r.category as string) ? (r.category as Category) : '기타';
    const thumb = isStr(r.thumb) && r.thumb.startsWith('data:image/') ? r.thumb : null;
    out.push({
      id: r.id.slice(0, 64),
      videoKey: r.videoKey.slice(0, 300),
      videoTitle: isStr(r.videoTitle) ? r.videoTitle.slice(0, 300) : r.videoKey.slice(0, 300),
      fps,
      time,
      frame,
      segmentId: isStr(r.segmentId) ? r.segmentId.slice(0, 32) : null,
      category,
      text: r.text.slice(0, 5000),
      thumb,
      createdAt: isStr(r.createdAt) ? r.createdAt : new Date().toISOString(),
      updatedAt: isStr(r.updatedAt) ? r.updatedAt : new Date().toISOString(),
    });
  }
  return { requests: out, rejected };
}

/**
 * 내보내기 파일(JSON)을 검증한다. 문서 식별자(app·version)가 다르면 전체를 거부하고,
 * 항목 단위로는 sanitizeRequests 규칙을 적용해 잘못된 항목만 걸러낸다.
 */
export function parseImport(raw: unknown): SanitizeResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('내보내기 파일 형식이 아닙니다.');
  const doc = raw as Partial<ExportFile> & Record<string, unknown>;
  if (doc.app !== 'reel-review-studio') throw new Error('app 식별자가 일치하지 않습니다.');
  if (doc.version !== 1) throw new Error(`지원하지 않는 버전입니다(${String(doc.version)}).`);
  if (!Array.isArray(doc.requests)) throw new Error('requests 배열이 없습니다.');
  return sanitizeRequests(doc.requests);
}

/** id 기준 병합. 같은 id는 updatedAt이 더 늦은 쪽을 남긴다. */
export function mergeRequests(base: RevisionRequest[], incoming: RevisionRequest[]): RevisionRequest[] {
  const map = new Map(base.map((r) => [r.id, r]));
  for (const r of incoming) {
    const cur = map.get(r.id);
    if (!cur || cur.updatedAt < r.updatedAt) map.set(r.id, r);
  }
  return [...map.values()];
}
