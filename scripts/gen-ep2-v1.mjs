// ep2 v1 구간 메타: 11컷 x 5.175s, 0.25s 디졸브(compose.py timing_v1.json 실측값).
import { writeFileSync } from 'node:fs';

const FPS = 24;
const XF = 0.25;
const TOTAL_FRAMES = 1306; // 540p 웹 인코딩 ffprobe nb_read_frames
const starts = [0, 4.925, 9.85, 14.775, 19.7, 24.625, 29.55, 34.475, 39.4, 44.325, 49.25];
const scenes = [
  '거실 러그 위 택배 상자에서 모찌가 고개를 내밀고, 콩이가 다가와 들여다봄',
  '콩이가 러그를 기어 상자로 다가가고 모찌가 상자 안에서 지켜봄',
  '콩이가 상자 가장자리를 잡고 들여다보고, 모찌와 얼굴을 맞댐',
  '콩이가 한쪽 발을 들어 상자에 들어가려 하고 모찌는 상자 안으로 숨음',
  '좁은 상자 안에 콩이와 모찌가 함께 끼어 앉음',
  '콩이가 상자 밖으로 데구루루 밀려나 다리만 보이고, 모찌가 상자 안에서 의기양양',
  '콩이가 러그에 누워 크게 웃고 모찌도 옆에서 뒹굶',
  '모찌가 상자에서 뛰어나와 콩이에게 다가감',
  '모찌가 콩이 배에 머리를 비비고 콩이가 꼭 안아 줌',
  '둘이 다시 상자 안에서 나란히 얼굴만 내밂',
  '햇살 속 상자 안에서 둘이 꼭 붙어 낮잠',
];
const acts = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3];
const segments = starts.map((s, i) => {
  const end = i < starts.length - 1 ? starts[i + 1] : +(TOTAL_FRAMES / FPS).toFixed(3);
  const frameStart = Math.round(s * FPS);
  const frameEnd = i < starts.length - 1 ? Math.round(starts[i + 1] * FPS) - 1 : TOTAL_FRAMES - 1;
  return { id: `p${i + 1}`, act: acts[i], start: s, end, frameStart, frameEnd, scene: scenes[i], note: '' };
});
const ep = {
  id: 'ep2-v1',
  title: '콩이와 모찌 2화 · 택배 상자 쟁탈전 (v1)',
  src: '/videos/kongi_ep02_v1.mp4',
  sourceFile: 'kongi_ep02_box/final/kongi_mochi_ep02_box_v1.mp4',
  sourceResolution: '1080x1920',
  webResolution: '540x960',
  fps: FPS,
  duration: 54.425,
  totalFrames: TOTAL_FRAMES,
  crossfade: XF,
  style: 'Pixar-style 3D, FLUX.2 Klein 9B 키프레임(mochi_kong_ref ReferenceLatent) + FreeVideo H3 i2va 컷별 생성, 대사 없음, 한글 자막(y≈64%), 환경음',
  segments,
};
writeFileSync(new URL('../src/data/ep2_v1.json', import.meta.url), JSON.stringify(ep, null, 2) + '\n');
console.log(segments.map((s) => `${s.id} ${s.start}-${s.end} f${s.frameStart}-${s.frameEnd}`).join('\n'));
