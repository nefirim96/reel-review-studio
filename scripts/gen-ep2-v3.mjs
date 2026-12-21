// ep2 v3 구간 메타: 컷별 독립 키프레임 + 0.15s 디졸브(compose_ind.py timing_v3.json 실측값). 자막 없음.
import { writeFileSync } from 'node:fs';

const FPS = 24;
const XF = 0.15;
const TOTAL_FRAMES = 1330; // 540p 웹 인코딩 nb_read_frames
const starts = [0, 5.025, 10.05, 15.075, 20.1, 25.125, 30.15, 35.175, 40.2, 45.225, 50.25];
const scenes = [
  '상자 안에 모찌가 앉아 고개를 들고 둘러봄, 꼬리는 상자 안',
  '콩이가 러그를 기어 상자로 다가가고 모찌는 상자 안',
  '콩이가 상자 옆에서 들여다보고 모찌와 눈을 맞춤',
  '콩이가 발을 들어 상자에 들어가려 하고 모찌는 안쪽으로 물러남',
  '좁은 상자 안에 콩이와 모찌가 함께 끼어 앉음',
  '콩이가 상자 밖으로 굴러 나가고 모찌는 상자 안',
  '콩이가 러그에 누워 웃고 모찌는 옆에서 뒹굶',
  '모찌가 상자에서 뛰어나와 콩이에게 다가감',
  '모찌가 콩이 배에 머리를 비비고 콩이가 안아 줌',
  '둘이 나란히 상자에서 얼굴만 내밂',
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
  id: 'ep2-v3',
  title: '콩이와 모찌 2화 · 택배 상자 쟁탈전 (v3)',
  src: '/videos/kongi_ep02_v3.mp4',
  sourceFile: 'kongi_ep02_box/final_ind/kongi_mochi_ep02_box_v3.mp4',
  sourceResolution: '1080x1920',
  webResolution: '540x960',
  fps: FPS,
  duration: 55.425,
  totalFrames: TOTAL_FRAMES,
  crossfade: XF,
  style: 'Pixar-style 3D, 컷별 독립 FLUX.2 Klein 9B 키프레임(mochi_kong_ref ReferenceLatent) + FreeVideo H3 i2va, 대사·자막 없음, 환경음, 상자 고정 조건',
  segments,
};
writeFileSync(new URL('../src/data/ep2_v3.json', import.meta.url), JSON.stringify(ep, null, 2) + '\n');
console.log(segments.map((s) => `${s.id} ${s.start}-${s.end} f${s.frameStart}-${s.frameEnd}`).join('\n'));
