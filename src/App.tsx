import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ep1Data from './data/ep1.json';
import ep1V4Data from './data/ep1_v4.json';
import {
  CATEGORIES, buildBatchPrompt, buildPrompt, clampFrame, findSegment, formatTime, frameToTime,
  mergeRequests, parseImport, segmentFrames, timeToFrame, toExportFile,
  type Category, type Episode, type RevisionRequest, type Segment,
} from './lib/core';
import { copyText, downloadJson, loadRequests, newId, saveRequests } from './lib/storage';

// 첫 번째 항목이 기본 선택. v3는 비교용으로 유지(id ep1은 저장된 수정요청 호환을 위해 그대로 둔다).
const EPISODES: Episode[] = [ep1V4Data as Episode, ep1Data as Episode];
const PLAYBACK_RATES = [0.5, 1, 1.5] as const;

type Source =
  | { kind: 'episode'; key: string; title: string; src: string; ep: Episode }
  | { kind: 'local'; key: string; title: string; src: string; ep: null };

const episodeSource = (ep: Episode): Source => ({ kind: 'episode', key: ep.id, title: ep.title, src: ep.src, ep });

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

function formatTimecode(sec: number, fps: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const f = Math.min(Math.max(0, Math.floor((safe - Math.floor(safe)) * fps + 1e-4)), Math.max(0, fps - 1));
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
}

