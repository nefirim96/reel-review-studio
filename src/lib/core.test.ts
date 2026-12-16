import { describe, expect, it } from 'vitest';
import ep1 from '../data/ep1.json';
import ep1v4 from '../data/ep1_v4.json';
import ep1v5 from '../data/ep1_v5.json';
import ep1V6Data from '../data/ep1_v6.json';
import ep1V7Data from '../data/ep1_v7.json';
import ep1V8Data from '../data/ep1_v8.json';
import ep1V9Data from '../data/ep1_v9.json';
import ep1V10Data from '../data/ep1_v10.json';
import {
  buildBatchPrompt, buildPrompt, clampFrame, findSegment, formatTime, frameToTime,
  mergeRequests, parseImport, sanitizeRequests, segmentFrames, timeToFrame, toExportFile, validateNumbers,
  type RevisionRequest,
} from './core';

const req = (over: Partial<RevisionRequest> = {}): RevisionRequest => ({
  id: 'r1', videoKey: 'ep1', videoTitle: ep1.title, fps: 24, time: 23.475, frame: 563, segmentId: 'p6',
  category: '동작', text: '깃털을 물고 달아날 때 다리가 미끄러지듯 보임', thumb: null,
  createdAt: '2026-12-16T00:00:00Z', updatedAt: '2026-12-16T00:00:00Z', ...over,
});

describe('프레임 계산', () => {
  it('프레임 ↔ 시간 왕복이 일치한다', () => {
    for (const fps of [24, 30]) for (const f of [0, 1, 23, 24, 563, 1324]) expect(timeToFrame(frameToTime(f, fps), fps)).toBe(f);
  });
  it('경계 시각은 해당 프레임으로 본다', () => {
    expect(timeToFrame(1, 24)).toBe(24);
    expect(timeToFrame(0.9999999, 24)).toBe(24);
  });
  it('범위를 벗어나지 않는다', () => {
    expect(clampFrame(-5, 1325)).toBe(0);
    expect(clampFrame(9999, 1325)).toBe(1324);
  });
  it('시간 표기', () => {
    expect(formatTime(0)).toBe('00:00.000');
    expect(formatTime(65.5)).toBe('01:05.500');
  });
});

describe('ep1 구간', () => {
  it('p1~p13 프레임이 빈틈없이 이어진다', () => {
    const s = ep1.segments;
    expect(s).toHaveLength(13);
    expect(s[0].frameStart).toBe(0);
    expect(s.at(-1)!.frameEnd).toBe(ep1.totalFrames - 1);
    for (let i = 1; i < s.length; i++) expect(s[i].frameStart).toBe(s[i - 1].frameEnd + 1);
  });
  it('프레임으로 구간을 찾는다', () => {
    expect(findSegment(ep1.segments, 0)?.id).toBe('p1');
    expect(findSegment(ep1.segments, 122)?.id).toBe('p2');
    expect(findSegment(ep1.segments, 1324)?.id).toBe('p13');
    expect(findSegment(ep1.segments, 5000)).toBeNull();
  });
  it('30fps 환산 범위', () => {
    expect(segmentFrames(ep1.segments[0], 30, 24)).toEqual([0, 152]);
    expect(segmentFrames(ep1.segments[5], 24, 24)).toEqual([523, 622]);
    // 30fps 환산도 구간끼리 빈틈이 없어야 한다
    const s30 = ep1.segments.map((s) => segmentFrames(s, 30, 24));
    for (let i = 1; i < s30.length; i++) expect(s30[i][0]).toBe(s30[i - 1][1] + 1);
  });
});

describe('ep1 v4 구간', () => {
  it('id·영상 경로·프레임 연속성', () => {
    expect(ep1v4.id).toBe('ep1-v4');
    expect(ep1v4.src).toBe('/videos/kongi_ep01_v4.mp4');
    const s = ep1v4.segments;
    expect(s).toHaveLength(13);
    expect(s[0].frameStart).toBe(0);
    expect(s.at(-1)!.frameEnd).toBe(ep1v4.totalFrames - 1);
    for (let i = 1; i < s.length; i++) expect(s[i].frameStart).toBe(s[i - 1].frameEnd + 1);
  });
});

