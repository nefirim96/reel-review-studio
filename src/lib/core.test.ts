import { describe, expect, it } from 'vitest';
import ep1 from '../data/ep1.json';
import {
  buildBatchPrompt, buildPrompt, clampFrame, findSegment, formatTime, frameToTime,
  mergeRequests, parseImport, segmentFrames, timeToFrame, toExportFile, type RevisionRequest,
} from './core';

const req = (over: Partial<RevisionRequest> = {}): RevisionRequest => ({
  id: 'r1', videoKey: 'ep1', videoTitle: ep1.title, fps: 24, time: 23.458, frame: 563, segmentId: 'p6',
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

describe('프롬프트', () => {
  it('구간·시간·프레임·요청 문안을 포함한다', () => {
    const p = buildPrompt(req(), ep1.segments[5], ep1);
    expect(p).toContain('p6');
    expect(p).toContain('00:23.458');
    expect(p).toContain('프레임 563 @24fps');
    expect(p).toContain('프레임 523~622');
    expect(p).toContain('카테고리: 동작');
    expect(p).toContain('미끄러지듯');
  });
  it('일괄 프롬프트는 시간순으로 정렬한다', () => {
    const p = buildBatchPrompt([req({ id: 'b', time: 40, frame: 960 }), req({ id: 'a', time: 2, frame: 48, segmentId: 'p1' })], ep1.segments, ep1);
    expect(p.indexOf('### 1/2')).toBeLessThan(p.indexOf('### 2/2'));
    expect(p.indexOf('00:02.000')).toBeLessThan(p.indexOf('00:40.000'));
  });
});

describe('가져오기', () => {
  it('내보낸 파일을 그대로 다시 읽는다', () => {
    const file = JSON.parse(JSON.stringify(toExportFile([req()])));
    expect(parseImport(file)).toEqual([req()]);
  });
  it('잘못된 항목과 위험한 썸네일을 걸러낸다', () => {
    const out = parseImport({ requests: [{ id: 1 }, { ...req(), thumb: 'javascript:alert(1)', category: '없음' }] });
    expect(out).toHaveLength(1);
    expect(out[0].thumb).toBeNull();
    expect(out[0].category).toBe('기타');
  });
  it('형식이 틀리면 오류', () => {
    expect(() => parseImport({ foo: 1 })).toThrow();
  });
  it('병합 시 최신 수정본을 남긴다', () => {
    const merged = mergeRequests([req()], [req({ text: '새 내용', updatedAt: '2026-12-17T00:00:00Z' }), req({ id: 'r2' })]);
    expect(merged).toHaveLength(2);
    expect(merged.find((r) => r.id === 'r1')!.text).toBe('새 내용');
  });
});
