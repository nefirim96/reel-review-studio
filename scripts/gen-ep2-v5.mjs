// ep2 v5 구간 메타 (상자 관통 제거 콘티): 1화와 같은 --continue-from + --continue-anchor 체이닝, 1컷 5.175s + 이어짐 4.25s x 11, 디졸브 없음. 자막 없음.
import { writeFileSync } from 'node:fs';

const FPS = 24;
const XF = 0;
const TOTAL_FRAMES = 1246;
const starts = [0, ...Array.from({ length: 11 }, (_, i) => +(5.175 + 4.25 * i).toFixed(3))];
const scenes = [
  '상자 안에 모찌가 앉아 고개를 들고 둘러봄, 꼬리는 상자 안',
  '콩이가 러그를 기어 상자로 다가가고 모찌는 상자 안',
  '콩이가 상자 옆에 무릎 꿇고 손을 가장자리에 얹고 모찌를 내려다봄',
  '콩이가 가장자리 너머로 손가락으로 모찌 코를 톡 건드림',
  '콩이가 상자 옆에 앉고 모찌가 가장자리 너머로 앞발을 뻗어 장난',
  '콩이가 상자에서 떨어진 러그에 천천히 눕고 모찌는 상자 안에서 내려다봄',
  '콩이가 러그에 누워 발을 흔들고 모찌는 상자 안에서 지켜봄',
  '모찌가 상자 앞쪽 가장자리를 위로 넘어 러그로 내려와 콩이에게 다가감',
  '콩이가 일어나 앉고 모찌가 배에 머리를 비빔, 상자는 뒤쪽에 떨어져 있음',
  '둘이 상자 앞에 나란히 앉아 앞발·팔을 가장자리에 얹고 들여다봄',
  '햇살 속 상자 옆 러그에서 둘이 꼭 붙어 낮잠',
  '잠든 채 모찌 귀가 쫑긋, 콩이가 미소 지으며 마무리',
];
const acts = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];
const segments = starts.map((s, i) => {
  const end = i < starts.length - 1 ? starts[i + 1] : +(TOTAL_FRAMES / FPS).toFixed(3);
  const frameStart = Math.round(s * FPS);
  const frameEnd = i < starts.length - 1 ? Math.round(starts[i + 1] * FPS) - 1 : TOTAL_FRAMES - 1;
  return { id: `p${i + 1}`, act: acts[i], start: s, end, frameStart, frameEnd, scene: scenes[i], note: '' };
});
const ep = {
  id: 'ep2-v5',
  title: '콩이와 모찌 2화 · 택배 상자 쟁탈전 (v5)',
  src: '/videos/kongi_ep02_v5.mp4',
  sourceFile: 'kongi_ep02_box/final_v5/kongi_mochi_ep02_box_v5.mp4',
  sourceResolution: '1080x1920',
  webResolution: '540x960',
  fps: FPS,
  duration: 51.925,
  totalFrames: TOTAL_FRAMES,
  crossfade: XF,
  style: 'Pixar-style 3D, 1화와 같은 FreeVideo H3 --continue-from + --continue-anchor(mochi_kong_ref) 체이닝, 대사·자막 없음, 환경음, 12구간',
  segments,
};
writeFileSync(new URL('../src/data/ep2_v5.json', import.meta.url), JSON.stringify(ep, null, 2) + '\n');
console.log(segments.map((s) => `${s.id} ${s.start}-${s.end} f${s.frameStart}-${s.frameEnd}`).join('\n'));
