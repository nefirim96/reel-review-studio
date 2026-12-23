import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ep1Data from './data/ep1.json';
import ep1V4Data from './data/ep1_v4.json';
import ep1V5Data from './data/ep1_v5.json';
import ep1V6Data from './data/ep1_v6.json';
import ep1V7Data from './data/ep1_v7.json';
import ep1V8Data from './data/ep1_v8.json';
import ep1V9Data from './data/ep1_v9.json';
import ep1V10Data from './data/ep1_v10.json';
import ep1V11Data from './data/ep1_v11.json';
import ep1V12Data from './data/ep1_v12.json';
import ep1V13Data from './data/ep1_v13.json';
import ep2V1Data from './data/ep2_v1.json';
import ep2V3Data from './data/ep2_v3.json';
import ep2V4Data from './data/ep2_v4.json';
import ep2V6Data from './data/ep2_v6.json';
import ep2V5Data from './data/ep2_v5.json';
import ep3V1Data from './data/ep3_v1.json';
import ep4V1Data from './data/ep4_v1.json';
import {
  CATEGORIES, buildBatchPrompt, buildPrompt, clampFrame, findSegment, formatTime, frameToTime,
  mergeRequests, parseImport, segmentFrames, timeToFrame, toExportFile,
  type Category, type Episode, type RevisionRequest, type Segment,
} from './lib/core';
import { copyText, downloadJson, loadRequests, newId, saveRequests } from './lib/storage';

