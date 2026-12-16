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

export function buildPrompt(req: RevisionRequest, seg: Segment | null, ep: EpMeta | null): string {
  const lines: string[] = [];
  lines.push(`[릴스 수정 요청] ${req.videoTitle}`);
  lines.push('');
  lines.push('## 대상');
  if (seg) {
    const [fs, fe] = segmentFrames(seg, req.fps, ep?.fps ?? req.fps);
    lines.push(`- 구간: ${seg.id} (${formatTime(seg.start)} ~ ${formatTime(seg.end)}, 프레임 ${fs}~${fe} @${req.fps}fps)`);
    lines.push(`- 구간 원래 장면: ${seg.scene}`);
    if (seg.note) lines.push(`- 기존 검수 메모: ${seg.note}`);
  } else {
    lines.push('- 구간: 지정 없음 (전체 영상 기준)');
  }
  lines.push(`- 지정 시점: ${formatTime(req.time)} · 프레임 ${req.frame} @${req.fps}fps`);
  if (ep?.style) lines.push(`- 제작 스타일: ${ep.style}`);
  lines.push('');
  lines.push('## 수정 요청');
  lines.push(`- 카테고리: ${req.category}`);
  lines.push(`- 내용: ${req.text.trim()}`);
  lines.push('');
  lines.push('## 작업 지시');
  lines.push(seg
    ? `1. ${seg.id} 구간만 재생성·보정하고, 앞뒤 구간과 캐릭터 외형·배경·조명·카메라 구도의 연속성을 유지하세요.`
    : '1. 지정 시점 주변만 보정하고, 나머지 장면의 연속성을 유지하세요.');
  lines.push('2. 수정 요청 외 요소(캐릭터 디자인, 의상, 소품, 화면비 9:16, 길이)는 바꾸지 마세요.');
  lines.push('3. 재생성에 쓸 영상 프롬프트(영문)와 네거티브 프롬프트를 먼저 제시하고, 변경 이유를 한 줄로 덧붙이세요.');
  lines.push('4. 교체 후 경계 프레임(구간 시작·끝)에서 튀는 부분이 없는지 점검 항목을 함께 적어 주세요.');
  return lines.join('\n');
}

export function buildBatchPrompt(reqs: RevisionRequest[], segments: Segment[], ep: EpMeta | null): string {
  if (reqs.length === 0) return '';
  const sorted = [...reqs].sort((a, b) => a.time - b.time);
  const head = `[릴스 일괄 수정 요청] ${sorted[0].videoTitle} · 총 ${sorted.length}건\n각 요청은 독립적으로 처리하되, 같은 구간의 요청은 한 번에 재생성하세요.\n`;
  const body = sorted.map((r, i) => `\n---\n### ${i + 1}/${sorted.length}\n` + buildPrompt(r, segments.find((s) => s.id === r.segmentId) ?? null, ep));
  return head + body.join('');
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

/** 가져온 JSON을 검증해 올바른 요청만 돌려준다. 썸네일은 data:image/ 만 허용. */
export function parseImport(raw: unknown): RevisionRequest[] {
  const list = Array.isArray(raw) ? raw : (raw as { requests?: unknown })?.requests;
  if (!Array.isArray(list)) throw new Error('requests 배열이 없습니다.');
  const out: RevisionRequest[] = [];
  for (const r of list as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') continue;
    if (!isStr(r.id) || !isStr(r.videoKey) || !isStr(r.text) || !isNum(r.time) || !isNum(r.frame) || !isNum(r.fps)) continue;
    const category = (CATEGORIES as readonly string[]).includes(r.category as string) ? (r.category as Category) : '기타';
    const thumb = isStr(r.thumb) && r.thumb.startsWith('data:image/') ? r.thumb : null;
    out.push({
      id: r.id.slice(0, 64),
      videoKey: r.videoKey.slice(0, 300),
      videoTitle: isStr(r.videoTitle) ? r.videoTitle.slice(0, 300) : r.videoKey.slice(0, 300),
      fps: r.fps,
      time: r.time,
      frame: r.frame,
      segmentId: isStr(r.segmentId) ? r.segmentId.slice(0, 32) : null,
      category,
      text: r.text.slice(0, 5000),
      thumb,
      createdAt: isStr(r.createdAt) ? r.createdAt : new Date().toISOString(),
      updatedAt: isStr(r.updatedAt) ? r.updatedAt : new Date().toISOString(),
    });
  }
  return out;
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
