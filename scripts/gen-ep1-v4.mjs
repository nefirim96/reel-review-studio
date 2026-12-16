// ep1 v4 구간 메타 생성: compose_v4.py(chain_v4/prompts_v4.json 장면 기준)와 같은 방식(클립 길이 - 0.08s 디졸브 누적)으로 p1~p13 시작점을 계산한다.
// 클립 길이는 ffprobe 실측값(p1 5.175s, p2~p13 4.25s)을 고정 입력으로 둔다.
import { writeFileSync } from 'node:fs';

const FPS = 24;
const XF = 0.08;
const TOTAL_FRAMES = 1325; // 540p 웹 인코딩 ffprobe nb_frames
const durs = [5.175, ...Array(12).fill(4.25)];
const scenes = [
  '아이가 깃털을 쥔 채 잠든 고양이(모찌)에게 아주 천천히 기어서 다가감',
  '아이가 무릎 꿇고 깃털로 고양이 코를 간질이며 웃음을 참음, 고양이 재채기 후 눈을 뜸',
  '깨어난 고양이가 앉아 깃털을 앞발로 툭툭 침, 아이는 눈을 감고 웃음, 방울 소리',
  '고양이가 다가와 아이 가슴을 머리·앞발로 밀고, 아이가 러그에 누워 웃음(깃털은 옆에 떨어짐)',
  '아이가 일어나 앉고 고양이가 러그 위 깃털을 냄새 맡고 입에 뭄',
  '고양이가 깃털을 물고 소파 오른쪽 모서리 뒤로 달아남, 아이는 웃으며 기어갈 준비',
  '아이가 빈손으로 러그 위를 기어 소파 모서리로 향함, 모서리 뒤에 고양이 꼬리 끝만 보임',
  '아이가 모서리 옆을 엿보자 고양이가 튀어나오고 아이는 놀라 앉아 웃음',
  '러그 가운데에서 함께 뒹굴며 고양이가 아이의 빈 손을 톡톡 침',
  '아이가 손가락을 꼬물거리고 고양이가 손가락과 자기 방울을 톡톡 침',
  '아이가 웃으며 러그에 뒤로 눕고, 고양이가 옆에서 뒤집어 방울을 건드림',
  '지친 아이가 소파 앞에 기대 앉고 고양이가 옆에 웅크려 크게 하품',
  '햇살 속에서 서로 기대고 아이의 장난스러운 미소, 고양이 느린 눈 깜빡임으로 마무리',
];
const acts = [1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3];

const starts = [0];
for (const d of durs.slice(0, -1)) starts.push(+(starts.at(-1) + d - XF).toFixed(3));
const segments = starts.map((s, i) => {
  const end = i < starts.length - 1 ? starts[i + 1] : +(TOTAL_FRAMES / FPS).toFixed(3);
  const frameStart = Math.round(s * FPS);
  const frameEnd = i < starts.length - 1 ? Math.round(starts[i + 1] * FPS) - 1 : TOTAL_FRAMES - 1;
  return { id: `p${i + 1}`, act: acts[i], start: s, end, frameStart, frameEnd, scene: scenes[i], note: '' };
});

const ep = {
  id: 'ep1-v4',
  title: '콩이와 모찌 1화 · 깃털 장난 (v4)',
  src: '/videos/kongi_ep01_v4.mp4',
  sourceFile: 'kongi_ep01_prank/final/kongi_mochi_ep01_prank_v4.mp4',
  sourceResolution: '1080x1920',
  webResolution: '540x960',
  fps: FPS,
  duration: 55.3,
  totalFrames: TOTAL_FRAMES,
  crossfade: XF,
  style: 'Pixar-style 3D, 고정 원거리 카메라, 대사 없음, FreeVideo H3 --continue-from 체이닝 (704x1248 → 1080x1920)',
  segments,
};
writeFileSync(new URL('../src/data/ep1_v4.json', import.meta.url), JSON.stringify(ep, null, 2) + '\n');
console.log(segments.map((s) => `${s.id} ${s.start}-${s.end} f${s.frameStart}-${s.frameEnd}`).join('\n'));