// 첫 번째 항목이 기본 선택. v4·v3는 비교용으로 유지(id ep1은 저장된 수정요청 호환을 위해 그대로 둔다).
const EPISODES: Episode[] = [ep4V1Data as Episode, ep3V1Data as Episode, ep2V6Data as Episode, ep2V5Data as Episode, ep2V4Data as Episode, ep2V3Data as Episode, ep2V1Data as Episode, ep1V13Data as Episode, ep1V12Data as Episode, ep1V11Data as Episode, ep1V10Data as Episode, ep1V9Data as Episode, ep1V8Data as Episode, ep1V7Data as Episode, ep1V6Data as Episode, ep1V5Data as Episode, ep1V4Data as Episode, ep1Data as Episode];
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
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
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

  // 음소거·볼륨 반영 (기본: 소리 켬, 100%)
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
    v.volume = volume;
  }, [muted, volume, source.src]);

  // 재생 중 현재 시각 추적: requestVideoFrameCallback이 있으면 실제 표시 프레임 기준으로 갱신
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let id = 0;
    let raf = 0;
    const onTime = () => setTime(v.currentTime);
    if (v.requestVideoFrameCallback) {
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
  const rulerStep = timelineMax > 45 ? 10 : timelineMax > 20 ? 5 : 2;
  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let s = 0; s <= Math.floor(timelineMax); s += rulerStep) ticks.push(s);
    return ticks;
  }, [timelineMax, rulerStep]);

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    videoRef.current?.pause();
    seekTime(ratio * timelineMax);
  };

  return (
    <div
      className={`nle-app${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); loadFile(e.dataTransfer.files[0]); }}
    >
      {/* 상단 메뉴 툴바 */}
      <header className="nle-topbar">
        <div className="nle-brand">
          <button
            type="button"
            className={`nle-btn${binOpen ? ' on' : ''}`}
            onClick={() => setBinOpen((v) => !v)}
            title="미디어 브라우저 열기/닫기"
          >
            미디어
          </button>
          <h1>Reel Review Studio</h1>
          <span className="nle-proj-name" title={source.title}>
            {source.kind === 'episode' ? source.key : 'LOCAL'} / {source.title}
          </span>
        </div>

        <div className="nle-actions">
          <span className="nle-stat">클립 {EPISODES.length} · 마커 {requests.length}</span>
          <button type="button" className="nle-btn" onClick={copyAll}>전체 프롬프트 복사</button>
          <button type="button" className="nle-btn" onClick={exportJson}>내보내기</button>
          <button type="button" className="nle-btn" onClick={() => importRef.current?.click()}>불러오기</button>
          <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="nle-btn primary" onClick={() => fileRef.current?.click()}>영상 가져오기</button>
          <input ref={fileRef} type="file" accept="video/*,.mp4,.mov,.m4v,.webm" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </header>

      {/* 상단 3분할 편집 작업 영역 */}
      <div className={`nle-main${binOpen ? '' : ' bin-closed'}`}>
        {/* 좌측: 미디어 브라우저 */}
        {binOpen && (
          <aside className="nle-pane nle-browser" aria-label="미디어 브라우저">
            <div className="nle-pane-head">
              <span>미디어 브라우저</span>
              <span className="nle-num">{EPISODES.length}</span>
            </div>
            <div className="nle-browser-search">
              <input
                type="search"
                value={epQuery}
                onChange={(e) => setEpQuery(e.target.value)}
                placeholder="클립 검색..."
                aria-label="에피소드 검색"
              />
            </div>

            <div className="nle-clip-list">
              {filteredEpisodes.map((item) => {
                const active = source.kind === 'episode' && source.key === item.id;
                const reqCount = countByVideo.get(item.id) ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`nle-clip-row${active ? ' active' : ''}`}
                    onClick={() => selectEpisode(item.id)}
                  >
                    <div className="nle-clip-head">
                      <span className="nle-clip-id">{item.id}</span>
                      <span className="nle-clip-meta">{item.fps}p · {formatTime(item.duration)}</span>
                    </div>
                    <div className="nle-clip-title">{item.title}</div>
                    <div className="nle-clip-foot">
                      <span>{item.segments.length}컷</span>
                      {reqCount > 0 && <span className="nle-marker-cnt">M {reqCount}</span>}
                    </div>
                  </button>
                );
              })}
              {filteredEpisodes.length === 0 && (
                <p className="nle-empty">일치하는 클립이 없습니다.</p>
              )}
            </div>

            {source.kind === 'local' && (
              <div className="nle-browser-group">
                <div className="nle-subhead">현재 로컬 클립</div>
                <div className="nle-clip-row active">
                  <div className="nle-clip-head">
                    <span className="nle-clip-id">LOCAL</span>
                    {visible.length > 0 && <span className="nle-marker-cnt">M {visible.length}</span>}
                  </div>
                  <div className="nle-clip-title">{source.title}</div>
                </div>
              </div>
            )}

            {savedLocalArchives.length > 0 && (
              <div className="nle-browser-group">
                <div className="nle-subhead">로컬 기록 ({savedLocalArchives.length})</div>
                <ul className="nle-archive-list">
                  {savedLocalArchives.map((a) => (
                    <li key={a.key}>
                      <span title={a.title}>{a.title}</span>
                      <span className="nle-num">{a.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        )}

        {/* 중앙: 뷰어 모니터 */}
        <section className="nle-pane nle-viewer" aria-label="뷰어 모니터">
          <div className="nle-pane-head">
            <div className="row">
              <span>뷰어</span>
              <span className="nle-cut-tag" data-empty={!segment}>{segment ? segment.id : '--'}</span>
              {segRange && <span className="nle-muted">{segRange[0]}~{segRange[1]}f</span>}
            </div>
            <div className="row">
              <button
                type="button"
                className={`nle-btn sm${safeArea ? ' on' : ''}`}
                onClick={() => setSafeArea((v) => !v)}
                title="9:16 릴스 UI 안전 여백 가이드"
              >
                안전 영역
              </button>
              <div className="nle-seg-ctrl" role="group" aria-label="재생 속도">
                {PLAYBACK_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    className={playbackRate === rate ? 'on' : ''}
                    onClick={() => setPlaybackRate(rate)}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="nle-canvas">
            <div className="nle-monitor-frame">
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
                onVolumeChange={(e) => {
                  setMuted(e.currentTarget.muted);
                  setVolume(e.currentTarget.volume);
                }}
                onError={() => setVideoError('영상을 재생할 수 없습니다. H.264 MP4 등 지원 코덱인지 확인해 주세요.')}
                onClick={togglePlay}
              />
              {safeArea && (
                <div className="nle-safe-overlay" aria-hidden="true">
                  <div className="safe-top">상단</div>
                  <div className="safe-mid">
                    <div className="safe-right">UI</div>
                  </div>
                  <div className="safe-bottom">캡션 · 오디오</div>
                </div>
              )}
              {videoError && <div className="nle-video-err">{videoError}</div>}
              <div className="nle-drop-overlay">영상 파일을 놓아 불러오기</div>
            </div>
          </div>

          <div className="nle-transport">
            <div className="nle-tc-group" aria-live="polite">
              <span className="nle-tc">{formatTimecode(time, fps)}</span>
              <span className="nle-frame-readout">
                <b data-testid="frame">{frame}</b> / {totalFrames - 1}f
              </span>
            </div>

            <div className="nle-transport-btns">
              <button type="button" className="nle-btn sm" onClick={() => step(-fps)} title="Shift+←">-1s</button>
              <button type="button" className="nle-btn sm" onClick={() => step(-1)} title="←">-1f</button>
              <button type="button" className="nle-btn primary sm play-btn" onClick={togglePlay} title="Space / K">
                {playing ? '일시정지' : '재생'}
              </button>
              <button type="button" className="nle-btn sm" onClick={() => step(1)} title="→">+1f</button>
              <button type="button" className="nle-btn sm" onClick={() => step(fps)} title="Shift+→">+1s</button>
            </div>

            <div className="nle-audio-ctrl" role="group" aria-label="소리">
              <button
                type="button"
                className={`nle-btn sm${muted || volume === 0 ? '' : ' on'}`}
                aria-pressed={!muted}
                data-testid="mute-toggle"
                onClick={() => {
                  if (muted || volume === 0) {
                    setMuted(false);
                    if (volume === 0) setVolume(1);
                  } else {
                    setMuted(true);
                  }
                }}
                title="소리 켬/끔"
              >
                {muted || volume === 0 ? '소리 끔' : '소리 켬'}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="볼륨"
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setVolume(next);
                  setMuted(next === 0);
                }}
              />
              <span className="nle-muted">{muted ? 0 : Math.round(volume * 100)}%</span>
            </div>

            <div className="nle-seg-ctrl" role="group" aria-label="프레임 기준">
              {[24, 30].map((f) => (
                <button key={f} type="button" aria-pressed={fps === f} className={fps === f ? 'on' : ''} onClick={() => setFps(f)}>
                  {f}fps
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 우측: 인스펙터 & 마커 목록 */}
        <aside className="nle-pane nle-inspector" aria-label="인스펙터">
          <div className="nle-pane-head">
            <span>{editingId ? '마커 수정' : '인스펙터 · 마커 추가'}</span>
            <span className="nle-muted">f{frame} · {formatTime(time)}</span>
          </div>

          <div className="nle-insp-form">
            <div className="nle-cat-tabs" role="radiogroup" aria-label="수정 카테고리">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={category === c} className={category === c ? 'on' : ''} onClick={() => setCategory(c)}>
                  {c}
                </button>
              ))}
            </div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`예) ${segment?.id ?? 'p6'} 고양이가 깃털을 물고 뛸 때 뒷다리 움직임 보정`}
              rows={3}
              maxLength={5000}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }}
            />
            <div className="nle-form-foot">
              <span className="nle-muted">Ctrl+Enter 저장</span>
              <div className="row">
                {editingId && (
                  <button type="button" className="nle-btn sm" onClick={() => { setEditingId(null); setText(''); }}>취소</button>
                )}
                <button type="button" className="nle-btn primary sm" onClick={submit}>
                  {editingId ? '수정 저장' : `f${frame} 마커 저장`}
                </button>
              </div>
            </div>
          </div>

          <div className="nle-pane-head nle-subbar">
            <span>리뷰 마커 ({visible.length})</span>
            {visible.length > 0 && (
              <input
                type="search"
                className="nle-inline-search"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
                placeholder="마커 검색"
                aria-label="수정 목록 검색"
              />
            )}
          </div>

          <div className="nle-inspector-actions">
            <button type="button" className="nle-btn primary sm" onClick={copyAll}>
              전체 프롬프트 복사 ({visible.length})
            </button>
            <button type="button" className="nle-btn sm" onClick={exportJson}>JSON</button>
            <button type="button" className="nle-btn sm" onClick={() => importRef.current?.click()}>불러오기</button>
          </div>

          {visible.length > 0 && (
            <div className="nle-filter-bar">
              {(['전체', ...CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={listFilterCat === cat ? 'on' : ''}
                  onClick={() => setListFilterCat(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          <div className="nle-marker-scroll">
            {visible.length === 0 && (
              <p className="nle-empty">프레임을 맞춘 뒤 위에서 수정요청 마커를 추가하세요.</p>
            )}
            {visible.length > 0 && filteredVisible.length === 0 && (
              <p className="nle-empty">조건에 맞는 마커가 없습니다.</p>
            )}
            <ul className="nle-reqs">
              {filteredVisible.map((r) => (
                <li key={r.id} className={editingId === r.id ? 'editing' : ''}>
                  <button type="button" className="nle-thumb" onClick={() => goTo(r)} title="이 프레임으로 이동">
                    {r.thumb ? <img src={r.thumb} alt={`프레임 ${r.frame}`} /> : <span>NO THUMB</span>}
                  </button>
                  <div className="nle-req-body">
                    <div className="nle-req-meta">
                      {r.segmentId && <span className="nle-cut-tag">{r.segmentId}</span>}
                      <span className="nle-cat-tag">{r.category}</span>
                      <span className="nle-muted">{formatTime(r.time)} · f{r.frame}</span>
                    </div>
                    <p className="nle-req-text">{r.text}</p>
                    <div className="nle-req-actions">
                      <button type="button" className="nle-btn primary xs" onClick={() => void copyPrompt(r)}>프롬프트 복사</button>
                      <button type="button" className="nle-btn xs" onClick={() => setOpenPromptId(openPromptId === r.id ? null : r.id)}>
                        {openPromptId === r.id ? '닫기' : '보기'}
                      </button>
                      <button type="button" className="nle-btn xs" onClick={() => startEdit(r)}>수정</button>
                      <button type="button" className="nle-btn xs danger" onClick={() => remove(r)}>삭제</button>
                    </div>
                    {openPromptId === r.id && <pre className="nle-prompt">{promptFor(r)}</pre>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* 하단 전체 폭 타임라인 도크 */}
      <footer className="nle-timeline-dock" aria-label="타임라인">
        <div className="nle-tl-bar">
          <div className="row">
            <span className="nle-tl-title">TIMELINE</span>
            {segment ? (
              <span className="nle-scene-line">
                <b>{segment.id}</b> {segment.scene}{segment.note ? ` · ${segment.note}` : ''}
              </span>
            ) : (
              <span className="nle-muted">←/→ 1프레임 · Shift 1초 · Space 재생</span>
            )}
          </div>
          <div className="nle-tl-scrub-wrap">
            <input
              className="nle-scrub"
              type="range"
              min={0}
              max={totalFrames - 1}
              step={1}
              value={frame}
              aria-label="프레임 탐색"
              onChange={(e) => seekFrame(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="nle-tracks">
          {/* 좌측 트랙 헤더 */}
          <div className="nle-track-labels" aria-hidden="true">
            <div className="nle-ruler-label">TC</div>
            <div className="nle-track-label">M1</div>
            <div className="nle-track-label">V1</div>
          </div>

          {/* 우측 트랙 캔버스 */}
          <div className="nle-track-lanes">
            <div className="nle-ruler" onClick={handleRulerClick} title="클릭해 해당 위치로 이동">
              {rulerTicks.map((sec) => (
                <span key={sec} className="nle-tick" style={{ left: `${(sec / timelineMax) * 100}%` }}>
                  {formatTime(sec)}
                </span>
              ))}
            </div>

            {/* M1: 마커 트랙 */}
            <div className="nle-lane nle-lane-m1">
              {visible.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`nle-marker-pin${editingId === r.id ? ' active' : ''}`}
                  style={{ left: `${(r.time / timelineMax) * 100}%` }}
                  onClick={() => goTo(r)}
                  title={`[${r.category}] f${r.frame}: ${r.text}`}
                />
              ))}
            </div>

            {/* V1: 컷/구간 트랙 */}
            <div className="nle-lane nle-lane-v1">
              {segments.length > 0 ? (
                segments.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`nle-clip-block act${s.act ?? 0}${segment?.id === s.id ? ' cur' : ''}`}
                    style={{ flexGrow: s.end - s.start }}
                    onClick={() => jumpSegment(s)}
                    title={`${s.id} ${formatTime(s.start)} · ${s.scene}`}
                  >
                    <span className="nle-clip-block-id">{s.id}</span>
                    <span className="nle-clip-block-scene">{s.scene}</span>
                  </button>
                ))
              ) : (
                <div className="nle-clip-block act1" style={{ flexGrow: 1 }}>
                  <span className="nle-clip-block-id">CLIP</span>
                  <span className="nle-clip-block-scene">{source.title}</span>
                </div>
              )}
            </div>

            {/* 재생 헤드 */}
            <div className="nle-playhead" style={{ left: `${(time / timelineMax) * 100}%` }} aria-hidden="true">
              <span className="nle-playhead-cap" />
            </div>
          </div>
        </div>
      </footer>

      {toast && <div className="nle-toast" role="status">{toast}</div>}
    </div>
  );
}