describe('ep1 v5 구간', () => {
  it('id·영상 경로·프레임 연속성', () => {
    expect(ep1v5.id).toBe('ep1-v5');
    expect(ep1v5.src).toBe('/videos/kongi_ep01_v5.mp4');
    const s = ep1v5.segments;
    expect(s).toHaveLength(13);
    expect(s[0].frameStart).toBe(0);
    expect(s.at(-1)!.frameEnd).toBe(ep1v5.totalFrames - 1);
    for (let i = 1; i < s.length; i++) expect(s[i].frameStart).toBe(s[i - 1].frameEnd + 1);
  });

  it('수정 요청 지점이 올바른 구간에 속한다(p1 f28, p3 f233, p10 f924)', () => {
    const at = (f: number) => ep1v5.segments.find((x) => f >= x.frameStart && f <= x.frameEnd)!.id;
    expect(at(28)).toBe('p1');
    expect(at(233)).toBe('p3');
    expect(at(924)).toBe('p10');
  });
});

describe('ep1 v6 segments', () => {
  it('uses v6 video metadata and contiguous frame ranges', () => {
    expect(ep1V6Data.id).toBe('ep1-v6');
    expect(ep1V6Data.title).not.toContain('??');
    expect(ep1V6Data.title).toMatch(/[\uAC00-\uD7A3]/);
    for (const segment of ep1V6Data.segments) {
      expect(segment.scene).not.toContain('??');
      expect(segment.scene).toMatch(/[\uAC00-\uD7A3]/);
    }
    expect(ep1V6Data.src).toBe('/videos/kongi_ep01_v6.mp4');
    expect(ep1V6Data.duration).toBe(54.8);
    expect(ep1V6Data.totalFrames).toBe(1315);
    expect(ep1V6Data.segments).toHaveLength(13);
    expect(ep1V6Data.segments[0].frameStart).toBe(0);
    expect(ep1V6Data.segments.at(-1)!.frameEnd).toBe(ep1V6Data.totalFrames - 1);
    for (let i = 1; i < ep1V6Data.segments.length; i++) expect(ep1V6Data.segments[i].frameStart).toBe(ep1V6Data.segments[i - 1].frameEnd + 1);
  });
});

describe('ep1 v7 segments', () => {
  it('uses v7 video metadata and contiguous frame ranges', () => {
    expect(ep1V7Data.id).toBe('ep1-v7');
    expect(ep1V7Data.title).toMatch(/[가-힣]/);
    for (const segment of ep1V7Data.segments) {
      expect(segment.scene).not.toContain('??');
      expect(segment.scene).toMatch(/[가-힣]/);
    }
    expect(ep1V7Data.src).toBe('/videos/kongi_ep01_v7.mp4');
    expect(ep1V7Data.duration).toBe(53.58);
    expect(ep1V7Data.totalFrames).toBe(1286);
    expect(ep1V7Data.segments).toHaveLength(13);
    expect(ep1V7Data.segments[0].frameStart).toBe(0);
    expect(ep1V7Data.segments.at(-1)!.frameEnd).toBe(ep1V7Data.totalFrames - 1);
    for (let i = 1; i < ep1V7Data.segments.length; i++) expect(ep1V7Data.segments[i].frameStart).toBe(ep1V7Data.segments[i - 1].frameEnd + 1);
    // 프레임 범위와 초 단위 경계가 24fps 기준으로 어긋나지 않는다
    for (const s of ep1V7Data.segments) expect(Math.abs(s.frameStart - Math.round(s.start * 24))).toBeLessThanOrEqual(1);
  });
});

describe('ep1 v8 segments', () => {
  it('uses v8 video metadata with trimmed p13 and contiguous frame ranges', () => {
    expect(ep1V8Data.id).toBe('ep1-v8');
    expect(ep1V8Data.src).toBe('/videos/kongi_ep01_v8.mp4');
    expect(ep1V8Data.duration).toBe(52.25);
    expect(ep1V8Data.totalFrames).toBe(1254);
    expect(ep1V8Data.segments).toHaveLength(13);
    for (const segment of ep1V8Data.segments) expect(segment.scene).toMatch(/[가-힣]/);
    expect(ep1V8Data.segments[0].frameStart).toBe(0);
    expect(ep1V8Data.segments.at(-1)!.frameEnd).toBe(ep1V8Data.totalFrames - 1);
    for (let i = 1; i < ep1V8Data.segments.length; i++) expect(ep1V8Data.segments[i].frameStart).toBe(ep1V8Data.segments[i - 1].frameEnd + 1);
    for (const s of ep1V8Data.segments) expect(Math.abs(s.frameStart - Math.round(s.start * 24))).toBeLessThanOrEqual(1);
    // p1~p12는 v7과 동일, p13만 f1253에서 끝난다(f1261 이후 일그러짐 구간 제거)
    expect(ep1V8Data.segments.slice(0, 12).map((s) => [s.frameStart, s.frameEnd])).toEqual(ep1V7Data.segments.slice(0, 12).map((s) => [s.frameStart, s.frameEnd]));
    expect(ep1V8Data.segments[12].frameEnd).toBeLessThan(1261);
  });
});

