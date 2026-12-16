// ep1 구간 메타 생성: compose_v3.py와 같은 방식(클립 길이 - 0.08s 디졸브 누적)으로 p1~p13 시작점을 계산한다.
// 클립 길이는 ffprobe 실측값(p1 5.175s, p2~p13 4.25s)을 고정 입력으로 둔다.
import { writeFileSync } from 'node:fs';

const FPS = 24;
const XF = 0.08;
const TOTAL_FRAMES = 1325; // 540p 웹 인코딩 ffprobe nb_frames
const durs = [5.175, ...Array(12).fill(4.25)];
const scenes = [
  '아이가 잠든 고양이(모찌)에게 살금살금 다가감',
  '깃털로 고양이 코를 간질이고 웃음을 참음, 고양이 재채기 후 눈을 뜸',
  '깨어난 고양이가 깃털을 앞발로 툭툭 침, 아이는 눈을 감고 웃음',
  '고양이가 아이에게 폴짝 뛰어들고 아이는 러그 위로 넘어진 뒤 배 위에 고양이',
  '고양이가 배에서 내려오고 아이가 일어나 다시 깃털을 흔듦',
  '고양이가 몸을 낮췄다 덮쳐 깃털을 물고 러그 위로 달아남',
  '아이가 기어서 쫓아가고 고양이는 소파 모서리 뒤에 숨음(꼬리만 보임)',
  '아이가 살금살금 다가가 엿보자 고양이가 튀어나와 놀람 → 웃음',
  '러그 가운데에서 함께 뒹굴며 고양이가 아이 손을 톡톡 침',
  '깃털 양 끝을 잡고 줄다리기',
  '깃털이 빠지며 둘 다 뒤로 넘어짐, 고양이가 자기 방울을 툭툭 침',
  '지친 아이가 소파 앞에 기대 앉고 고양이가 옆에 웅크려 하품',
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
  id: 'ep1',
  title: '콩이와 모찌 1화 · 깃털 장난 (v3)',
  src: '/videos/kongi_ep01_v3.mp4',
  sourceFile: 'kongi_ep01_prank/final/kongi_mochi_ep01_prank_v3.mp4',
  sourceResolution: '1080x1920',
  webResolution: '540x960',
  fps: FPS,
  duration: 55.3,
  totalFrames: TOTAL_FRAMES,
  crossfade: XF,
  style: 'Pixar-style 3D, 고정 원거리 카메라, 대사 없음, FreeVideo H3 --continue-from 체이닝 (704x1248 → 1080x1920)',
  segments,
};
writeFileSync(new URL('../src/data/ep1.json', import.meta.url), JSON.stringify(ep, null, 2) + '\n');
console.log(segments.map((s) => `${s.id} ${s.start}-${s.end} f${s.frameStart}-${s.frameEnd}`).join('\n'));