export default function App() {
  const videoRef = useRef<VideoWithRVFC>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const [source, setSource] = useState<Source>(() => episodeSource(EPISODES[0]));
  const [fps, setFps] = useState<number>(EPISODES[0].fps);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(EPISODES[0].duration);
  const [playing, setPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [safeArea, setSafeArea] = useState(false);
  const [binOpen, setBinOpen] = useState(true);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [requests, setRequests] = useState<RevisionRequest[]>(() => loadRequests());
  const [category, setCategory] = useState<Category>('동작');
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openPromptId, setOpenPromptId] = useState<string | null>(null);
  const [epQuery, setEpQuery] = useState('');
  const [listFilterCat, setListFilterCat] = useState<Category | '전체'>('전체');
  const [listQuery, setListQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const ep = source.ep;
  const segments: Segment[] = ep?.segments ?? [];
  const totalFrames = ep && fps === ep.fps ? ep.totalFrames : Math.max(1, Math.floor(duration * fps + 1e-4));
  const frame = clampFrame(timeToFrame(time, fps), totalFrames);
  // 구간은 원본 fps 프레임 기준으로 판정한다(30fps 선택 시에도 같은 시점이면 같은 구간).
  const segment = ep ? findSegment(segments, timeToFrame(time, ep.fps)) : null;

  const countByVideo = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of requests) map.set(r.videoKey, (map.get(r.videoKey) ?? 0) + 1);
    return map;
  }, [requests]);

  const savedLocalArchives = useMemo(() => {
    const episodeIds = new Set(EPISODES.map((e) => e.id));
    const map = new Map<string, { key: string; title: string; count: number }>();
    for (const r of requests) {
      if (episodeIds.has(r.videoKey)) continue;
      const cur = map.get(r.videoKey);
      if (cur) cur.count += 1;
      else map.set(r.videoKey, { key: r.videoKey, title: r.videoTitle, count: 1 });
    }
    return [...map.values()];
  }, [requests]);

  const filteredEpisodes = useMemo(() => {
    const q = epQuery.trim().toLowerCase();
    if (!q) return EPISODES;
    return EPISODES.filter((e) =>
      `${e.id} ${e.title} ${e.style ?? ''}`.toLowerCase().includes(q),
    );
  }, [epQuery]);

  const visible = useMemo(
    () => requests.filter((r) => r.videoKey === source.key).sort((a, b) => a.time - b.time),
    [requests, source.key],
  );

  const filteredVisible = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    return visible.filter((r) => {
      if (listFilterCat !== '전체' && r.category !== listFilterCat) return false;
      if (q && !`${r.text} ${r.segmentId ?? ''} ${r.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [visible, listFilterCat, listQuery]);

  const toastTimer = useRef(0);
  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  // 저장
  useEffect(() => {
    if (!saveRequests(requests)) flash('저장 공간이 부족합니다. JSON으로 내보낸 뒤 일부를 삭제해 주세요.');
  }, [requests, flash]);

  // 재생 속도 반영
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
  }, [playbackRate, source.src]);

  // 재생 중 현재 시각 추적: requestVideoFrameCallback이 있으면 실제 표시 프레임 기준으로 갱신
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let id = 0;
    let raf = 0;
    const onTime = () => setTime(v.currentTime);
    if (v.requestVideoFrameCallback) {
      // 재생 중에는 실제 표시 프레임 시각, 정지 중에는 이동 목표 시각(currentTime)을 쓴다.
      const loop = (_: number, meta: { mediaTime: number }) => {
        setTime(v.paused ? v.currentTime : meta.mediaTime);
        id = v.requestVideoFrameCallback!(loop);
      };
      id = v.requestVideoFrameCallback(loop);
    } else {
      const tick = () => {
        setTime(v.currentTime);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    v.addEventListener('seeked', onTime);
    v.addEventListener('timeupdate', onTime);
    return () => {
      if (id && v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(id);
      if (raf) cancelAnimationFrame(raf);
      v.removeEventListener('seeked', onTime);
      v.removeEventListener('timeupdate', onTime);
    };
  }, [source.src]);

  // 로컬 파일 object URL 정리
  useEffect(() => {
    const src = source.src;
    return () => {
      if (src.startsWith('blob:')) URL.revokeObjectURL(src);
    };
  }, [source.src]);

  const seekTime = useCallback((t: number) => {
    const v = videoRef.current;
    if (!v) return;
    const max = Number.isFinite(v.duration) ? v.duration : duration;
    v.currentTime = Math.min(Math.max(0, t), Math.max(0, max - 0.001));
    setTime(v.currentTime);
  }, [duration]);

  const seekFrame = useCallback((f: number) => {
    videoRef.current?.pause();
    seekTime(frameToTime(clampFrame(f, totalFrames), fps));
  }, [seekTime, totalFrames, fps]);

  const step = useCallback((frames: number) => seekFrame(frame + frames), [seekFrame, frame]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => flash('재생을 시작할 수 없습니다.'));
    else v.pause();
  }, [flash]);

  const jumpSegment = useCallback((seg: Segment) => {
    if (!ep) return;
    const [fs] = segmentFrames(seg, fps, ep.fps);
    seekFrame(fs);
  }, [ep, fps, seekFrame]);

  // 키보드 단축키
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -fps : -1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? fps : 1); }
      else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePlay(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, fps, togglePlay]);

  const loadFile = useCallback((file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|m4v|mov|webm)$/i.test(file.name)) {
      flash('영상 파일(.mp4 등)만 불러올 수 있습니다.');
      return;
    }
    const url = URL.createObjectURL(file);
    setSource({ kind: 'local', key: `local:${file.name}:${file.size}`, title: file.name, src: url, ep: null });
    setFps(30);
    setTime(0);
    setVideoError(null);
    setEditingId(null);
    flash(`불러옴: ${file.name}`);
  }, [flash]);

  const selectEpisode = useCallback((id: string) => {
    const e = EPISODES.find((x) => x.id === id);
    if (!e) return;
    setSource(episodeSource(e));
    setFps(e.fps);
    setTime(0);
    setDuration(e.duration);
    setVideoError(null);
    setEditingId(null);
  }, []);

  const captureThumb = (): string | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const w = 180;
    const h = Math.round((v.videoHeight / v.videoWidth) * w);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    try {
      ctx.drawImage(v, 0, 0, w, h);
      return c.toDataURL('image/jpeg', 0.72);
    } catch {
      return null;
    }
  };

  const submit = () => {
    const body = text.trim();
    if (!body) {
      flash('수정요청 내용을 입력해 주세요.');
      return;
    }
    const now = new Date().toISOString();
    if (editingId) {
      setRequests((list) => list.map((r) => (r.id === editingId ? { ...r, category, text: body, updatedAt: now } : r)));
      setEditingId(null);
      flash('수정요청을 고쳤습니다.');
    } else {
      videoRef.current?.pause();
      const req: RevisionRequest = {
        id: newId(), videoKey: source.key, videoTitle: source.title, fps,
        time: +time.toFixed(4), frame, segmentId: segment?.id ?? null,
        category, text: body, thumb: captureThumb(), createdAt: now, updatedAt: now,
      };
      setRequests((list) => [...list, req]);
      flash(`${segment ? segment.id + ' · ' : ''}프레임 ${frame}에 저장했습니다.`);
    }
    setText('');
  };

  const startEdit = (r: RevisionRequest) => {
    setEditingId(r.id);
    setCategory(r.category);
    setText(r.text);
    goTo(r);
  };

  const remove = (r: RevisionRequest) => {
    if (!window.confirm(`프레임 ${r.frame} 수정요청을 삭제할까요?`)) return;
    setRequests((list) => list.filter((x) => x.id !== r.id));
    if (editingId === r.id) { setEditingId(null); setText(''); }
  };

  const goTo = (r: RevisionRequest) => {
    if (r.videoKey !== source.key) return;
    setFps(r.fps);
    videoRef.current?.pause();
    seekTime(frameToTime(r.frame, r.fps));
  };

  const promptFor = (r: RevisionRequest) => buildPrompt(r, segments.find((s) => s.id === r.segmentId) ?? null, ep);

  const copyPrompt = async (r: RevisionRequest) => {
    flash((await copyText(promptFor(r))) ? 'AI 수정 프롬프트를 복사했습니다.' : '복사에 실패했습니다. 미리보기에서 직접 복사해 주세요.');
  };

  const copyAll = async () => {
    if (visible.length === 0) return flash('복사할 수정요청이 없습니다.');
    flash((await copyText(buildBatchPrompt(visible, segments, ep))) ? `${visible.length}건 일괄 프롬프트를 복사했습니다.` : '복사에 실패했습니다.');
  };

  const exportJson = () => {
    if (visible.length === 0) return flash('내보낼 수정요청이 없습니다.');
    const safe = source.key.replace(/[^\w.-]+/g, '_').slice(0, 60);
    downloadJson(`reel-review_${safe}_${new Date().toISOString().slice(0, 10)}.json`, toExportFile(visible));
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('파일이 너무 큽니다(20MB 초과).');
      const { requests: incoming, rejected } = parseImport(JSON.parse(await file.text()));
      if (incoming.length === 0) throw new Error(`유효한 수정요청이 없습니다${rejected ? `(${rejected}건 거부)` : ''}.`);
      setRequests((list) => mergeRequests(list, incoming));
      const here = incoming.filter((r) => r.videoKey === source.key).length;
      flash(`${incoming.length}건 불러옴${here !== incoming.length ? ` (현재 영상 ${here}건)` : ''}${rejected ? ` · ${rejected}건 거부` : ''}`);
    } catch (e) {
      flash(`불러오기 실패: ${(e as Error).message}`);
    }
  };

  const segRange = segment && ep ? segmentFrames(segment, fps, ep.fps) : null;
  const timelineMax = ep ? ep.duration : duration || 1;

  return (
    <div
      className={`app${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); loadFile(e.dataTransfer.files[0]); }}
    >
      <header className="studio-bar">
        <div className="brand">
          <span className="brand-dot" aria-hidden="true" />
          <div className="brand-copy">
            <h1>Reel Review Studio</h1>
            <span className="brand-sub">FRAME-ACCURATE QC WORKSPACE</span>
          </div>
          <span className="active-pill" title={source.title}>
            {source.kind === 'episode' ? source.key : 'LOCAL'} · {source.title}
          </span>
        </div>

        <div className="bar-actions">
          <div className="studio-stats" aria-label="스튜디오 요약">
            <span>에피소드 <b>{EPISODES.length}</b></span>
            <span>누적 요청 <b>{requests.length}</b></span>
          </div>
          <button type="button" className={binOpen ? 'on' : ''} onClick={() => setBinOpen((v) => !v)}>
            미디어 빈 {binOpen ? '접기' : '열기'}
          </button>
          <button type="button" className="primary" onClick={() => fileRef.current?.click()}>로컬 영상 열기</button>
          <input ref={fileRef} type="file" accept="video/*,.mp4,.mov,.m4v,.webm" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </header>

      <main className={`workspace${binOpen ? '' : ' bin-collapsed'}`}>
        {binOpen && (
          <aside className="media-bin" aria-label="미디어 빈">
            <div className="pane-head">
              <h2>미디어 빈</h2>
              <span className="count">{EPISODES.length}</span>
            </div>
            <input
              type="search"
              className="bin-search"
              value={epQuery}
              onChange={(e) => setEpQuery(e.target.value)}
              placeholder="에피소드·스타일 검색"
              aria-label="에피소드 검색"
            />

            <div className="bin-list">
              {filteredEpisodes.map((item) => {
                const active = source.kind === 'episode' && source.key === item.id;
                const reqCount = countByVideo.get(item.id) ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`bin-card${active ? ' active' : ''}`}
                    onClick={() => selectEpisode(item.id)}
                  >
                    <div className="bin-card-top">
                      <span className="bin-id">{item.id}</span>
                      {reqCount > 0 && <span className="bin-badge">{reqCount}건</span>}
                    </div>
                    <strong className="bin-title">{item.title}</strong>
                    <div className="bin-meta">
                      <span>{item.fps}fps</span>
                      <span>{formatTime(item.duration)}</span>
                      <span>{item.segments.length}컷</span>
                    </div>
                  </button>
                );
              })}
              {filteredEpisodes.length === 0 && (
                <p className="muted empty">검색과 일치하는 에피소드가 없습니다.</p>
              )}
            </div>

            {source.kind === 'local' && (
              <div className="bin-section">
                <div className="bin-sec-title">현재 로컬 파일</div>
                <div className="bin-card active">
                  <div className="bin-card-top">
                    <span className="bin-id">LOCAL</span>
                    <span className="bin-badge">{visible.length}건</span>
                  </div>
                  <strong className="bin-title">{source.title}</strong>
                </div>
              </div>
            )}

            {savedLocalArchives.length > 0 && (
              <div className="bin-section">
                <div className="bin-sec-title">저장된 로컬 리뷰 이력</div>
                <ul className="bin-archive">
                  {savedLocalArchives.map((a) => (
                    <li key={a.key}>
                      <span className="bin-archive-name" title={a.title}>{a.title}</span>
                      <span className="count">{a.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        )}

        <section className="stage" aria-label="프리뷰 모니터">
          <div className="pane-head">
            <div className="row">
              <h2>프로그램 모니터</h2>
              <span className="seg-badge" data-empty={!segment}>{segment ? segment.id : '구간 없음'}</span>
            </div>
            <div className="row">
              <button
                type="button"
                className={`small${safeArea ? ' on' : ''}`}
                onClick={() => setSafeArea((v) => !v)}
                title="인스타 릴스 상·하단 UI 가림 안전 여백 표시"
              >
                안전 여백
              </button>
              <div className="rate-group" role="group" aria-label="재생 속도">
                {PLAYBACK_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    className={`small${playbackRate === rate ? ' on' : ''}`}
                    onClick={() => setPlaybackRate(rate)}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="video-wrap">
            <video
              key={source.src}
              ref={videoRef}
              src={source.src}
              playsInline
              preload="auto"
              crossOrigin={source.kind === 'episode' ? 'anonymous' : undefined}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setVideoError('영상을 재생할 수 없습니다. 브라우저가 지원하는 코덱(H.264 MP4 등)인지 확인해 주세요.')}
              onClick={togglePlay}
            />
            {safeArea && (
              <div className="safe-overlay" aria-hidden="true">
                <div className="safe-top">릴스 상단 여백</div>
                <div className="safe-box" />
                <div className="safe-right">우측 버튼</div>
                <div className="safe-bottom">캡션·오디오 바 영역</div>
              </div>
            )}
            {videoError && <div className="video-error">{videoError}</div>}
            <div className="drop-hint">여기에 영상을 놓으면 바로 검수합니다</div>
          </div>

          <div className="readout" aria-live="polite">
            <span className="tc">{formatTimecode(time, fps)}</span>
            <span className="muted">{formatTime(time)}</span>
            <span>프레임 <b data-testid="frame">{frame}</b> / {totalFrames - 1}</span>
            {segRange && <span className="muted">구간 {segRange[0]}~{segRange[1]}</span>}
          </div>

          <input
            className="scrub"
            type="range"
            min={0}
            max={totalFrames - 1}
            step={1}
            value={frame}
            aria-label="프레임 탐색"
            onChange={(e) => seekFrame(Number(e.target.value))}
          />

          <div className="controls">
            <button type="button" onClick={() => step(-fps)} title="Shift+←">-1s</button>
            <button type="button" onClick={() => step(-1)} title="←">-1f</button>
            <button type="button" className="primary" onClick={togglePlay} title="Space">{playing ? '일시정지' : '재생'}</button>
            <button type="button" onClick={() => step(1)} title="→">+1f</button>
            <button type="button" onClick={() => step(fps)} title="Shift+→">+1s</button>
            <div className="fps" role="group" aria-label="프레임 기준">
              {[24, 30].map((f) => (
                <button key={f} type="button" aria-pressed={fps === f} className={fps === f ? 'on' : ''} onClick={() => setFps(f)}>{f}fps</button>
              ))}
            </div>
          </div>

          {segments.length > 0 && (
            <div className="timeline-box">
              <div className="timeline" aria-label="구간 타임라인">
                {segments.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`tl-seg act${s.act ?? 0}${segment?.id === s.id ? ' cur' : ''}`}
                    style={{ flexGrow: s.end - s.start }}
                    onClick={() => jumpSegment(s)}
                    title={`${s.id} ${formatTime(s.start)} · ${s.scene}`}
                  >{s.id}</button>
                ))}
                <span className="tl-head" style={{ left: `${(time / timelineMax) * 100}%` }} />
                {visible.map((r) => (
                  <span key={r.id} className="tl-mark" style={{ left: `${(r.time / timelineMax) * 100}%` }} />
                ))}
              </div>
              {segment && <p className="scene"><b>{segment.id}</b> {segment.scene}{segment.note && <em> · 메모: {segment.note}</em>}</p>}
            </div>
          )}
        </section>

        <section className="panel" aria-label="인스펙터 및 리뷰 목록">
          <div className="block">
            <div className="pane-head">
              <h2>{editingId ? '수정요청 고치기' : '현재 프레임 수정요청'}</h2>
              <span className="muted small">f{frame} · {formatTime(time)}</span>
            </div>
            <div className="chips" role="radiogroup" aria-label="수정 카테고리">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={category === c} className={category === c ? 'on' : ''} onClick={() => setCategory(c)}>{c}</button>
              ))}
            </div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`예) ${segment?.id ?? 'p6'} 고양이가 깃털을 물고 뛸 때 뒷다리가 미끄러지듯 보임. 발이 러그에 닿게 수정`}
              rows={4}
              maxLength={5000}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }}
            />
            <div className="row">
              <button type="button" className="primary" onClick={submit}>{editingId ? '고친 내용 저장' : `프레임 ${frame} 저장`}</button>
              {editingId && <button type="button" onClick={() => { setEditingId(null); setText(''); }}>취소</button>}
              <span className="muted small">Ctrl+Enter 저장 · ←/→ 1프레임 · Shift 1초</span>
            </div>
          </div>

          <div className="block list-block">
            <div className="list-head">
              <h2>수정 목록 <span className="count">{visible.length}</span></h2>
              <div className="row wrap">
                <button type="button" className="small" onClick={copyAll}>전체 프롬프트 복사</button>
                <button type="button" className="small" onClick={exportJson}>JSON 내보내기</button>
                <button type="button" className="small" onClick={() => importRef.current?.click()}>JSON 불러오기</button>
                <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
            </div>

            {visible.length > 0 && (
              <div className="list-filters">
                <input
                  type="search"
                  value={listQuery}
                  onChange={(e) => setListQuery(e.target.value)}
                  placeholder="요청 내용·구간 검색"
                  aria-label="수정 목록 검색"
                />
                <div className="chips compact">
                  {(['전체', ...CATEGORIES] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`small${listFilterCat === cat ? ' on' : ''}`}
                      onClick={() => setListFilterCat(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {visible.length === 0 && <p className="muted empty">아직 수정요청이 없습니다. 프레임을 맞춘 뒤 내용을 적고 저장해 주세요.</p>}
            {visible.length > 0 && filteredVisible.length === 0 && (
              <p className="muted empty">필터 조건과 일치하는 수정요청이 없습니다.</p>
            )}

            <ul className="reqs">
              {filteredVisible.map((r) => (
                <li key={r.id} className={editingId === r.id ? 'editing' : ''}>
                  <button type="button" className="thumb" onClick={() => goTo(r)} title="이 프레임으로 이동">
                    {r.thumb ? <img src={r.thumb} alt={`프레임 ${r.frame}`} /> : <span>썸네일 없음</span>}
                  </button>
                  <div className="req-body">
                    <div className="req-meta">
                      {r.segmentId && <span className="seg-badge">{r.segmentId}</span>}
                      <span className="cat">{r.category}</span>
                      <span className="muted">{formatTime(r.time)} · f{r.frame}@{r.fps}</span>
                    </div>
                    <p className="req-text">{r.text}</p>
                    <div className="row wrap">
                      <button type="button" className="primary small" onClick={() => void copyPrompt(r)}>AI 수정 프롬프트 복사</button>
                      <button type="button" className="small" onClick={() => setOpenPromptId(openPromptId === r.id ? null : r.id)}>{openPromptId === r.id ? '닫기' : '미리보기'}</button>
                      <button type="button" className="small" onClick={() => startEdit(r)}>수정</button>
                      <button type="button" className="small danger" onClick={() => remove(r)}>삭제</button>
                    </div>
                    {openPromptId === r.id && <pre className="prompt">{promptFor(r)}</pre>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