describe('ep1 v10 segments', () => {
  it('registers v10 as a valid default episode with the corrected scenes', () => {
    expect(ep1V10Data.id).toBe('ep1-v10');
    expect(ep1V10Data.src).toBe('/videos/kongi_ep01_v10.mp4');
    expect(ep1V10Data.duration).toBeCloseTo(52.4167, 3);
    expect(ep1V10Data.totalFrames).toBe(1258);
    expect(ep1V10Data.segments).toHaveLength(13);
    expect(ep1V10Data.segments[4].id).toBe('p5');
    // 0.25초 디졸브 제거 후 p4 실길이 기준 p5가 f387에서 시작한다.
    expect(ep1V10Data.segments[4].frameStart).toBe(387);
    expect(ep1V10Data.segments[9].scene).toMatch(/움직이지/);
    expect(ep1V10Data.segments[9].scene).toContain('금방울 고정');
    expect(ep1V10Data.segments.at(-1)!.frameEnd).toBe(ep1V10Data.totalFrames - 1);
    for (let i = 1; i < ep1V10Data.segments.length; i++) expect(ep1V10Data.segments[i].frameStart).toBe(ep1V10Data.segments[i - 1].frameEnd + 1);
  });
});

describe('ep1 v9 segments', () => {
  it('keeps v8 timing while replacing p10 (bell smear f906~924) and chained p11~p13', () => {
    expect(ep1V9Data.id).toBe('ep1-v9');
    expect(ep1V9Data.src).toBe('/videos/kongi_ep01_v9.mp4');
    expect(ep1V9Data.duration).toBe(52.25);
    expect(ep1V9Data.totalFrames).toBe(1254);
    expect(ep1V9Data.segments).toHaveLength(13);
    for (const segment of ep1V9Data.segments) expect(segment.scene).toMatch(/[가-힣]/);
    expect(ep1V9Data.segments.at(-1)!.frameEnd).toBe(ep1V9Data.totalFrames - 1);
    // 구간 경계는 v8과 동일(p13 70프레임 트림 유지)
    expect(ep1V9Data.segments.map((s) => [s.frameStart, s.frameEnd])).toEqual(ep1V8Data.segments.map((s) => [s.frameStart, s.frameEnd]));
    // 지정 문제 구간 f906~924는 p10 안에 있고, p10은 방울을 건드리지 않는 장면으로 바뀌었다
    const p10 = findSegment(ep1V9Data.segments, 915)!;
    expect(p10.id).toBe('p10');
    expect(p10.frameStart).toBeLessThanOrEqual(906);
    expect(p10.frameEnd).toBeGreaterThanOrEqual(924);
    expect(p10.scene).toContain('건드리지 않고');
    expect(p10.note).toContain('v9');
  });
});

describe('프롬프트', () => {
  it('구간·시간·프레임·요청 문안을 포함한다', () => {
    const p = buildPrompt(req(), ep1.segments[5], ep1);
    expect(p).toContain('### [p6]');
    expect(p).toContain('00:23.475 (f563 @24fps) [동작]');
    expect(p).toContain('(f523~622 @24fps)');
    expect(p).toContain('미끄러지듯');
  });
  it('일괄 프롬프트는 시간순으로 정렬한다', () => {
    const p = buildBatchPrompt([req({ id: 'b', time: 40, frame: 960 }), req({ id: 'a', time: 2, frame: 48, segmentId: 'p1' })], ep1.segments, ep1);
    expect(p.indexOf('### [p1]')).toBeLessThan(p.indexOf('### [p6]'));
    expect(p.indexOf('00:02.000')).toBeLessThan(p.indexOf('00:40.000'));
  });
  describe('일괄 프롬프트 정돈', () => {
    const five = [
      req({ id: '1', time: 23.475, frame: 563, segmentId: 'p6', text: '다리 미끄러짐' }),
      req({ id: '2', time: 1.294, frame: 31, segmentId: 'p1', category: '구도', text: '구도 수정' }),
      req({ id: '3', time: 4, frame: 96, segmentId: 'p1', text: '표정 수정' }),
      req({ id: '4', time: 24, frame: 576, segmentId: 'p6', category: '색감', text: '색 수정' }),
      req({ id: '5', time: 60, frame: 1440, segmentId: null, text: '미지정' }),
    ];
    const p = buildBatchPrompt(five, ep1.segments, ep1);
    it('공통 정보·출력 지시는 한 번만 나온다', () => {
      expect(p.split('[릴스 일괄 수정 요청]')).toHaveLength(2);
      expect(p).toContain('총 5건');
      for (const s of ['- 제작 스타일:', '- 공통 지시:', '출력: 수정 구간별']) expect(p.split(s)).toHaveLength(2);
      for (const s of ['## 대상', '## 수정 요청', '## 작업 지시']) expect(p).not.toContain(s);
    });
    it('구간별로 묶고 타임라인 순, 미지정은 맨 뒤', () => {
      expect(p.match(/^### /gm)).toHaveLength(3);
      const i1 = p.indexOf('### [p1]'), i6 = p.indexOf('### [p6]'), iN = p.indexOf('### [구간 미지정]');
      expect(i1).toBeGreaterThan(-1);
      expect(i1).toBeLessThan(i6);
      expect(i6).toBeLessThan(iN);
      expect(p).toContain('### [p1] 00:00.000~00:05.095 (f0~121 @24fps)');
      expect(p.indexOf('- 00:01.294 (f31 @24fps) [구도] 구도 수정')).toBeLessThan(p.indexOf('- 00:04.000 (f96 @24fps) [동작] 표정 수정'));
      expect(p.indexOf('(f31 ')).toBeLessThan(i6);
      expect(p.indexOf('(f563 ')).toBeGreaterThan(i6);
      expect(p.indexOf('(f1440 ')).toBeGreaterThan(iN);
    });
    it('입력 순서와 무관하게 정렬한다', () => {
      expect(buildBatchPrompt([...five].reverse(), ep1.segments, ep1)).toBe(p);
    });
    it('동일 요청 중복은 제거한다', () => {
      const dup = buildBatchPrompt([...five, req({ id: 'dup', time: 23.475, frame: 563, segmentId: 'p6', text: '다리 미끄러짐 ' })], ep1.segments, ep1);
      expect(dup).toBe(p);
    });
    it('fps가 다른 요청은 중복으로 보지 않고 @fps로 구별한다', () => {
      const a = req({ id: 'x24', fps: 24, time: 2, frame: 48, segmentId: 'p1', text: '동일 문안' });
      const b = req({ id: 'x30', fps: 30, time: 2.5, frame: 75, segmentId: 'p1', text: '동일 문안' });
      const c = req({ id: 'y30', fps: 30, time: 2, frame: 48, segmentId: 'p1', text: '동일 문안' }); // 프레임 번호·문안 동일, 시점 다름
      const out = buildBatchPrompt([a, b, c], ep1.segments, ep1);
      expect(out).toContain('총 3건');
      expect(out).toContain('(f48 @24fps)');
      expect(out).toContain('(f75 @30fps)');
      expect(out).toContain('(f48 @30fps)');
      expect(out).toContain('00:00.000~00:05.095 (혼합 fps)');
      expect(out).not.toMatch(/### \[p1\][^\n]*f0~121/);
    });
    it('같은 fps·시점·프레임·문안은 여전히 중복 제거, 단일 fps 헤더는 @fps 표기', () => {
      const a = req({ id: 'a', fps: 30, time: 2, frame: 60, segmentId: 'p1' });
      const out = buildBatchPrompt([a, { ...a, id: 'b' }], ep1.segments, ep1);
      expect(out).toContain('총 1건');
      expect(out).toContain('(f0~152 @30fps)');
    });
    it('빈 목록은 빈 문자열', () => {      expect(buildBatchPrompt([], ep1.segments, ep1)).toBe('');
    });
  });
});

const doc = (requests: unknown[]) => ({ app: 'reel-review-studio', version: 1, exportedAt: '2026-12-16T00:00:00Z', requests });

describe('가져오기', () => {
  it('내보낸 파일을 그대로 다시 읽는다', () => {
    const file = JSON.parse(JSON.stringify(toExportFile([req()])));
    expect(parseImport(file)).toEqual({ requests: [req()], rejected: 0 });
  });
  it('잘못된 항목과 위험한 썸네일을 걸러낸다', () => {
    const out = parseImport(doc([{ id: 1 }, { ...req(), thumb: 'javascript:alert(1)', category: '없음' }]));
    expect(out.requests).toHaveLength(1);
    expect(out.rejected).toBe(1);
    expect(out.requests[0].thumb).toBeNull();
    expect(out.requests[0].category).toBe('기타');
  });
  it('형식이 틀리면 오류', () => {
    expect(() => parseImport({ foo: 1 })).toThrow();
    expect(() => parseImport(null)).toThrow();
    expect(() => parseImport([req()])).toThrow(); // 배열만 있는 파일은 식별자가 없어 거부
  });

  describe('문서 식별자(app·version)', () => {
    it('app이 다르거나 없으면 거부', () => {
      expect(() => parseImport({ ...doc([req()]), app: 'other-app' })).toThrow(/app/);
      expect(() => parseImport({ version: 1, requests: [req()] })).toThrow(/app/);
    });
    it('version이 다르거나 없으면 거부', () => {
      expect(() => parseImport({ ...doc([req()]), version: 2 })).toThrow(/버전/);
      expect(() => parseImport({ ...doc([req()]), version: '1' })).toThrow(/버전/);
      expect(() => parseImport({ app: 'reel-review-studio', requests: [req()] })).toThrow(/버전/);
    });
    it('requests가 배열이 아니면 거부', () => {
      expect(() => parseImport({ app: 'reel-review-studio', version: 1, requests: {} })).toThrow(/requests/);
    });
  });

  describe('fps 범위', () => {
    it.each([0, -24, NaN, Infinity, -Infinity, 0.5, 121, 1000, '24', null])('fps=%s 거부', (fps) => {
      expect(parseImport(doc([req({ fps: fps as number })])).requests).toHaveLength(0);
    });
    it.each([1, 24, 30, 60, 120])('fps=%s 허용', (fps) => {
      const frame = Math.floor(10 * fps + 1e-4);
      expect(parseImport(doc([req({ fps, time: 10, frame })])).requests).toHaveLength(1);
    });
  });

  describe('time·frame 범위와 일관성', () => {
    it.each([
      ['음수 time', { time: -1, frame: 0 }],
      ['NaN time', { time: NaN, frame: 0 }],
      ['무한 time', { time: Infinity, frame: 0 }],
      ['상한 초과 time', { time: 6 * 3600 + 1, frame: Math.floor((6 * 3600 + 1) * 24) }],
      ['음수 frame', { time: 0, frame: -1 }],
      ['소수 frame', { time: 1, frame: 24.5 }],
      ['문자열 frame', { time: 1, frame: '24' }],
      ['불일치(+3프레임)', { time: 23.475, frame: 563 + 3 }],
      ['불일치(-3프레임)', { time: 23.475, frame: 563 - 3 }],
      ['크게 불일치', { time: 1, frame: 9999 }],
    ])('%s 거부', (_, over) => {
      const out = parseImport(doc([req(over as Partial<RevisionRequest>)]));
      expect(out.requests).toHaveLength(0);
      expect(out.rejected).toBe(1);
    });
    it('허용 오차(±2프레임) 이내는 통과', () => {
      expect(parseImport(doc([req({ frame: 565 }), req({ id: 'r2', frame: 561 })])).requests).toHaveLength(2);
    });
    it('경계값: time 0 · frame 0 허용', () => {
      expect(parseImport(doc([req({ time: 0, frame: 0 })])).requests).toHaveLength(1);
    });
  });

  it('정상·손상 항목이 섞이면 정상 항목만 남기고 거부 건수를 센다', () => {
    const out = parseImport(doc([req(), req({ id: 'bad1', fps: -1 }), req({ id: 'bad2', frame: 999 }), 'x', null, req({ id: 'ok2' })]));
    expect(out.requests.map((r) => r.id)).toEqual(['r1', 'ok2']);
    expect(out.rejected).toBe(4);
  });

  it('validateNumbers 사유', () => {
    expect(validateNumbers(24, 23.475, 563)).toBeNull();
    expect(validateNumbers(-24, 1, 24)).toMatch(/fps/);
    expect(validateNumbers(24, -1, 0)).toMatch(/time/);
    expect(validateNumbers(24, 1, -1)).toMatch(/frame/);
    expect(validateNumbers(24, 1, 50)).toMatch(/불일치/);
  });

  it('localStorage용 sanitizeRequests는 배열이 아니면 빈 결과', () => {
    expect(sanitizeRequests({ requests: [req()] })).toEqual({ requests: [], rejected: 0 });
    expect(sanitizeRequests([req()]).requests).toHaveLength(1);
  });
  it('병합 시 최신 수정본을 남긴다', () => {
    const merged = mergeRequests([req()], [req({ text: '새 내용', updatedAt: '2026-12-17T00:00:00Z' }), req({ id: 'r2' })]);
    expect(merged).toHaveLength(2);
    expect(merged.find((r) => r.id === 'r1')!.text).toBe('새 내용');
  });
});
